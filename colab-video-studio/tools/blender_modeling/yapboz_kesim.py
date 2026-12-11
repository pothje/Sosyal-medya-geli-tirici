# -*- coding: utf-8 -*-
"""Yapboz kesim deseni uretici -> SVG (vektorel, tekrarlanabilir).

Klasik gecmeli (interlocking) parca kenarlari: her ic kenarin ortasinda
cember yaklasimli bir tirnak (tab), yonu ve boyu tohumlu rastgele.

Kullanim:
  python yapboz_kesim.py --cols 14 --rows 18 --w 3450 --h 4395 --out kesim_252.svg
  python yapboz_kesim.py --preset 252 --out kesim_252.svg

VillaLush yapboz varyantlari (TEMA.md):
  110 dikey  2550x3150   10 x 11
  252 dikey  3450x4395   14 x 18
  520 dikey  5100x6300   20 x 26
  1014 dikey 5768x8700   26 x 39
"""

from __future__ import annotations

import argparse
import math
import random

# parca sayisi -> (sutun, satir, baski px genislik, yukseklik)
PRESETS = {
    "110": (10, 11, 2550, 3150),
    "252": (14, 18, 3450, 4395),
    "520": (20, 26, 5100, 6300),
    "1014": (26, 39, 5768, 8700),
    "30": (6, 5, 4500, 3600),          # cocuk yatay 30 parca
}

K = 0.5523  # cember -> kubik bezier sabiti


def edge_path(x0: float, y0: float, x1: float, y1: float, rnd: random.Random,
              force_s: float | None = None, with_move: bool = True) -> str:
    """(x0,y0)-(x1,y1) arasi tirnakli kenar; SVG path komutlari dondurur.

    force_s: tirnak yonunu sabitler (+1 disa, -1 ice). with_move=False ise
    bastaki "M" atlanir — kapali tek parca sekli kurarken kullanilir.
    """
    length = math.hypot(x1 - x0, y1 - y0)
    ux, uy = (x1 - x0) / length, (y1 - y0) / length      # kenar yonu
    nx, ny = -uy, ux                                     # normal

    s = force_s if force_s is not None else rnd.choice((1.0, -1.0))  # tirnak yonu
    scale = rnd.uniform(0.92, 1.08)                      # tirnak boyu
    shift = rnd.uniform(-0.025, 0.025)                   # tirnak kaymasi
    r = 0.105 * scale                                    # tirnak yaricapi (kenar birimi)
    tab = 0.21 * scale                                   # tirnak yuksekligi
    mid = 0.5 + shift
    neck0, neck1 = mid - 0.085, mid + 0.085
    cy = (tab - r) * s                                   # cember merkezi (normal eksende)

    def P(u: float, v: float) -> str:
        """kenar koordinatindan (u: 0..1, v: normal) mutlak noktaya."""
        px = x0 + ux * length * u + nx * length * v
        py = y0 + uy * length * u + ny * length * v
        return "%.2f %.2f" % (px, py)

    d = (["M " + P(0.0, 0.0)] if with_move else []) + ["L " + P(neck0 - 0.08, 0.0)]
    # boyun: duz kisimdan cemberin sol ucuna
    d.append("C %s %s %s" % (P(neck0 - 0.02, 0.0), P(mid - r - 0.03, cy * 0.55), P(mid - r, cy)))
    # tirnak basi: iki ceyrek cember
    d.append("C %s %s %s" % (P(mid - r, cy + K * r * s), P(mid - K * r, cy + r * s), P(mid, cy + r * s)))
    d.append("C %s %s %s" % (P(mid + K * r, cy + r * s), P(mid + r, cy + K * r * s), P(mid + r, cy)))
    # boyun: cemberin sag ucundan duz kisma
    d.append("C %s %s %s" % (P(mid + r + 0.03, cy * 0.55), P(neck1 + 0.02, 0.0), P(neck1 + 0.08, 0.0)))
    d.append("L " + P(1.0, 0.0))
    return " ".join(d)


def piece_path(x: float, y: float, w: float, h: float,
               tabs: tuple = (1, -1, 1, -1), seed: int = 3) -> str:
    """Tek bir yapboz parcasinin kapali silueti (ikon/amblem icin).

    tabs: (ust, sag, alt, sol) — +1 disa tirnak, -1 ice girinti.
    """
    rnd = random.Random(seed)
    ust, sag, alt, sol = (float(t) for t in tabs)
    d = [edge_path(x, y, x + w, y, rnd, force_s=-ust, with_move=True)]
    d.append(edge_path(x + w, y, x + w, y + h, rnd, force_s=-sag, with_move=False))
    d.append(edge_path(x + w, y + h, x, y + h, rnd, force_s=-alt, with_move=False))
    d.append(edge_path(x, y + h, x, y, rnd, force_s=-sol, with_move=False))
    return " ".join(d) + " Z"


def build_svg(cols: int, rows: int, w: float, h: float, seed: int,
              stroke: float, color: str, corner: float, border: bool,
              bg: str = "") -> str:
    rnd = random.Random(seed)
    pw, ph = w / cols, h / rows
    paths = []

    # dikey ic kesikler
    for i in range(1, cols):
        x = i * pw
        for j in range(rows):
            paths.append(edge_path(x, j * ph, x, (j + 1) * ph, rnd))
    # yatay ic kesikler
    for j in range(1, rows):
        y = j * ph
        for i in range(cols):
            paths.append(edge_path(i * pw, y, (i + 1) * pw, y, rnd))

    out = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<svg xmlns="http://www.w3.org/2000/svg" width="%g" height="%g" viewBox="0 0 %g %g">' % (w, h, w, h),
    ]
    if bg:
        out.append('<rect x="0" y="0" width="%g" height="%g" fill="%s" data-rol="zemin"/>' % (w, h, bg))
    out += [
        '<g fill="none" stroke="%s" stroke-width="%g" stroke-linecap="round" '
        'stroke-linejoin="round" data-rol="kesim">' % (color, stroke),
    ]
    out += ['<path d="%s"/>' % d for d in paths]
    if border:
        out.append('<rect x="%g" y="%g" width="%g" height="%g" rx="%g" ry="%g" data-rol="kenar"/>'
                   % (stroke / 2, stroke / 2, w - stroke, h - stroke, corner, corner))
    out += ["</g>", "</svg>"]
    return "\n".join(out)


def main() -> int:
    ap = argparse.ArgumentParser(description="Yapboz kesim deseni -> SVG")
    ap.add_argument("--preset", choices=sorted(PRESETS), help="hazir varyant (parca sayisi)")
    ap.add_argument("--cols", type=int)
    ap.add_argument("--rows", type=int)
    ap.add_argument("--w", type=float)
    ap.add_argument("--h", type=float)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--stroke", type=float, default=0.0, help="0 = parca boyutundan otomatik")
    ap.add_argument("--color", default="#1B2A4A")
    ap.add_argument("--bg", default="", help="zemin rengi (bos = seffaf/beyaz)")
    ap.add_argument("--corner", type=float, default=0.0, help="dis kenar yuvarlatmasi (px)")
    ap.add_argument("--no-border", action="store_true")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    if a.preset:
        cols, rows, w, h = PRESETS[a.preset]
    else:
        if not all((a.cols, a.rows, a.w, a.h)):
            ap.error("--preset veya --cols/--rows/--w/--h gerekli")
        cols, rows, w, h = a.cols, a.rows, a.w, a.h
    if a.cols:
        cols = a.cols
    if a.rows:
        rows = a.rows
    if a.w:
        w = a.w
    if a.h:
        h = a.h

    stroke = a.stroke or max(1.5, min(w / cols, h / rows) * 0.012)
    corner = a.corner or min(w / cols, h / rows) * 0.25
    svg = build_svg(cols, rows, w, h, a.seed, stroke, a.color, corner, not a.no_border, a.bg)
    with open(a.out, "w", encoding="utf-8") as fh:
        fh.write(svg)
    print("%s  %dx%d parca (%d)  %gx%g px  parca %.1fx%.1f  cizgi %.2f"
          % (a.out, cols, rows, cols * rows, w, h, w / cols, h / rows, stroke))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
