"""Otomatik Gemini Asset Sheet Uretici + Milimetrik Panel Kirpici + _library Aktarici.

Kullanim:
  .venv/Scripts/python.exe tools/generate_gemini_universe.py --group characters
  .venv/Scripts/python.exe tools/generate_gemini_universe.py --group all
  .venv/Scripts/python.exe tools/generate_gemini_universe.py --only chr_07_boy_noah env_living_01_wide

Ozellikler:
  - API anahtarini guvenle Colab Video Studio AIKeyStore('gemini') veya GEMINI_API_KEY uzerinden okur (asla yazdirmaz).
  - Mevcut PNG'leri atlar (--force ile yeniden uretir); yarim kalirsa kaldigi yerden devam eder.
  - Alt acilar icin ust (parent) PNG'yi Gemini'ye coklu-gorsel (inline_data) olarak otomatik zincirler -> %100 ayni oda/ev!
  - 3-panel karakter/hayvan/el/puzzle ve 2x2 kutu/teneke sheet'lerini koyu bolme cizgisinden milimetrik kirpip _library'ye aktarir.
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Optional

from PIL import Image

# Proje kaynagini yukle
ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "src") not in sys.path:
    sys.path.insert(0, str(ROOT / "src"))

from studio.ai import AIKeyStore
from studio.library import AssetLibrary

BASE = Path(r"C:\Users\musta\Documents\Colab Video Studio")
SPEC_PROJECT = "universe_sheets_qwen21"
OUT_PROJECT = "universe_sheets_gemini"
DEFAULT_MODEL = "gemini-3.1-flash-image"


def _load_gemini_key() -> str:
    env_k = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
    if env_k:
        return env_k
    val = AIKeyStore().get("gemini")
    key = val[0] if isinstance(val, tuple) else val
    key_s = str(key or "").strip()
    if not key_s:
        raise SystemExit("Gemini API anahtari bulunamadi (Ayarlar -> Yapay Zeka -> Gemini veya GEMINI_API_KEY).")
    return key_s


def _find_three_panel_dividers(im: Image.Image) -> tuple[int, int]:
    """Ust %5 ve alt %5 temiz gri banttan iki dikey koyu bolme cizgisini tam piksel olarak bulur."""
    g = im.convert("L")
    w, h = g.size
    px = g.load()
    ys = list(range(4, min(40, max(12, h // 10)))) + list(range(max(h - 40, h * 9 // 10), h - 4))
    col_means = [sum(px[x, y] for y in ys) / max(1, len(ys)) for x in range(w)]
    d1 = min(range(int(w * 0.27), int(w * 0.43)), key=lambda x: col_means[x])
    d2 = min(range(int(w * 0.57), int(w * 0.73)), key=lambda x: col_means[x])
    # Gercekten belirgin koyu cizgi yoksa tam 1/3 - 2/3 kullan
    if col_means[d1] > 105:
        d1 = w // 3
    if col_means[d2] > 105:
        d2 = (2 * w) // 3
    return d1, d2


def _find_2x2_dividers(im: Image.Image) -> tuple[int, int]:
    """2x2 ortografik sheet icin orta dikey (cx) ve yatay (cy) koyu bolme cizgisini bulur."""
    g = im.convert("L")
    w, h = g.size
    px = g.load()
    ys = list(range(4, min(40, h // 10))) + list(range(max(h - 40, h * 9 // 10), h - 4))
    xs = list(range(4, min(40, w // 10))) + list(range(max(w - 40, w * 9 // 10), w - 4))
    col_means = [sum(px[x, y] for y in ys) / max(1, len(ys)) for x in range(w)]
    row_means = [sum(px[x, y] for x in xs) / max(1, len(xs)) for y in range(h)]
    cx = min(range(int(w * 0.42), int(w * 0.58)), key=lambda x: col_means[x])
    cy = min(range(int(h * 0.42), int(h * 0.58)), key=lambda y: row_means[y])
    if col_means[cx] > 105:
        cx = w // 2
    if row_means[cy] > 105:
        cy = h // 2
    return cx, cy


def _gemini_generate_image(
    key: str,
    model: str,
    prompt: str,
    aspect_ratio: str = "16:9",
    parent_png: Optional[Path] = None,
    max_retries: int = 4,
) -> bytes:
    parts: list[dict] = []
    if parent_png is not None and parent_png.is_file():
        b64 = base64.b64encode(parent_png.read_bytes()).decode("ascii")
        parts.append({"inline_data": {"mime_type": "image/png", "data": b64}})
    parts.append({"text": prompt})

    body = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "responseModalities": ["IMAGE"],
            "imageConfig": {"aspectRatio": aspect_ratio},
        },
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    data_bytes = json.dumps(body).encode("utf-8")

    last_err = ""
    for attempt in range(max_retries):
        req = urllib.request.Request(
            url,
            data=data_bytes,
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": key,
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=180) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            for cand in payload.get("candidates") or []:
                for part in (cand.get("content") or {}).get("parts") or []:
                    inl = part.get("inlineData") or part.get("inline_data")
                    if inl and inl.get("data"):
                        raw = base64.b64decode(inl["data"])
                        # Lossless PNG'ye normalize et
                        with Image.open(io.BytesIO(raw)) as im:
                            buf = io.BytesIO()
                            im.convert("RGB").save(buf, format="PNG")
                            return buf.getvalue()
            last_err = f"Yanitta gorsel yok: {json.dumps(payload)[:300]}"
        except urllib.error.HTTPError as e:
            err_txt = ""
            try:
                err_txt = e.read().decode("utf-8", errors="ignore")[:300]
            except Exception:
                pass
            last_err = f"HTTP {e.code}: {err_txt}"
            if e.code in (429, 500, 503):
                wait_s = min(60, 4 * (2 ** attempt))
                print(f"  [bekle {wait_s}s] {last_err[:120]}", flush=True)
                time.sleep(wait_s)
                continue
            raise RuntimeError(last_err) from None
        except Exception as e:
            last_err = str(e)
            time.sleep(3)
    raise RuntimeError(f"Gemini gorsel uretimi basarisiz ({max_retries} deneme): {last_err}")


def _ingest_one_to_library(lib: AssetLibrary, by_handle: dict[str, str], photo_spec: dict, png_path: Path, is_first_for_handle: bool) -> None:
    handle = str(photo_spec["handle"]).lower()
    aid = by_handle.get(handle)
    if not aid:
        return
    kind = photo_spec["kind"]
    pid = photo_spec["id"]

    with Image.open(png_path) as raw:
        im = raw.convert("RGB")
        w, h = im.size
        pad = 6

        if kind in ("3panel", "3panel_pet", "3panel_hands", "3panel_product"):
            # Mevcut eski/kopya ref varsa temizle (sadece bu asset'e yeni temiz set girsin)
            cur = lib.get_asset(aid)
            for r in list(cur["references"]):
                lib.delete_reference(aid, r["id"])
            sheet_slot = "product_sheet" if kind == "3panel_product" else "character_sheet"
            lib.add_reference_from_path(aid, png_path, slot=sheet_slot, caption=f"Gemini 3-Panel Master ({pid})")
            d1, d2 = _find_three_panel_dividers(im)
            if kind == "3panel":
                triplets = [
                    ("full_body", "Kafasız Tam Boy — Nötr Kıyafet & Boş Eller (#888888)"),
                    ("face_closeup", "Tek Ana Yüz Yakın Portre — Gemini (#888888)"),
                    ("back", "Tam Boy Arka Görünüm — Boş Eller (#888888)"),
                ]
                def_slot = "face_closeup"
            elif kind == "3panel_pet":
                triplets = [
                    ("side", "Tam Gövde Yan Profil (#888888)"),
                    ("face_closeup", "Ön Yüz & Göz Yakın Portre (#888888)"),
                    ("three_quarter", "3/4 Arka-Yan Oturuş (#888888)"),
                ]
                def_slot = "face_closeup"
            elif kind == "3panel_hands":
                triplets = [
                    ("clothing", "Kadın POV Eller — 45° (#888888)"),
                    ("distinctive_features", "Erkek POV Eller — 45° (#888888)"),
                    ("other", "Çocuk POV Eller — 45° (#888888)"),
                ]
                def_slot = "clothing"
            else:
                triplets = [
                    ("artwork", "90° Üstten Ölçek & Parça Yoğunluğu"),
                    ("hero_view", "35° Stüdyo Perspektif Görünüm"),
                    ("macro_only", "YALNIZ MAKRO — 2 mm Eska Kenar Kesiti"),
                ]
                def_slot = "hero_view"

            boxes = [
                (0, 0, max(16, d1 - pad), h),
                (min(w - 16, d1 + pad), 0, max(d1 + pad + 16, d2 - pad), h),
                (min(w - 16, d2 + pad), 0, w, h),
            ]
            def_id = None
            for (slot, cap), box in zip(triplets, boxes):
                crop = im.crop(box)
                buf = io.BytesIO()
                crop.save(buf, format="PNG")
                raw_b = buf.getvalue()
                before = {r["id"] for r in lib.get_asset(aid)["references"]}
                ser = lib.add_reference(aid, f"{pid}_{slot}.png", io.BytesIO(raw_b), len(raw_b), slot=slot, caption=cap)
                added = [r["id"] for r in ser["references"] if r["id"] not in before]
                if slot == def_slot and added:
                    def_id = added[0]
            if def_id:
                lib.update_asset(aid, {"default_ref_id": def_id})
            return

        if kind == "2x2":
            cur = lib.get_asset(aid)
            for r in list(cur["references"]):
                lib.delete_reference(aid, r["id"])
            lib.add_reference_from_path(aid, png_path, slot="product_sheet", caption=f"Gemini 2×2 Ortografik Kutu Sheet ({pid})")
            cx, cy = _find_2x2_dividers(im)
            quads = [
                ("box", "Kapalı 3/4 Kutu Hero (#888888)", (0, 0, max(16, cx - pad), max(16, cy - pad))),
                ("packaging", "Üst Kapak 90° Görünüm (#888888)", (min(w - 16, cx + pad), 0, w, max(16, cy - pad))),
                ("box_open", "Açık Kutu & Dolu Parçalar (#888888)", (0, min(h - 16, cy + pad), max(16, cx - pad), h)),
                ("other", "Yan Profil Kalınlık Görünümü (#888888)", (min(w - 16, cx + pad), min(h - 16, cy + pad), w, h)),
            ]
            def_id = None
            for slot, cap, box in quads:
                crop = im.crop(box)
                buf = io.BytesIO()
                crop.save(buf, format="PNG")
                raw_b = buf.getvalue()
                before = {r["id"] for r in lib.get_asset(aid)["references"]}
                ser = lib.add_reference(aid, f"{pid}_{slot}.png", io.BytesIO(raw_b), len(raw_b), slot=slot, caption=cap)
                added = [r["id"] for r in ser["references"] if r["id"] not in before]
                if slot == "box" and added:
                    def_id = added[0]
            if def_id:
                lib.update_asset(aid, {"default_ref_id": def_id})
            return

        # Tekil ortam veya knolling prop karesi
        if kind == "knolling":
            slot = "knolling_kit"
        elif "schematic_map" in pid or "site_map" in pid:
            slot = "schematic_map"
        elif "_90" in pid or "rug_90" in pid:
            slot = "topdown_surface"
        elif "_45" in pid or "table" in pid or "island" in pid or "desk" in pid or "console" in pid:
            slot = "table_surface"
        elif "reverse" in pid or "door" in pid or "nook" in pid or "window_seat" in pid:
            slot = "reverse_wall"
        elif "corner" in pid:
            slot = "alternate_angle"
        else:
            slot = "wide_establishing"

        if is_first_for_handle:
            # Yenileme sirasinda bu mekanin eski tasarim gorsellerini temizle ki eski/yeni karismasin
            cur = lib.get_asset(aid)
            for r in list(cur["references"]):
                lib.delete_reference(aid, r["id"])

        before = {r["id"] for r in lib.get_asset(aid)["references"]}
        ser = lib.add_reference_from_path(aid, png_path, slot=slot, caption=f"Gemini — {photo_spec['name']}")
        added = [r["id"] for r in ser["references"] if r["id"] not in before]
        if (is_first_for_handle or kind == "knolling") and added:
            lib.update_asset(aid, {"default_ref_id": added[0]})


def _load_universe_specs() -> list[dict]:
    """universe_sheets_qwen21/project.json + _library uzerinden tum 49 kare tanimini yukler."""
    pjson = BASE / SPEC_PROJECT / "project.json"
    proj = json.loads(pjson.read_text(encoding="utf-8"))
    lib = AssetLibrary(BASE / "_library")

    # photo_id -> (category, handle, kind) ters haritasi
    pid_meta: dict[str, dict] = {}
    for a in lib.list_assets()["assets"]:
        extra = (a.get("visual_characteristics") or {}).get("extra") or {}
        handle = extra.get("handle") or ""
        bjson = extra.get("bootstrap_refs_json")
        if not bjson:
            continue
        try:
            items = json.loads(bjson)
        except Exception:
            continue
        for idx, it in enumerate(items):
            pid = it.get("photo_id")
            if not pid:
                continue
            pid_meta[pid] = {
                "category": a["category"],
                "handle": handle,
                "is_first": idx == 0,
            }

    specs: list[dict] = []
    for ph in proj["photos"]:
        pid = ph["id"]
        meta = pid_meta.get(pid, {"category": "other", "handle": "", "is_first": False})
        refs = ph.get("refs") or []
        parent = Path(refs[0]).stem if refs else None
        if pid.startswith(("chr_10_", "chr_11_")):
            kind = "3panel_pet"
        elif pid.startswith("chr_13_"):
            kind = "3panel_hands"
        elif pid.startswith("chr_"):
            kind = "3panel"
        elif pid.startswith(("prd_07_", "prd_08_")):
            kind = "2x2"
        elif pid.startswith("prd_"):
            kind = "3panel_product"
        elif pid.startswith("prp_"):
            kind = "knolling"
        else:
            kind = "room_child" if parent else "room_root"
        specs.append({
            "id": pid,
            "name": ph.get("name") or pid,
            "prompt": ph["prompt"],
            "parent": parent,
            "kind": kind,
            "category": meta["category"],
            "handle": meta["handle"],
            "is_first": meta["is_first"],
        })
    return specs


def _enrich_gemini_prompt(spec: dict) -> str:
    parent = spec.get("parent")
    base_p = spec["prompt"].replace(
        "<ref_image_0>",
        "the attached reference photograph" if parent else "the reference",
    )
    kind = spec["kind"]
    if kind in ("3panel", "3panel_pet", "3panel_hands"):
        extra = (
            " Photographed on a calibrated medium-format studio camera with an 85mm prime lens, crisp true-to-life color accuracy, "
            "authentic natural anatomy, zero airbrushing, zero beautification, zero CGI gloss, "
            "and strictly zero text, labels, letters, or watermarks anywhere on the image. Widescreen 16:9."
        )
    elif kind == "3panel_product":
        extra = (
            " Captured with calibrated commercial studio tabletop macro optics, true physical millimeter depth, "
            "realistic fibrous cardboard die-cut precision, strictly zero text overlays or labels. Widescreen 16:9."
        )
    elif kind == "2x2":
        extra = (
            " Captured with calibrated studio product photography optics, exact rectangular packaging symmetry, "
            "crisp crease folds or rolled metal edges, strictly zero text overlays or callout labels. Square 1:1."
        )
    elif kind == "knolling":
        extra = (
            " Captured on a calibrated 85mm commercial tabletop camera, true relative real-world object sizes, "
            "zero overlapping edges, strictly zero text or labels. Widescreen 16:9."
        )
    else:
        extra = (
            " Architectural Digest editorial real-world photography realism, completely empty scene with zero people, zero pets, "
            "zero products, zero tabletop clutter, and strictly zero text or watermarks. Widescreen 16:9."
        )
    return base_p + extra


def main() -> int:
    ap = argparse.ArgumentParser(description="Otomatik Gemini Asset Sheet Uretici + _library Aktarici")
    ap.add_argument("--group", default="all", choices=["all", "characters", "environments", "products", "props"])
    ap.add_argument("--only", nargs="*", help="Sadece belirli kare ID'lerini uret")
    ap.add_argument("--model", default=DEFAULT_MODEL, help=f"Gemini gorsel modeli (varsayilan: {DEFAULT_MODEL})")
    ap.add_argument("--force", action="store_true", help="Mevcut PNG'leri de yeniden uret")
    ap.add_argument("--dry-run", action="store_true", help="API cagirmadan is listesini goster")
    ap.add_argument("--delay", type=float, default=1.5, help="Istekler arasi bekleme (saniye)")
    args = ap.parse_args()

    specs = _load_universe_specs()
    if args.only:
        want = set(args.only)
        todo = [s for s in specs if s["id"] in want]
    elif args.group != "all":
        todo = [s for s in specs if s["category"] == args.group]
    else:
        todo = list(specs)

    kf_dir = BASE / OUT_PROJECT / "04_assets" / "keyframes"
    kf_dir.mkdir(parents=True, exist_ok=True)

    if args.dry_run:
        for s in todo:
            exists = (kf_dir / f"{s['id']}.png").is_file()
            print(f"  [{'SKIP' if exists and not args.force else 'GEN '}] {s['id']:32s} | {s['kind']:14s} | parent={s['parent']}")
        return 0

    key = _load_gemini_key()
    lib = AssetLibrary(BASE / "_library")
    by_handle = {}
    for a in lib.list_assets()["assets"]:
        h = str(((a.get("visual_characteristics") or {}).get("extra") or {}).get("handle") or "").strip().lower()
        if h:
            by_handle[h] = a["id"]

    ok_n, skip_n, fail_n = 0, 0, 0
    for idx, s in enumerate(todo, 1):
        pid = s["id"]
        dst = kf_dir / f"{pid}.png"
        if dst.is_file() and not args.force:
            print(f"[{idx}/{len(todo)}] ATLANDI (zaten var): {pid}", flush=True)
            skip_n += 1
            continue

        parent_png = (kf_dir / f"{s['parent']}.png") if s.get("parent") else None
        if s.get("parent") and (parent_png is None or not parent_png.is_file()):
            print(f"[{idx}/{len(todo)}] UYARI: ust kare henuz yok ({s['parent']}), sifirdan uretiliyor...", flush=True)
            parent_png = None

        ar = "1:1" if s["kind"] == "2x2" else "16:9"
        prompt = _enrich_gemini_prompt(s)
        print(f"[{idx}/{len(todo)}] URETILIYOR ({args.model}, {ar}, parent={s.get('parent')}): {pid} ...", flush=True)
        t0 = time.time()
        try:
            png_bytes = _gemini_generate_image(key, args.model, prompt, aspect_ratio=ar, parent_png=parent_png)
            dst.write_bytes(png_bytes)
            _ingest_one_to_library(lib, by_handle, s, dst, is_first_for_handle=s["is_first"])
            with Image.open(dst) as im:
                print(f"  -> TAMAM ({im.width}x{im.height}, {len(png_bytes)//1024} KB, {time.time()-t0:.1f}s) -> _library ok!", flush=True)
            ok_n += 1
        except Exception as e:
            print(f"  -> HATA ({pid}): {e}", flush=True)
            fail_n += 1
        if idx < len(todo) and args.delay > 0:
            time.sleep(args.delay)

    print(f"\nOZET: uretilen={ok_n} · atlanan={skip_n} · hatali={fail_n} · toplam={len(todo)}", flush=True)
    return 0 if fail_n == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
