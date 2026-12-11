"""Bolgesel rotus (inpaint) icin maske denetimi ve gorsel tabanli prompt iyilestirici.

1) Hizli yerel denetim (0 sn, deterministik):
   - Maske kapsama orani (cok kucuk / cok buyuk uyarisi)
   - Ici bos cizgi (hollow outline) tespiti (dis sinirdan flood-fill ile kapali delikleri bulur)
   - Yalniz olumsuz ifade ("not / don't / olmasin") ve eksik referans kontrolu
2) Multimodal gorsel inceleme (Claude CLI kurulu ve oturum aciksa; 0 Colab kredisi):
   - Orijinal foto + turuncu maskeli genel gorunum (`full_masked.jpg`) ve yakin kesit (`zoom_crop.jpg`) olusturur
   - Claude'un `Read` araciyla iki gorseli gorup maskelenen bolgeyi ve kullanici notunu degerlendirmesini,
     FLUX 3 Klein icin pozitif, fotografik, somut bir Ingilizce inpaint istemine donusturmesini ister.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
from collections import deque
from pathlib import Path
from typing import Callable, Optional


_NEG_RE = re.compile(r"\b(not|don't|dont|never|no\b|without|olmasin|olmasın|yapma|koyma|degil|değil)\b", re.I)
_REF_HINT_RE = re.compile(r"\b(design|tasarim|tasarım|artwork|baski|baskı|cardboard|karton|box|kutu|sticker|etiket|pattern|desen)\b", re.I)
_MACRO_ASSET_RE = re.compile(r"(macro|2pieces|karton_doku|cardboard_tile|closeup|close_up)", re.I)
_MACRO_SCENE_RE = re.compile(r"\b(macro|close-?up|extreme close|100mm macro|tabletop macro)\b", re.I)


def _is_macro_asset(path: str) -> bool:
    return bool(_MACRO_ASSET_RE.search(Path(path).name))


def _is_macro_scene(scene_prompt: str) -> bool:
    return bool(_MACRO_SCENE_RE.search(scene_prompt or ""))


def analyze_mask(mask_l) -> dict:
    """Gri ton (L, 0/255) maske uzerinde hizli yapisal denetim (kapsama, sinir kutusu, ici bos cizgi)."""
    from PIL import Image

    w, h = mask_l.size
    bin_full = mask_l.point(lambda v: 255 if v >= 64 else 0)
    bbox = bin_full.getbbox()
    if bbox is None:
        return {
            "coverage_pct": 0.0,
            "bbox": None,
            "has_hollow_holes": False,
            "hole_ratio": 0.0,
            "warnings": ["Henüz boyalı alan yok; önce değişmesini istediğin yeri işaretle."],
        }

    # Hizli piksel sayimi ve ici bos halka (hollow hole) analizi icin en fazla 256 px izgaraya olcekle
    scale = min(1.0, 256.0 / max(w, h))
    sw, sh = max(16, round(w * scale)), max(16, round(h * scale))
    small = bin_full.resize((sw, sh), Image.NEAREST)
    pix = small.tobytes()
    total = sw * sh
    painted = sum(1 for v in pix if v >= 128)
    coverage_pct = round(100.0 * painted / max(1, total), 2)

    # Dis kenarlardan BFS ile dis siyah pikselleri isaretle; ulasilamayan siyahlar = kapali ic delikler
    visited = bytearray(total)
    q: deque[int] = deque()
    for x in range(sw):
        for y in (0, sh - 1):
            idx = y * sw + x
            if pix[idx] < 128 and not visited[idx]:
                visited[idx] = 1
                q.append(idx)
    for y in range(1, sh - 1):
        for x in (0, sw - 1):
            idx = y * sw + x
            if pix[idx] < 128 and not visited[idx]:
                visited[idx] = 1
                q.append(idx)
    while q:
        idx = q.popleft()
        x = idx % sw
        y = idx // sw
        if x > 0:
            ni = idx - 1
            if not visited[ni] and pix[ni] < 128:
                visited[ni] = 1
                q.append(ni)
        if x + 1 < sw:
            ni = idx + 1
            if not visited[ni] and pix[ni] < 128:
                visited[ni] = 1
                q.append(ni)
        if y > 0:
            ni = idx - sw
            if not visited[ni] and pix[ni] < 128:
                visited[ni] = 1
                q.append(ni)
        if y + 1 < sh:
            ni = idx + sw
            if not visited[ni] and pix[ni] < 128:
                visited[ni] = 1
                q.append(ni)

    holes = sum(1 for i in range(total) if pix[i] < 128 and not visited[i])
    hole_ratio = round(holes / max(1, painted), 3)
    has_hollow = holes >= max(12, int(painted * 0.22))

    l, t, r, b = bbox
    norm_bbox = [
        round(1000 * l / max(1, w)),
        round(1000 * t / max(1, h)),
        round(1000 * r / max(1, w)),
        round(1000 * b / max(1, h)),
    ]
    warnings: list[str] = []
    if has_hollow:
        warnings.append(
            "Maskede yalnız çevre çizgisi boyanmış, içi boş kalmış bölgeler var. "
            "\"İçini doldur\" tuşuna basarsan nesnenin tamamı temizce yenilenir."
        )
    if coverage_pct < 0.35:
        warnings.append(
            f"İşaretli alan çok küçük (%{coverage_pct:.2f}). Nesneyi ve hemen altındaki gölgesini biraz daha rahat kapsaman daha doğal sonuç verir."
        )
    elif coverage_pct > 55.0:
        warnings.append(
            f"İşaretli alan karenin %{coverage_pct:.0f}'ini kaplıyor; bu kadar geniş rötuş yerine ana prompttan yeniden üretim daha tutarlı olabilir."
        )
    return {
        "coverage_pct": coverage_pct,
        "bbox": norm_bbox,
        "has_hollow_holes": has_hollow,
        "hole_ratio": hole_ratio,
        "warnings": warnings,
    }


def _build_inspection_images(base_path: Path, mask_l, out_dir: Path) -> tuple[Path, Path]:
    """AI gorsel incelemesi icin: (1) genel maskeli gorunum, (2) yan yana temiz+maskeli yakin kesit."""
    from PIL import Image, ImageChops, ImageDraw, ImageFilter

    with Image.open(base_path) as bim:
        base = bim.convert("RGB")
    bw, bh = base.size
    m = mask_l.convert("L")
    if m.size != (bw, bh):
        m = m.resize((bw, bh), Image.BILINEAR)
    m = m.point(lambda v: 255 if v >= 64 else 0)

    # 1) Genel gorunum (en fazla 1024 px): turuncu yari-seffaf maske + mavi sinir kutusu
    sc = min(1.0, 1024.0 / max(bw, bh))
    fw, fh = max(64, round(bw * sc)), max(64, round(bh * sc))
    f_img = base.resize((fw, fh), Image.LANCZOS)
    f_mask = m.resize((fw, fh), Image.BILINEAR)
    tint = Image.new("RGB", (fw, fh), (255, 130, 30))
    ov_alpha = f_mask.point(lambda v: round(v * 0.45))
    full = Image.composite(tint, f_img, ov_alpha)
    bbox = m.getbbox() or (0, 0, bw, bh)
    draw = ImageDraw.Draw(full)
    bx0, by0, bx1, by1 = (round(bbox[0] * sc), round(bbox[1] * sc), round(bbox[2] * sc), round(bbox[3] * sc))
    pad = max(4, round(min(fw, fh) * 0.012))
    draw.rectangle([max(0, bx0 - pad), max(0, by0 - pad), min(fw - 1, bx1 + pad), min(fh - 1, by1 + pad)],
                   outline=(56, 224, 255), width=3)
    full_path = out_dir / "full_masked.jpg"
    full.save(full_path, quality=88)

    # 2) Yakin kesit (sol: orijinal temiz, sag: maske sinirli) — model tam olarak alttaki kusuru gorsun
    l, t, r, b = bbox
    cw, ch = max(64, r - l), max(64, b - t)
    mx, my = max(48, round(cw * 0.35)), max(48, round(ch * 0.35))
    cl, ct = max(0, l - mx), max(0, t - my)
    cr, cb = min(bw, r + mx), min(bh, b + my)
    crop_clean = base.crop((cl, ct, cr, cb))
    crop_m = m.crop((cl, ct, cr, cb))
    # Maske kenar konturu (MaxFilter - MinFilter)
    edge = ImageChops.difference(crop_m.filter(ImageFilter.MaxFilter(5)), crop_m.filter(ImageFilter.MinFilter(5)))
    crop_ov = Image.composite(Image.new("RGB", crop_clean.size, (255, 140, 32)), crop_clean, crop_m.point(lambda v: round(v * 0.24)))
    crop_ov = Image.composite(Image.new("RGB", crop_clean.size, (255, 220, 60)), crop_ov, edge)

    max_half = 560
    hsc = min(1.0, max_half / max(crop_clean.width, crop_clean.height))
    hw, hh = max(64, round(crop_clean.width * hsc)), max(64, round(crop_clean.height * hsc))
    c1 = crop_clean.resize((hw, hh), Image.LANCZOS)
    c2 = crop_ov.resize((hw, hh), Image.LANCZOS)
    side = Image.new("RGB", (hw * 2 + 12, hh), (18, 20, 28))
    side.paste(c1, (0, 0))
    side.paste(c2, (hw + 12, 0))
    crop_path = out_dir / "zoom_crop.jpg"
    side.save(crop_path, quality=90)
    return full_path, crop_path


def _extract_json(text: str) -> Optional[dict]:
    text = (text or "").strip()
    if not text:
        return None
    m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    cand = m.group(1) if m else text
    start, end = cand.find("{"), cand.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        obj = json.loads(cand[start:end + 1])
        return obj if isinstance(obj, dict) else None
    except json.JSONDecodeError:
        return None


def _local_fallback_rewrite(instruction: str, refs: list[str], mask_info: dict, available_designs: list[str]) -> dict:
    """AI CLI yoksa/cevap vermezse yerel kural tabanli pozitif iyilestirme + maske teshisi."""
    raw = instruction.strip()
    warnings = list(mask_info.get("warnings") or [])
    if _NEG_RE.search(raw):
        warnings.append(
            "Notunda olumsuz ifadeler ('not / don't / olmasın') var. FLUX 3 Klein'da neyin OLMAMASI yerine "
            "yerine neyin GELMESİ gerektiğini somut tarif etmek çok daha iyi sonuç verir."
        )
    suggested_refs: list[str] = []
    if not refs and available_designs and _REF_HINT_RE.search(raw):
        suggested_refs = available_designs[:2]
        warnings.append("Tasarım veya malzeme değişikliği için aşağıdan kaynak görseli referans eklemeni öneririm.")

    ref_clause = ""
    if refs:
        tags = ", ".join(f"<ref_image_{i}>" for i in range(1, len(refs) + 1))
        ref_clause = f" Faithfully match the print artwork, colors, and physical material texture from {tags}."

    improved = (
        f"Cleanly replace the marked area so that: {raw}.{ref_clause} "
        "Render authentic physical proportions, crisp interlocking die-cut 2mm cardboard edges with softly rolled shoulders, "
        "tight flush 1-2mm hairline contact shadows on the tabletop surface, and exact lighting and photographic grain matching the surrounding scene."
    )
    return {
        "engine": "local",
        "improved_instruction": improved,
        "diagnosis": "Maske yapısı ve istem kalıbı yerel denetleyici ile gözden geçirildi.",
        "mask_feedback": warnings[0] if warnings else f"Maske kapsamı (%{mask_info['coverage_pct']:.1f}) bölgesel inpaint için dengeli görünüyor.",
        "warnings": warnings,
        "suggested_refs": suggested_refs,
        "suggested_grow": 0.024 if mask_info.get("coverage_pct", 0) < 2.0 else 0.018,
        "mask_info": mask_info,
    }


def _build_vision_prompt(
    full_path: Path,
    crop_path: Path,
    instruction: str,
    scene_prompt: str,
    attached_refs: list[str],
    available_assets: list[str],
    mask_info: dict,
    is_macro_scene: bool = False,
) -> str:
    attached_str = ", ".join(f"<ref_image_{i}> = {r}" for i, r in enumerate(attached_refs, 1)) or "(none attached yet)"
    avail_str = ", ".join(available_assets[:24]) or "(none)"
    scale_rule = (
        "5. SCALE GUARD (CRITICAL): This target photo is a WIDE/MEDIUM tabletop or lifestyle scene (individual puzzle pieces are tiny, ~2-4% of image width). "
        "NEVER recommend macro/close-up assets (they cause FLUX 3 Klein to paste giant oversized pieces!). "
        "Anchor every replaced piece's exact size explicitly to 'the exact same small piece size and thin 2mm profile as the adjacent assembled puzzle in <ref_image_0>'. "
        "Only recommend matching full-artwork designs (04_assets/designs/*) or full-puzzle refs — or [] if <ref_image_0> already provides enough visual context.\n"
        if not is_macro_scene else
        "5. SCALE GUARD: This photo is a true macro close-up, so macro cardboard/piece references match the camera scale cleanly.\n"
    )
    return (
        "You are a senior commercial product photography retouch director specializing in FLUX 3 Image Klein distilled inpainting (cfg=1.0, 16 steps).\n"
        f"FIRST, call the Read tool on BOTH images:\n"
        f"  1) {full_path.as_posix()} (full photograph with translucent orange mask + cyan box)\n"
        f"  2) {crop_path.as_posix()} (left = clean original pixels inside/around mask; right = mask boundary overlaid)\n\n"
        f"Context:\n"
        f"- Original scene prompt: {scene_prompt[:700]}\n"
        f"- User's rough retouch request: {instruction}\n"
        f"- Currently attached retouch reference images: {attached_str}\n"
        f"- Available project design/reference assets: {avail_str}\n"
        f"- Mask stats: coverage={mask_info['coverage_pct']}%, hollow_holes={mask_info['has_hollow_holes']}\n\n"
        "FLUX 3 Klein Inpaint Rules (CRITICAL):\n"
        "1. Positive visual replacement ONLY: FLUX 3 Klein (cfg=1.0) struggles with negative phrasing ('not curved', 'don't put cat faces'). "
        "Describe concretely what MUST be painted in the blanked region (exact shapes, continuous print textures, realistic 2mm die-cut cardboard pieces with softly rolled top edges and fibrous grey-beige cardboard rims, razor-thin 1-2mm flush contact shadows on wood, matching surrounding lighting/grain).\n"
        "2. Reference numbering: attached retouch refs are <ref_image_1>..N in order; any new refs you put in `suggested_refs` will be appended immediately after them (e.g. if none are attached yet, suggested_refs[0] becomes <ref_image_1> and suggested_refs[1] becomes <ref_image_2>). Cite ONLY indices that will exist after appending `suggested_refs`.\n"
        "3. Check the mask visually in zoom_crop.jpg! Tell the user in Turkish if the mask misses part of the defect, misses a thick shadow, clips a hand/finger, or has hollow unpainted interiors.\n"
        "4. If attaching 1-2 assets from `Available project design/reference assets` would clearly improve accuracy, list their exact paths in `suggested_refs` (max 2, only from the available list, excluding already attached).\n"
        f"{scale_rule}\n"
        "Return ONLY a single valid JSON object (no prose outside JSON):\n"
        "{\n"
        '  "improved_instruction": "<concise 2-4 sentence concrete positive English FLUX 3 Klein inpaint instruction>",\n'
        '  "diagnosis": "<1-2 concise Turkish sentences explaining what you visually spotted in the marked area and how you improved the prompt>",\n'
        '  "mask_feedback": "<1 concise Turkish sentence evaluating whether the painted mask covers the target and shadows properly>",\n'
        '  "suggested_refs": ["<exact project path from available list if helpful, else empty []>"],\n'
        '  "suggested_grow": 0.02\n'
        "}"
    )


def enhance_retouch(
    base_path: Path,
    mask_l,
    instruction: str,
    scene_prompt: str = "",
    attached_refs: Optional[list[str]] = None,
    available_assets: Optional[list[str]] = None,
    runner: Optional[Callable[[list[str], str, Path, int], tuple[int, str]]] = None,
    timeout_s: int = 55,
) -> dict:
    """Maskeyi ve goruntuyu denetler; Claude CLI hazirsa gorsel inceleme ile promptu iyilestirir."""
    attached_refs = list(attached_refs or [])
    available_assets = list(available_assets or [])
    is_macro = _is_macro_scene(scene_prompt)
    # Genis/orta masa cekimlerinde makro referanslari onerilebilir listeden kesin olarak cikar (dev parca riskini sifirla!)
    safe_assets = available_assets if is_macro else [a for a in available_assets if not _is_macro_asset(a)]
    mask_info = analyze_mask(mask_l)
    macro_attached = [r for r in attached_refs if _is_macro_asset(r)] if not is_macro else []
    extra_warnings: list[str] = []
    if macro_attached:
        names = ", ".join(Path(r).name for r in macro_attached)
        extra_warnings.append(
            f"Geniş masa çekiminde makro referans ({names}) ekli! FLUX 3 bu referansın büyük ölçeğini kopyalayıp "
            "dev parçalar çizebilir; makro referansı listeden kaldırmanı öneririm."
        )

    designs_only = [a for a in safe_assets if a.startswith("04_assets/designs/")]
    fallback = _local_fallback_rewrite(instruction, attached_refs, mask_info, designs_only)
    if extra_warnings:
        fallback["warnings"] = extra_warnings + list(fallback.get("warnings") or [])

    exe = shutil.which("claude")
    if not exe and runner is None:
        return fallback

    with tempfile.TemporaryDirectory(prefix="studio_retouch_ai_") as td:
        td_path = Path(td)
        full_p, crop_p = _build_inspection_images(base_path, mask_l, td_path)
        prompt = _build_vision_prompt(
            full_p, crop_p, instruction, scene_prompt, attached_refs, safe_assets, mask_info, is_macro_scene=is_macro
        )
        cmd = [
            exe or "claude", "-p", "--output-format", "text",
            "--allowedTools", "Read",
            "--add-dir", str(td_path),
        ]
        try:
            if runner is not None:
                rc, out_text = runner(cmd, prompt, td_path, timeout_s)
            else:
                kw: dict = {
                    "cwd": str(td_path),
                    "input": prompt,
                    "capture_output": True,
                    "text": True,
                    "encoding": "utf-8",
                    "errors": "replace",
                    "timeout": timeout_s,
                }
                if os.name == "nt":
                    kw["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
                cp = subprocess.run(cmd, **kw)
                rc, out_text = cp.returncode, (cp.stdout or "")
        except (OSError, subprocess.SubprocessError):
            return fallback

    parsed = _extract_json(out_text) if rc == 0 else None
    if not parsed or not str(parsed.get("improved_instruction") or "").strip():
        return fallback

    avail_set = set(safe_assets)
    already = set(attached_refs)
    s_refs = [
        str(x) for x in (parsed.get("suggested_refs") or [])
        if isinstance(x, str) and x in avail_set and x not in already
    ][:2]
    try:
        s_grow = float(parsed.get("suggested_grow", fallback["suggested_grow"]))
        s_grow = max(0.008, min(0.06, round(s_grow, 3)))
    except (TypeError, ValueError):
        s_grow = fallback["suggested_grow"]

    warnings = extra_warnings + list(mask_info.get("warnings") or [])
    mask_fb = str(parsed.get("mask_feedback") or "").strip()
    return {
        "engine": "claude",
        "improved_instruction": str(parsed["improved_instruction"]).strip(),
        "diagnosis": str(parsed.get("diagnosis") or "").strip() or fallback["diagnosis"],
        "mask_feedback": mask_fb or fallback["mask_feedback"],
        "warnings": warnings,
        "suggested_refs": s_refs,
        "suggested_grow": s_grow,
        "mask_info": mask_info,
    }
