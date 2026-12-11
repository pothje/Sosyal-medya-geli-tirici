# -*- coding: utf-8 -*-
"""Çok-panelli Asset Sheet kesici (Grid Bleed önleyici — macOS / Windows / Linux).

FLUX 3 Klein ile üretilen:
  - 3-panelli Karakter Turnaround Sheet (--mode 3panel -> front.png, back.png, closeup.png)
  - 2x2 Ortografik Prop Sheet          (--mode 2x2    -> front.png, side.png, rear.png, top_3q.png)
  - 3x3 Storyboard / Contact Sheet     (--mode 3x3    -> shot_01.png .. shot_09.png)
görsellerindeki ince koyu ayırıcı çizgileri otomatik temizleyip tekil temiz PNG'lere böler.

Örnek kullanım:
  python3 tools/blender_modeling/slice_asset_sheets.py \
      --input elena_3panel_turnaround.png --mode 3panel --out-dir ./sliced_elena
"""
from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image, ImageOps


MODE_SPECS: dict[str, tuple[int, int, list[str]]] = {
    "3panel": (1, 3, ["front", "back", "closeup"]),
    "3panel_single_face": (1, 3, ["full_body", "face_closeup", "back"]),
    "2x2": (2, 2, ["front", "side", "rear", "top_3q"]),
    "3x3": (3, 3, [f"shot_{i:02d}" for i in range(1, 10)]),
}


def _row_mean_luma(gray: Image.Image) -> list[float]:
    w, h = gray.size
    px = gray.load()
    return [sum(px[x, y] for x in range(w)) / max(1, w) for y in range(h)]


def _col_mean_luma(gray: Image.Image) -> list[float]:
    w, h = gray.size
    px = gray.load()
    return [sum(px[x, y] for y in range(h)) / max(1, h) for x in range(w)]


def _trim_dark_borders(im: Image.Image, max_trim_frac: float = 0.06, dark_thresh: float = 72.0) -> Image.Image:
    """Kırpılan panel kenarlarında kalan ince koyu bölme çizgilerini otomatik temizler."""
    gray = im.convert("L")
    w, h = gray.size
    max_x = max(1, int(w * max_trim_frac))
    max_y = max(1, int(h * max_trim_frac))

    cols = _col_mean_luma(gray)
    rows = _row_mean_luma(gray)

    left = 0
    while left < max_x and cols[left] < dark_thresh:
        left += 1
    right = w
    while (w - right) < max_x and cols[right - 1] < dark_thresh:
        right -= 1
    top = 0
    while top < max_y and rows[top] < dark_thresh:
        top += 1
    bottom = h
    while (h - bottom) < max_y and rows[bottom - 1] < dark_thresh:
        bottom -= 1

    # 2 px güvenlik payı: anti-alias kalıntı gri-siyah kenar şeridini de temizle
    pad_x = 2 if (right - left) > 20 else 0
    pad_y = 2 if (bottom - top) > 20 else 0
    x0 = min(left + pad_x, right - 1)
    y0 = min(top + pad_y, bottom - 1)
    x1 = max(x0 + 1, right - pad_x)
    y1 = max(y0 + 1, bottom - pad_y)
    return im.crop((x0, y0, x1, y1))


def slice_sheet(
    input_path: Path,
    out_dir: Path,
    mode: str = "3panel",
    prefix: str = "",
    trim_dividers: bool = True,
    extra_inset_px: int = 0,
) -> list[Path]:
    if mode not in MODE_SPECS:
        raise ValueError(f"Desteklenmeyen mod: {mode!r} (seçenekler: {', '.join(MODE_SPECS)})")
    rows, cols, names = MODE_SPECS[mode]
    out_dir.mkdir(parents=True, exist_ok=True)

    written: list[Path] = []
    with Image.open(input_path) as raw:
        im = ImageOps.exif_transpose(raw).convert("RGB")
        w, h = im.size
        cell_w = w / cols
        cell_h = h / rows
        idx = 0
        for r in range(rows):
            for c in range(cols):
                x0 = int(round(c * cell_w)) + extra_inset_px
                y0 = int(round(r * cell_h)) + extra_inset_px
                x1 = int(round((c + 1) * cell_w)) - extra_inset_px
                y1 = int(round((r + 1) * cell_h)) - extra_inset_px
                x0, y0 = max(0, x0), max(0, y0)
                x1, y1 = min(w, max(x0 + 1, x1)), min(h, max(y0 + 1, y1))
                panel = im.crop((x0, y0, x1, y1))
                if trim_dividers:
                    panel = _trim_dark_borders(panel)
                stem = f"{prefix}_{names[idx]}" if prefix else names[idx]
                dest = out_dir / f"{stem}.png"
                panel.save(dest, format="PNG")
                written.append(dest)
                idx += 1
    return written


def build_ingredients_sheet(
    image_paths: list[Path],
    out_path: Path,
    *,
    width: int = 1280,
    height: int = 720,
    pad: int = 16,
) -> Path:
    """Kirpilmis temiz tekil PNG'lerden LTX-2.5 IC-LoRA-Ingredients icin saf siyah (#000000), yazisiz sayfa olusturur."""
    import math

    if not image_paths:
        raise ValueError("En az 1 gorsel yolu gerekli")
    n = len(image_paths)
    if n == 1:
        cols, rows = 1, 1
    elif n == 2:
        cols, rows = 2, 1
    elif n == 3:
        cols, rows = 3, 1
    elif n == 4:
        cols, rows = 2, 2
    else:
        cols = 3
        rows = int(math.ceil(n / 3))

    w, h, p = max(256, int(width)), max(256, int(height)), max(0, int(pad))
    cell_w = max(64, (w - (cols + 1) * p) // cols)
    cell_h = max(64, (h - (rows + 1) * p) // rows)
    canvas = Image.new("RGB", (w, h), color=(0, 0, 0))

    for idx, src in enumerate(image_paths):
        r, c = divmod(idx, cols)
        items_in_row = cols if (r < rows - 1 or n % cols == 0) else (n % cols)
        row_total_w = items_in_row * cell_w + (items_in_row - 1) * p
        row_start_x = (w - row_total_w) // 2
        cx0 = row_start_x + c * (cell_w + p)
        cy0 = p + r * (cell_h + p)
        with Image.open(src) as raw:
            im = ImageOps.exif_transpose(raw)
            if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
                rgba = im.convert("RGBA")
                rgba.thumbnail((cell_w, cell_h), Image.Resampling.LANCZOS)
                tile = Image.new("RGB", rgba.size, color=(0, 0, 0))
                tile.paste(rgba, (0, 0), mask=rgba.split()[3])
            else:
                tile = im.convert("RGB")
                tile.thumbnail((cell_w, cell_h), Image.Resampling.LANCZOS)
            ox = cx0 + (cell_w - tile.width) // 2
            oy = cy0 + (cell_h - tile.height) // 2
            canvas.paste(tile, (ox, oy))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, format="PNG")
    return out_path


def main() -> int:
    ap = argparse.ArgumentParser(description="Asset Sheet kesici (Grid Bleed önleyici) ve LTX-2.5 Ingredients birleştirici")
    ap.add_argument("--input", help="Kaynak sheet PNG/JPG dosyası (kırpma modu)")
    ap.add_argument("--out-dir", help="Kırpılmış tekil PNG çıktılarının klasörü")
    ap.add_argument("--mode", default="3panel", choices=sorted(MODE_SPECS), help="3panel | 3panel_single_face | 2x2 | 3x3")
    ap.add_argument("--prefix", default="", help="İsteğe bağlı dosya adı öneki (ör. elena)")
    ap.add_argument("--no-trim", action="store_true", help="Otomatik koyu ayırıcı temizlemeyi kapat")
    ap.add_argument("--inset", type=int, default=0, help="Her panel kenarından ek piksel kırpma")
    ap.add_argument("--build-ingredients", nargs="+", metavar="IMG", help="LTX-2.5 Ingredients siyah zeminli sheet için tekil PNG yolları")
    ap.add_argument("--out", help="--build-ingredients çıktısının kaydedileceği PNG yolu")
    ap.add_argument("--width", type=int, default=1280, help="Ingredients sheet genişliği (varsayılan 1280)")
    ap.add_argument("--height", type=int, default=720, help="Ingredients sheet yüksekliği (varsayılan 720)")
    a = ap.parse_args()

    if a.build_ingredients:
        if not a.out:
            ap.error("--build-ingredients için --out gereklidir")
        dest = build_ingredients_sheet(
            [Path(p) for p in a.build_ingredients],
            Path(a.out),
            width=a.width,
            height=a.height,
        )
        print(f"INGREDIENTS {dest.name} ({a.width}x{a.height}, #000000) -> {dest}")
        return 0

    if not a.input or not a.out_dir:
        ap.error("Kırpma modu için --input ve --out-dir gereklidir (veya --build-ingredients kullanın)")

    files = slice_sheet(
        Path(a.input),
        Path(a.out_dir),
        mode=a.mode,
        prefix=a.prefix,
        trim_dividers=not a.no_trim,
        extra_inset_px=max(0, a.inset),
    )
    for f in files:
        with Image.open(f) as im:
            print(f"SLICED {f.name} ({im.width}x{im.height}) -> {f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
