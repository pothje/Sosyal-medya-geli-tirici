"""Parametrik Etsy infografik / rozet seffaf PNG katmani uretici (saf Pillow, sifir dis bagimlilik).

Uretilen seffaf PNG `04_assets/references/overlay_<id>.png` olarak kaydedilir ve dogrudan
`Photo.overlays` listesine baglanabilir; fotograf indikten sonra bindirilerek `05_outputs/gorseller/<id>.jpg` olur.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Literal, Optional

from . import edit as edit_mod
from . import photo as photo_mod
from .project import PROJECT_FILE, Project, ProjectError, load_project

OverlayStyle = Literal["etsy_badge", "size_bar", "corner_ribbon", "minimal_frame", "how_it_works", "museum_card"]
ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,48}$")

# Master Rehber Bolum 7.2 & marka paletleri (yuksek kontrastli Etsy tipografi)
OVERLAY_PALETTES: dict[str, dict[str, str]] = {
    "villalush": {"accent": "#B27618", "surface": "#1B2A4A", "text_color": "#FAF6EF"},
    "atelier_lumina": {"accent": "#D4A359", "surface": "#101E1A", "text_color": "#F7F3EB"},
    "studio_dark": {"accent": "#0A84FF", "surface": "#111114", "text_color": "#F5F5F7"},
}


def _hex_rgba(value: str, alpha: int = 255, fallback: tuple[int, int, int] = (10, 132, 255)) -> tuple[int, int, int, int]:
    v = (value or "").strip().lstrip("#")
    if len(v) == 6 and all(c in "0123456789abcdefABCDEF" for c in v):
        return (int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16), alpha)
    return (*fallback, alpha)


def _load_font(size: int, bold: bool = True):
    from PIL import ImageFont
    p = edit_mod.system_font(bold=bold) or edit_mod.system_font(bold=not bold)
    if p and p.is_file():
        try:
            return ImageFont.truetype(str(p), size=size)
        except OSError:
            pass
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def render_overlay_image(
    width: int,
    height: int,
    *,
    style: OverlayStyle = "etsy_badge",
    title: str = "",
    subtitle: str = "",
    ribbon: str = "",
    badges: Optional[list[str]] = None,
    accent: str = "#0A84FF",
    surface: str = "#111114",
    text_color: str = "#F5F5F7",
    position: Literal["bottom", "top"] = "bottom",
):
    """Yuksek cozunurluklu (2x supersampled) seffaf RGBA infografik PNG olusturur."""
    from PIL import Image, ImageDraw

    # 2x supersampling: kenar yumusatma ve yuvarlatilmis koseler baski kalitesinde cikar
    w2, h2 = max(128, int(width) * 2), max(128, int(height) * 2)
    img = Image.new("RGBA", (w2, h2), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img, "RGBA")

    short = min(w2, h2)
    pad = max(24, round(short * 0.045))
    accent_rgba = _hex_rgba(accent, 245, (10, 132, 255))
    surface_rgba = _hex_rgba(surface, 218, (17, 17, 20))
    surface_soft = _hex_rgba(surface, 185, (17, 17, 20))
    text_rgba = _hex_rgba(text_color, 255, (245, 245, 247))
    muted_rgba = (*text_rgba[:3], 210)
    border_rgba = (255, 255, 255, 42)

    clean_badges = [str(b).strip()[:42] for b in (badges or []) if str(b).strip()][:5]
    title_s = (title or "").strip()[:72]
    sub_s = (subtitle or "").strip()[:96]
    ribbon_s = (ribbon or "").strip()[:32]

    # 1) Opsiyonel ince editoryal cerceve (minimal_frame)
    if style == "minimal_frame":
        inset = max(16, round(short * 0.028))
        draw.rounded_rectangle(
            [inset, inset, w2 - inset, h2 - inset],
            radius=max(12, round(short * 0.018)),
            outline=(*accent_rgba[:3], 170),
            width=max(3, round(short * 0.003)),
        )

    # 2) Ust sag kose rozeti (ribbon — etsy_badge, corner_ribbon veya her stilde doluysa)
    if ribbon_s:
        f_rib = _load_font(max(22, round(short * 0.030)), bold=True)
        bb = draw.textbbox((0, 0), ribbon_s, font=f_rib)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        px, py = round(short * 0.032), round(short * 0.018)
        bw, bh = tw + px * 2, th + py * 2
        x1 = w2 - pad
        x0 = x1 - bw
        y0 = pad
        y1 = y0 + bh
        draw.rounded_rectangle([x0, y0, x1, y1], radius=bh // 2, fill=accent_rgba, outline=(255, 255, 255, 70), width=2)
        draw.text((x0 + px - bb[0], y0 + py - bb[1]), ribbon_s, font=f_rib, fill=(255, 255, 255, 255))

    if style == "corner_ribbon":
        return img.resize((int(width), int(height)), Image.Resampling.LANCZOS)

    # 3) Alt veya ust bilgi karti / serit
    # Master Rehber Bolum 7.2: en kucuk altnot 1500 px tuvalde >= 46 px (2912 px'te >= 89 px, oran >= 0.031)
    inner_px = round(short * 0.040)
    inner_py = round(short * 0.028)
    max_text_w = (w2 - pad * 2) - inner_px * 2 - round(short * 0.022)

    def _fit_font(text: str, start_sz: int, min_sz: int, bold: bool):
        sz = start_sz
        f = _load_font(sz, bold=bold)
        if not text:
            return f
        while sz > min_sz:
            bb = draw.textbbox((0, 0), text, font=f)
            if (bb[2] - bb[0]) <= max_text_w:
                break
            sz = max(min_sz, sz - 2)
            f = _load_font(sz, bold=bold)
        return f

    f_title = _fit_font(title_s, max(32, round(short * 0.044)), max(26, round(short * 0.028)), True)
    f_sub = _fit_font(sub_s, max(24, round(short * 0.031)), max(22, round(short * 0.024)), False)
    f_pill = _load_font(max(24, round(short * 0.029)), bold=True)

    # Icerik yuksekligini olc
    line_gap = round(short * 0.014)
    title_h = (draw.textbbox((0, 0), title_s, font=f_title)[3] - draw.textbbox((0, 0), title_s, font=f_title)[1]) if title_s else 0
    sub_h = (draw.textbbox((0, 0), sub_s, font=f_sub)[3] - draw.textbbox((0, 0), sub_s, font=f_sub)[1]) if sub_s else 0

    pill_h = 0
    pill_dims: list[tuple[str, int, int, int, int]] = []
    if clean_badges:
        ppx, ppy = round(short * 0.022), round(short * 0.011)
        for b in clean_badges:
            bb = draw.textbbox((0, 0), b, font=f_pill)
            pw, ph = (bb[2] - bb[0]) + ppx * 2, (bb[3] - bb[1]) + ppy * 2
            pill_dims.append((b, pw, ph, bb[0], bb[1]))
            pill_h = max(pill_h, ph)

    blocks_h = 0
    if title_h:
        blocks_h += title_h
    if sub_h:
        blocks_h += (line_gap if blocks_h else 0) + sub_h
    if pill_h:
        blocks_h += (round(line_gap * 1.4) if blocks_h else 0) + pill_h

    if blocks_h > 0:
        if style == "size_bar":
            bar_h = blocks_h + inner_py * 2
            y0 = pad if position == "top" else h2 - bar_h
            y1 = y0 + bar_h
            draw.rectangle([0, y0, w2, y1], fill=surface_rgba)
            stripe_h = max(5, round(short * 0.005))
            sy = y1 - stripe_h if position == "top" else y0
            draw.rectangle([0, sy, w2, sy + stripe_h], fill=accent_rgba)
            box_x0, box_x1 = pad, w2 - pad
        elif style == "museum_card":
            # Galeri kunye karti: ince cift altin cerceve + sicak krem/lacivert plaket
            card_h = blocks_h + inner_py * 2 + 12
            box_x0, box_x1 = pad, w2 - pad
            y0 = pad if position == "top" else h2 - pad - card_h
            y1 = y0 + card_h
            draw.rounded_rectangle([box_x0, y0, box_x1, y1], radius=14, fill=surface_rgba, outline=accent_rgba, width=4)
            draw.rounded_rectangle([box_x0 + 10, y0 + 10, box_x1 - 10, y1 - 10], radius=10, outline=(*accent_rgba[:3], 130), width=2)
        elif style == "how_it_works":
            # 3 adimli "Nasil Calisir" karti (alt/ust genis bant + adim rozetleri)
            card_h = blocks_h + inner_py * 2 + 10
            box_x0, box_x1 = pad, w2 - pad
            y0 = pad if position == "top" else h2 - pad - card_h
            y1 = y0 + card_h
            rad = max(20, round(short * 0.028))
            draw.rounded_rectangle([box_x0, y0, box_x1, y1], radius=rad, fill=surface_rgba, outline=(*accent_rgba[:3], 180), width=3)
        else:
            card_h = blocks_h + inner_py * 2
            box_x0, box_x1 = pad, w2 - pad
            y0 = pad if position == "top" else h2 - pad - card_h
            y1 = y0 + card_h
            rad = max(18, round(short * 0.026))
            draw.rounded_rectangle([box_x0, y0, box_x1, y1], radius=rad, fill=surface_soft, outline=border_rgba, width=2)
            # Sol dikey vurgu cubugu
            bar_w = max(8, round(short * 0.008))
            draw.rounded_rectangle(
                [box_x0 + inner_px // 2, y0 + inner_py, box_x0 + inner_px // 2 + bar_w, y1 - inner_py],
                radius=bar_w // 2, fill=accent_rgba,
            )

        cy = y0 + inner_py
        tx_start = box_x0 + inner_px + (round(short * 0.018) if style not in ("size_bar", "museum_card", "how_it_works") else 0)

        if title_s:
            bb = draw.textbbox((0, 0), title_s, font=f_title)
            draw.text((tx_start - bb[0], cy - bb[1]), title_s, font=f_title, fill=text_rgba)
            cy += title_h + line_gap

        if sub_s:
            bb = draw.textbbox((0, 0), sub_s, font=f_sub)
            draw.text((tx_start - bb[0], cy - bb[1]), sub_s, font=f_sub, fill=muted_rgba)
            cy += sub_h + round(line_gap * 1.4)

        if pill_dims:
            px_cur = tx_start
            gap_x = round(short * 0.014)
            ppx = round(short * 0.022)
            ppy = round(short * 0.011)
            for b, pw, ph, bx0, by0 in pill_dims:
                if px_cur + pw > box_x1 - inner_px:
                    break
                draw.rounded_rectangle(
                    [px_cur, cy, px_cur + pw, cy + ph],
                    radius=ph // 2,
                    fill=(0, 0, 0, 125),
                    outline=(*accent_rgba[:3], 235),
                    width=3,
                )
                draw.text((px_cur + ppx - bx0, cy + ppy - by0), b, font=f_pill, fill=text_rgba)
                px_cur += pw + gap_x

    return img.resize((int(width), int(height)), Image.Resampling.LANCZOS)


def create_project_overlay(
    project_dir: str | Path,
    overlay_id: str,
    *,
    style: OverlayStyle = "etsy_badge",
    title: str = "",
    subtitle: str = "",
    ribbon: str = "",
    badges: Optional[list[str]] = None,
    accent: str = "#0A84FF",
    surface: str = "#111114",
    text_color: str = "#F5F5F7",
    position: Literal["bottom", "top"] = "bottom",
    width: Optional[int] = None,
    height: Optional[int] = None,
    attach_photo_id: Optional[str] = None,
) -> dict:
    """Projeye seffaf PNG infografik bindirme katmani olusturur; istenirse bir Photo kaydina baglar."""
    if not ID_RE.match(overlay_id or ""):
        raise ProjectError(f"gecersiz katman kimligi: {overlay_id!r}")
    if not any([(title or "").strip(), (subtitle or "").strip(), (ribbon or "").strip(), badges]):
        raise ProjectError("en az bir metin alani (title, subtitle, ribbon veya badges) gerekli")

    pdir = Path(project_dir).resolve()
    project = load_project(pdir)
    w = int(width or project.width)
    h = int(height or project.height)

    img = render_overlay_image(
        w, h, style=style, title=title, subtitle=subtitle, ribbon=ribbon,
        badges=badges, accent=accent, surface=surface, text_color=text_color, position=position,
    )
    rel = f"04_assets/references/overlay_{overlay_id}.png"
    dst = pdir / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".tmp.png")
    img.save(tmp, format="PNG")
    tmp.replace(dst)

    attached = False
    deliverable: Optional[str] = None
    if attach_photo_id:
        raw = json.loads((pdir / PROJECT_FILE).read_text(encoding="utf-8"))
        photos = list(raw.get("photos") or [])
        found = next((p for p in photos if isinstance(p, dict) and p.get("id") == attach_photo_id), None)
        if found is None:
            raise ProjectError(f"baglanacak fotograf bulunamadi: {attach_photo_id}")
        ov = list(found.get("overlays") or [])
        if rel not in ov:
            ov.append(rel)
        found["overlays"] = ov[:4]
        raw["photos"] = photos
        proj_new = Project.model_validate(raw)
        ptmp = (pdir / PROJECT_FILE).with_suffix(".tmp")
        ptmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
        ptmp.replace(pdir / PROJECT_FILE)
        attached = True
        # Eger fotograf zaten uretildiyse teslimlik JPG'yi hemen guncelle!
        from .project import photo_final
        ph_obj = next(p for p in proj_new.photos if p.id == attach_photo_id)
        try:
            photo_mod.finish_photos(pdir, proj_new, say=lambda _: None, force=True)
            deliv = pdir / photo_final(ph_obj)
            if deliv.is_file():
                deliverable = photo_final(ph_obj)
        except Exception:  # noqa: BLE001 - fotograf henuz uretilmediyse sorun degil
            pass

    return {
        "id": overlay_id,
        "path": rel,
        "width": w,
        "height": h,
        "bytes": dst.stat().st_size,
        "attached_to": attach_photo_id if attached else None,
        "deliverable": deliverable,
    }
