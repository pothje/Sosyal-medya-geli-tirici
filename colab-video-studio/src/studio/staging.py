"""2D Sürükle-Bırak Ürün Sahneleme Motoru (Flair.ai / Photoroom tarzı — 0 CU, saf Pillow).

Blender sahnesi kurmaya gerek kalmayan ürünlerde tek bir ürün fotoğrafından:
  1. Otomatik kenar bağlantılı arka plan temizleme (0 CU, saf Pillow + varsa rembg),
  2. Konum / ölçek / açı / yönlü temas gölgesi yerleştirme,
  3. FLUX 3 Image Klein için piksel-kilidi uyumlu 3 dosya:
     - layout PNG (sahnelenmiş kompozit: <ref_image_0>)
     - mask PNG (beyaz = ürün silüeti, siyah = AI'nın üreteceği arka plan -> lock + restore)
     - shadow RGBA PNG (yönlü temas gölgesi -> restore.shadow)
  4. 0..1000 ızgarasında otomatik <obj_1> yerleşim kutusu (Box)
üretir ve doğrudan project.json içine doğrulanmış bir Photo kaydı olarak işler.
"""
from __future__ import annotations

import json
import math
from collections import deque
from pathlib import Path
from typing import Any

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from . import director as director_mod
from .project import (
    KEYFRAME_DIR,
    PROJECT_FILE,
    Project,
    ProjectError,
    ensure_layout,
    load_project,
    resolve_frame,
)

BACKDROP_PRESETS: list[dict[str, Any]] = [
    {
        "id": "warm_oak",
        "label": "Sıcak Meşe Masa",
        "top": (236, 228, 216),
        "horizon": (214, 194, 168),
        "bottom": (176, 140, 102),
        "prompt_hint": "resting on a warm sunlit matte oak wood table in a cozy natural daylight interior",
    },
    {
        "id": "linen_cream",
        "label": "Doğal Keten / Krem",
        "top": (244, 240, 232),
        "horizon": (235, 228, 217),
        "bottom": (222, 212, 198),
        "prompt_hint": "styled on a soft textured cream linen tabletop with gentle morning window light",
    },
    {
        "id": "marble_light",
        "label": "Açık Mermer Stüdyo",
        "top": (234, 237, 241),
        "horizon": (224, 227, 232),
        "bottom": (208, 212, 218),
        "prompt_hint": "placed on a refined matte white Carrara marble surface in an airy luxury studio",
    },
    {
        "id": "dark_luxury",
        "label": "Koyu Lüks Chiaroscuro",
        "top": (24, 27, 34),
        "horizon": (32, 36, 44),
        "bottom": (42, 46, 54),
        "prompt_hint": "set on a dark matte slate stone plinth with dramatic sculpted luxury rim lighting",
    },
    {
        "id": "sage_minimal",
        "label": "Adaçayı Minimalist",
        "top": (224, 232, 224),
        "horizon": (208, 218, 208),
        "bottom": (188, 200, 189),
        "prompt_hint": "arranged on a serene muted sage ceramic surface with soft diffused botanical daylight",
    },
    {
        "id": "neutral_studio",
        "label": "Nötr Gri Stüdyo",
        "top": (212, 214, 218),
        "horizon": (200, 202, 206),
        "bottom": (184, 187, 192),
        "prompt_hint": "photographed in a clean minimalist commercial studio with soft balanced diffused lighting",
    },
]

_BACKDROPS_BY_ID = {b["id"]: b for b in BACKDROP_PRESETS}

ASPECT_PRESETS: list[dict[str, Any]] = [
    {"id": "project", "label": "Proje Boyutu", "ratio": None},
    {"id": "4:5", "label": "4:5 Etsy / Portre", "width": 896, "height": 1120},
    {"id": "1:1", "label": "1:1 Kare Katalog", "width": 1024, "height": 1024},
    {"id": "9:16", "label": "9:16 Reels / TikTok", "width": 768, "height": 1344},
    {"id": "16:9", "label": "16:9 Sinema / YouTube", "width": 1344, "height": 768},
]


def staging_meta() -> dict[str, Any]:
    return {"backdrops": BACKDROP_PRESETS, "aspects": ASPECT_PRESETS}


def _has_real_alpha(im: Image.Image) -> bool:
    if "A" not in im.getbands():
        return False
    a = im.getchannel("A")
    # Kucuk orneklemde seffaf piksel orani > %1.5 ise mevcut alfa kanalini koru
    small = a.resize((96, 96), Image.NEAREST)
    raw = small.tobytes()
    transparent = sum(1 for v in raw if v < 245)
    return transparent > len(raw) * 0.015


def _color_dist_sq(c1: tuple[int, int, int], c2: tuple[int, int, int]) -> int:
    dr = c1[0] - c2[0]
    dg = c1[1] - c2[1]
    db = c1[2] - c2[2]
    return dr * dr + dg * dg + db * db


def cutout_product_image(
    src: Image.Image,
    *,
    mode: str = "auto",
    tolerance: int = 36,
    feather: float = 1.0,
) -> tuple[Image.Image, str]:
    """Ürün görselinden arka planı kaldırır (RGBA döner).

    - mode="none": alfa kanalına dokunmaz (RGB ise tam opak).
    - mode="auto": şeffaf PNG ise mevcut alfayı korur; değilse varsa rembg, yoksa kenardan BFS flood-fill kullanır.
    - mode="flood": her zaman kenardan bağlantılı akıllı renk toleranslı flood-fill uygular.
    """
    rgba = src.convert("RGBA")
    if mode == "none":
        return rgba, "none"
    if mode == "auto" and _has_real_alpha(rgba):
        return rgba, "existing_alpha"
    if mode in ("auto", "rembg"):
        try:
            import rembg  # type: ignore
            out = rembg.remove(rgba).convert("RGBA")
            return out, "rembg"
        except Exception:
            if mode == "rembg":
                raise ProjectError("rembg kurulu değil; 'auto' veya 'flood' modunu kullanın.")

    # Saf Pillow, kenardan bağlantılı (4-komşuluk) flood-fill arka plan kaldırma.
    # Ürünün içindeki açık renk alanlara asla dokunmaz; yalnız dış kenarla bağlantılı arka planı siler.
    w, h = rgba.size
    # Çok büyük görsellerde maskeyi 512px uzun kenarda hızlı hesaplayıp tam çözünürlüğe yumuşakça büyüt
    max_side = 512
    scale = min(1.0, max_side / float(max(w, h)))
    sw = max(16, round(w * scale))
    sh = max(16, round(h * scale))
    small = rgba.convert("RGB").resize((sw, sh), Image.BILINEAR)
    px = small.load()

    # Dört köşe + kenar örneklerinden baskın arka plan rengini bul
    samples: list[tuple[int, int, int]] = []
    step_x = max(1, sw // 12)
    step_y = max(1, sh // 12)
    for x in range(0, sw, step_x):
        samples.append(px[x, 0])
        samples.append(px[x, sh - 1])
    for y in range(0, sh, step_y):
        samples.append(px[0, y])
        samples.append(px[sw - 1, y])
    # Medyan tabanlı arka plan rengi (aykırı kenar nesnelerinden etkilenmez)
    bg_r = sorted(c[0] for c in samples)[len(samples) // 2]
    bg_g = sorted(c[1] for c in samples)[len(samples) // 2]
    bg_b = sorted(c[2] for c in samples)[len(samples) // 2]
    bg_ref = (bg_r, bg_g, bg_b)

    tol = max(6, min(140, int(tolerance)))
    tol_sq = tol * tol * 3
    neighbor_tol_sq = max(10, int(tol * 0.65)) ** 2 * 3

    visited = bytearray(sw * sh)
    q: deque[tuple[int, int]] = deque()

    def _try_seed(x: int, y: int) -> None:
        idx = y * sw + x
        if visited[idx]:
            return
        if _color_dist_sq(px[x, y], bg_ref) <= tol_sq:
            visited[idx] = 1
            q.append((x, y))

    for x in range(sw):
        _try_seed(x, 0)
        _try_seed(x, sh - 1)
    for y in range(sh):
        _try_seed(0, y)
        _try_seed(sw - 1, y)

    while q:
        cx, cy = q.popleft()
        cur_c = px[cx, cy]
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < sw and 0 <= ny < sh:
                idx = ny * sw + nx
                if visited[idx]:
                    continue
                nc = px[nx, ny]
                if _color_dist_sq(nc, bg_ref) <= tol_sq or (
                    _color_dist_sq(nc, cur_c) <= neighbor_tol_sq
                    and _color_dist_sq(nc, bg_ref) <= int(tol_sq * 1.9)
                ):
                    visited[idx] = 1
                    q.append((nx, ny))

    # Ön plan = 255, arka plan = 0
    fg_bytes = bytes(0 if visited[i] else 255 for i in range(sw * sh))
    mask_small = Image.frombytes("L", (sw, sh), fg_bytes)
    # 1px içe-dışa kenar temizliği (küçük benekleri temizler)
    mask_small = mask_small.filter(ImageFilter.MedianFilter(3))
    mask_full = mask_small.resize((w, h), Image.BILINEAR)
    if feather > 0.05:
        mask_full = mask_full.filter(ImageFilter.GaussianBlur(float(feather)))
    # Çok az şey silindiyse veya her şey silindiyse güvenli fallback
    fg_count = sum(1 for v in fg_bytes if v > 128)
    if fg_count < len(fg_bytes) * 0.01:
        return rgba, "fallback_full"

    out = rgba.copy()
    existing_a = out.getchannel("A")
    combined_a = ImageChops.darker(existing_a, mask_full)
    out.putalpha(combined_a)
    return out, "flood_fill"


def _trim_alpha_bounds(im: Image.Image) -> Image.Image:
    """Şeffaf kenar boşluklarını kırpar ki ölçek ve ortalama ürünün gerçek gövdesine göre hesaplanır."""
    a = im.getchannel("A")
    bbox = a.point(lambda v: 255 if v > 16 else 0).getbbox()
    if not bbox:
        return im
    return im.crop(bbox)


def _render_backdrop(width: int, height: int, preset_id: str, backdrop_image: Path | None = None) -> Image.Image:
    if backdrop_image is not None and backdrop_image.is_file():
        with Image.open(backdrop_image) as bim:
            bg = bim.convert("RGB")
            # Oranı koruyarak ortadan doldur (cover)
            bw, bh = bg.size
            scale = max(width / max(1, bw), height / max(1, bh))
            nw, nh = max(width, round(bw * scale)), max(height, round(bh * scale))
            bg = bg.resize((nw, nh), Image.LANCZOS)
            left = (nw - width) // 2
            top = (nh - height) // 2
            return bg.crop((left, top, left + width, top + height))

    preset = _BACKDROPS_BY_ID.get(preset_id, _BACKDROPS_BY_ID["warm_oak"])
    top_c = preset["top"]
    mid_c = preset["horizon"]
    bot_c = preset["bottom"]
    horizon_y = int(height * 0.44)

    bg = Image.new("RGB", (width, height), top_c)
    draw = ImageDraw.Draw(bg)
    for y in range(height):
        if y <= horizon_y:
            t = y / max(1, horizon_y)
            c = tuple(round(top_c[i] + (mid_c[i] - top_c[i]) * t) for i in range(3))
        else:
            t = (y - horizon_y) / max(1, height - horizon_y)
            c = tuple(round(mid_c[i] + (bot_c[i] - mid_c[i]) * t) for i in range(3))
        draw.line([(0, y), (width, y)], fill=c)
    return bg


def make_cutout_asset(
    project_dir: str | Path,
    source_ref: str,
    *,
    mode: str = "auto",
    tolerance: int = 36,
    feather: float = 1.0,
) -> dict[str, Any]:
    """Bir proje görselini 0 CU dekupe edip 04_assets/references/<ad>_cutout.png olarak kaydeder."""
    root = Path(project_dir)
    ensure_layout(root)
    src_path = resolve_frame(root, source_ref, "ref")
    with Image.open(src_path) as im:
        cut, method = cutout_product_image(im, mode=mode, tolerance=tolerance, feather=feather)
        cut = _trim_alpha_bounds(cut)
    out_rel = f"04_assets/references/{src_path.stem}_cutout.png"
    out_abs = root / out_rel
    out_abs.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_abs.with_suffix(".tmp.png")
    cut.save(tmp, "PNG")
    tmp.replace(out_abs)
    a = cut.getchannel("A")
    small = a.resize((64, 64), Image.NEAREST).tobytes()
    cov = round(sum(1 for v in small if v > 128) / max(1, len(small)) * 100.0, 1)
    return {
        "path": out_rel,
        "width": cut.width,
        "height": cut.height,
        "method": method,
        "coverage_pct": cov,
    }


def stage_product_2d(
    project_dir: str | Path,
    *,
    product_ref: str,
    photo_id: str | None = None,
    name: str | None = None,
    width: int | None = None,
    height: int | None = None,
    x: float = 0.5,
    y: float = 0.56,
    scale: float = 0.58,
    rotation: float = 0.0,
    flip_x: bool = False,
    cutout_mode: str = "auto",
    cutout_tolerance: int = 36,
    backdrop: str = "warm_oak",
    backdrop_image: str | None = None,
    shadow_angle: float = 135.0,
    shadow_distance: float = 18.0,
    shadow_blur: float = 22.0,
    shadow_opacity: float = 0.45,
    scene_prompt: str = "",
    product_desc: str = "the staged product",
    director: dict[str, Any] | None = None,
    lock_product: bool = True,
    add_to_project: bool = True,
) -> dict[str, Any]:
    """2D tuvalde ürünü sahneler; layout + mask + shadow + bbox üretip projeye Photo kaydı yazar."""
    root = Path(project_dir)
    ensure_layout(root)
    proj = load_project(root)

    cw = max(256, min(4096, int(width or proj.width)))
    ch = max(256, min(4096, int(height or proj.height)))
    cw = (cw // 16) * 16
    ch = (ch // 16) * 16

    src_path = resolve_frame(root, product_ref, "ref")
    with Image.open(src_path) as raw_im:
        prod, cut_method = cutout_product_image(raw_im, mode=cutout_mode, tolerance=cutout_tolerance, feather=0.8)
        prod = _trim_alpha_bounds(prod)

    if flip_x:
        prod = prod.transpose(Image.FLIP_LEFT_RIGHT)

    # Hedef ölçek (tuvalin kısa kenarına orantılı)
    sc = max(0.08, min(1.35, float(scale)))
    target_box = min(cw, ch) * sc
    pw, ph = prod.size
    ratio = target_box / float(max(1, max(pw, ph)))
    nw = max(16, round(pw * ratio))
    nh = max(16, round(ph * ratio))
    prod = prod.resize((nw, nh), Image.LANCZOS)

    rot = float(rotation or 0.0)
    if abs(rot) > 0.05:
        # PIL rotate saat yönünün tersi olduğu için UI'daki saat yönü dereceyi negatif ver
        prod = prod.rotate(-rot, resample=Image.BICUBIC, expand=True)

    cx = max(0.05, min(0.95, float(x))) * cw
    cy = max(0.05, min(0.95, float(y))) * ch
    paste_x = round(cx - prod.width / 2.0)
    paste_y = round(cy - prod.height / 2.0)

    # 1. Arka plan
    bg_path = resolve_frame(root, backdrop_image, "first") if backdrop_image else None
    canvas = _render_backdrop(cw, ch, backdrop, backdrop_image=bg_path).convert("RGBA")

    # 2. Yönlü temas/düşme gölgesi (RGBA — hem layout'ta hem Restore.shadow'da kullanılır)
    prod_alpha = prod.getchannel("A")
    shadow_layer = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    sh_op = max(0.0, min(1.0, float(shadow_opacity)))
    if sh_op > 0.01:
        rad = math.radians(float(shadow_angle))
        dx = round(math.cos(rad) * float(shadow_distance))
        dy = round(math.sin(rad) * float(shadow_distance))
        sh_alpha_full = Image.new("L", (cw, ch), 0)
        sh_alpha_full.paste(prod_alpha, (paste_x + dx, paste_y + dy))
        blur_r = max(1.0, min(80.0, float(shadow_blur)))
        sh_alpha_full = sh_alpha_full.filter(ImageFilter.GaussianBlur(blur_r))
        # Gölge yoğunluğunu ölçekle
        sh_alpha_full = sh_alpha_full.point(lambda v: round(v * sh_op))
        shadow_rgb = Image.new("RGBA", (cw, ch), (18, 14, 12, 0))
        shadow_rgb.putalpha(sh_alpha_full)
        shadow_layer = shadow_rgb
        canvas = Image.alpha_composite(canvas, shadow_layer)

    # 3. Ürünü yerleştir ve kesin ürün maskesini çıkar
    fg_layer = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    fg_layer.paste(prod, (paste_x, paste_y), prod)
    canvas = Image.alpha_composite(canvas, fg_layer).convert("RGB")

    mask_full = Image.new("L", (cw, ch), 0)
    mask_full.paste(prod_alpha, (paste_x, paste_y))
    mask_bin = mask_full.point(lambda v: 255 if v >= 128 else 0)

    # 4. <obj_1> yerleşim kutusu (0..1000 ızgarası: [top, left, bottom, right])
    mb = mask_bin.getbbox() or (0, 0, cw, ch)
    b_left = max(0, min(998, round(mb[0] / cw * 1000)))
    b_top = max(0, min(998, round(mb[1] / ch * 1000)))
    b_right = max(b_left + 2, min(1000, round(mb[2] / cw * 1000)))
    b_bottom = max(b_top + 2, min(1000, round(mb[3] / ch * 1000)))
    bbox = [b_top, b_left, b_bottom, b_right]

    # Kimlik belirle
    pid = (photo_id or "").strip()
    if not pid:
        existing_ids = {p.id for p in proj.photos}
        n = len(proj.photos) + 1
        while f"sahne_{n}" in existing_ids:
            n += 1
        pid = f"sahne_{n}"

    layout_rel = f"{KEYFRAME_DIR}/{pid}_stage_layout.png"
    mask_rel = f"{KEYFRAME_DIR}/{pid}_stage_mask.png"
    shadow_rel = f"{KEYFRAME_DIR}/{pid}_stage_shadow.png"

    for rel, img in ((layout_rel, canvas), (mask_rel, mask_bin), (shadow_rel, shadow_layer)):
        dest = root / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(".tmp.png")
        img.save(tmp, "PNG")
        tmp.replace(dest)

    # Prompt derle: kilitliyken ürünün kendisini tarif etmeden yalnız çevreyi ve ışığı anlat
    bd_hint = _BACKDROPS_BY_ID.get(backdrop, _BACKDROPS_BY_ID["warm_oak"])["prompt_hint"]
    user_scene = (scene_prompt or "").strip() or bd_hint
    if lock_product:
        base_prompt = (
            f"Create a realistic editorial product photograph around the locked subject at <obj_1> in <ref_image_0>, "
            f"{user_scene}. Seamlessly blend natural grounded contact shadows, matching ambient bounce light, "
            "authentic surface materials, and natural photographic depth around the untouched locked product."
        )
    else:
        base_prompt = (
            f"Create a realistic commercial product photograph featuring {product_desc.strip() or 'the product'} "
            f"at <obj_1> arranged as in <ref_image_0>, {user_scene}. Natural grounded shadows and authentic textures."
        )
    norm_dir = director_mod.normalize_director(director)
    final_prompt = director_mod.apply_director_prompt(base_prompt, norm_dir, kind="photo") if norm_dir else base_prompt

    photo_dict: dict[str, Any] = {
        "id": pid,
        "name": (name or "").strip() or f"2D Sahne · {src_path.stem}"[:60],
        "layout": layout_rel,
        "refs": [],
        "prompt": final_prompt,
        "boxes": [{"bbox": bbox, "desc": (product_desc or "product").strip()[:200]}],
        "denoise": 0.92,
    }
    if norm_dir:
        photo_dict["director"] = norm_dir
    if lock_product:
        photo_dict["lock"] = [mask_rel]
        photo_dict["restore"] = {
            "source": layout_rel,
            "masks": [mask_rel],
            "shadow": shadow_rel,
            "shadow_strength": round(max(0.2, min(1.0, sh_op + 0.15)), 2),
            "grain": 0.35,
        }

    if add_to_project:
        raw = json.loads((root / PROJECT_FILE).read_text(encoding="utf-8"))
        photos = [p for p in raw.get("photos", []) if p.get("id") != pid]
        photos.append(photo_dict)
        raw["photos"] = photos
        Project.model_validate(raw)
        tmp = root / (PROJECT_FILE + ".tmp")
        tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(root / PROJECT_FILE)

    return {
        "photo_id": pid,
        "layout": layout_rel,
        "mask": mask_rel,
        "shadow": shadow_rel,
        "bbox": bbox,
        "width": cw,
        "height": ch,
        "cutout_method": cut_method,
        "photo": photo_dict,
    }
