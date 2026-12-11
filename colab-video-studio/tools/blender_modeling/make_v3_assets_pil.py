# -*- coding: utf-8 -*-
"""Generate Printify-accurate rectangular-box sticker labels, clean phone screen,
and VillaLush Studio editorial transparent overlays (2912x2912) for custom_puzzle_v3_vitrin."""
import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

_BASE_WORK = Path(os.environ.get("PUZZLE_WORK_DIR", str(Path.cwd() / "_puzzle_work")))
PROJ = Path(os.environ.get("PUZZLE_PROJ_DIR", str(_BASE_WORK / "custom_puzzle_v3_vitrin")))
OUT_REF = PROJ / "04_assets" / "references"
TMP_DIR = Path(os.environ.get("PUZZLE_TMP_DIR", str(_BASE_WORK / "v3_tmp")))
OUT_REF.mkdir(parents=True, exist_ok=True)
TMP_DIR.mkdir(parents=True, exist_ok=True)

ART_DOG = Path(os.environ.get("PUZZLE_ART_PRIMARY", str(_BASE_WORK / "art" / "dog.png")))
ART_COUPLE = Path(os.environ.get("PUZZLE_ART_COUPLE", str(_BASE_WORK / "art" / "couple.png")))
ART_CAT = Path(os.environ.get("PUZZLE_ART_CAT", str(_BASE_WORK / "art" / "cat.png")))


def _pick_font(candidates: list[str], size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for p in candidates:
        if Path(p).is_file():
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


SERIF_B_CANDS = [
    "/System/Library/Fonts/Supplemental/Georgia Bold.ttf",
    "/Library/Fonts/Georgia Bold.ttf",
    r"C:\Windows\Fonts\GeorgiaPro-Bold.ttf",
    r"C:\Windows\Fonts\georgiab.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
]
SERIF_R_CANDS = [
    "/System/Library/Fonts/Supplemental/Georgia.ttf",
    "/Library/Fonts/Georgia.ttf",
    r"C:\Windows\Fonts\GeorgiaPro-Regular.ttf",
    r"C:\Windows\Fonts\georgia.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
]
SERIF_I_CANDS = [
    "/System/Library/Fonts/Supplemental/Georgia Italic.ttf",
    "/Library/Fonts/Georgia Italic.ttf",
    r"C:\Windows\Fonts\GeorgiaPro-Italic.ttf",
    r"C:\Windows\Fonts\georgiai.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf",
]
SANS_B_CANDS = [
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/System/Library/Fonts/HelveticaNeue.ttc",
    r"C:\Windows\Fonts\segoeuib.ttf",
    r"C:\Windows\Fonts\arialbd.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
]
SANS_SB_CANDS = [
    "/System/Library/Fonts/HelveticaNeue.ttc",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    r"C:\Windows\Fonts\seguisb.ttf",
    r"C:\Windows\Fonts\segoeuib.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
]
SANS_R_CANDS = [
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/System/Library/Fonts/HelveticaNeue.ttc",
    r"C:\Windows\Fonts\segoeui.ttf",
    r"C:\Windows\Fonts\arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]

# VillaLush Studio brand palette (from MARKA.md / TEMA.md)
CREAM = (250, 246, 239)       # #FAF6EF
NAVY = (27, 42, 74)           # #1B2A4A
NAVY_SOFT = (66, 80, 108)
AMBER = (217, 154, 51)        # #D99A33
AMBER_DEEP = (178, 118, 24)
CHARCOAL = (24, 24, 26)
GOLD_LINE = (217, 154, 51, 165)


def sans(size: int, weight: int = 700):
    if weight >= 750:
        return _pick_font(SANS_B_CANDS, size)
    if weight >= 600:
        return _pick_font(SANS_SB_CANDS, size)
    return _pick_font(SANS_R_CANDS, size)


def serif_b(size: int):
    return _pick_font(SERIF_B_CANDS, size)


def serif_r(size: int):
    return _pick_font(SERIF_R_CANDS, size)


def serif_i(size: int):
    return _pick_font(SERIF_I_CANDS, size)


def fit_crop(im: Image.Image, target_w: int, target_h: int) -> Image.Image:
    aw, ah = im.size
    tr = target_w / target_h
    if aw / ah > tr:
        nw = int(ah * tr)
        im = im.crop(((aw - nw) // 2, 0, (aw - nw) // 2 + nw, ah))
    else:
        nh = int(aw / tr)
        im = im.crop((0, (ah - nh) // 2, aw, (ah - nh) // 2 + nh))
    return im.resize((target_w, target_h), Image.LANCZOS)


def make_rect_box_label(art_path: Path, piece_text: str, out_path: Path):
    """Exact Printify m8.jpg sticker ratio (1.33:1, 1330x1000):
    Rounded dark charcoal sticker, full crisp photo window occupying upper 80%,
    bold single legible white line centered in dark footer (no garbleable micro-text!)."""
    W, H = 1330, 1000
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Rounded matte black sticker background (matches m8.jpg rounded black sticker)
    d.rounded_rectangle([0, 0, W - 1, H - 1], radius=32, fill=(20, 20, 22, 255))

    # Photo window: clean framing matching m8.jpg proportions (left/top narrow black lip, right slightly wider black bar, bottom dark label strip)
    px0, py0 = 30, 28
    px1, py1 = W - 82, H - 155
    pw, ph = px1 - px0, py1 - py0
    art = fit_crop(Image.open(art_path).convert("RGB"), pw, ph)
    im.paste(art, (px0, py0))

    # Subtle hairline border around artwork window
    d = ImageDraw.Draw(im)
    d.rectangle([px0, py0, px1, py1], outline=(255, 255, 255, 36), width=2)

    # Single bold super-legible text centered in bottom bar (FLUX preserves crisp large text cleanly)
    f_main = sans(70, 800)
    cy = py1 + (H - py1) // 2 - 2
    d.text((W // 2 - 18, cy), piece_text, font=f_main, fill=(250, 248, 245, 255), anchor="mm")

    im.save(out_path)
    print("LABEL SAVED:", out_path.name)


def make_clean_phone_screen(art_path: Path, out_path: Path):
    """Pure clean edge-to-edge phone gallery photo (ZERO tiny garbleable UI text/buttons)."""
    W, H = 1080, 2160
    bg = Image.new("RGB", (W, H), (18, 18, 20))
    # Subtle soft dark gallery background with crisp centered 4:3 photo + subtle minimal top bar
    art = Image.open(art_path).convert("RGB")
    pw = W - 32
    ph = int(pw / 1.25)
    art_r = fit_crop(art, pw, ph)
    y0 = (H - ph) // 2 - 40
    # Rounded photo card
    mask = Image.new("L", (pw, ph), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, pw - 1, ph - 1], radius=28, fill=255)
    bg.paste(art_r, (16, y0), mask)
    # Minimal camera-roll indicator pill at bottom (pure shapes, zero text!)
    d = ImageDraw.Draw(bg)
    d.rounded_rectangle([W // 2 - 180, H - 64, W // 2 + 180, H - 48], radius=8, fill=(210, 210, 215))
    # Tiny subtle dynamic-island pill at top
    d.rounded_rectangle([W // 2 - 135, 42, W // 2 + 135, 108], radius=33, fill=(8, 8, 10))
    bg.save(out_path)
    print("PHONE SCREEN SAVED:", out_path.name)


# ---------------------------------------------------------------------------
# VillaLush Studio Luxury Editorial Transparent Overlays (2912x2912 RGBA)
# ---------------------------------------------------------------------------
S = 2912


def draw_shadow_rounded_rect(canvas: Image.Image, box, radius: int, fill, outline=None, outline_w: int = 3,
                             shadow_alpha: int = 42, shadow_blur: int = 24, shadow_dy: int = 10):
    x0, y0, x1, y1 = box
    sh = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.rounded_rectangle([x0, y0 + shadow_dy, x1, y1 + shadow_dy], radius=radius, fill=(20, 18, 16, shadow_alpha))
    sh = sh.filter(ImageFilter.GaussianBlur(shadow_blur))
    canvas.alpha_composite(sh)
    fg = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)
    fd.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=outline_w if outline else 0)
    canvas.alpha_composite(fg)


def draw_top_header(canvas: Image.Image, eyebrow: str, title: str, subtitle: str | None = None):
    """Soft top scrim + crisp VillaLush Studio centered editorial header + subtle top-right studio pill."""
    # Gentle warm cream top gradient fade (only top 13% so photo breathes naturally!)
    grad = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    max_h = 460 if subtitle else 390
    for y in range(max_h):
        t = y / max_h
        alpha = int(218 * ((1.0 - t) ** 1.45))
        gd.line([(0, y), (S, y)], fill=(*CREAM, alpha))
    canvas.alpha_composite(grad)

    d = ImageDraw.Draw(canvas)
    # Eyebrow in deep amber
    d.text((S // 2, 76), eyebrow.upper(), font=sans(36, 800), fill=(*AMBER_DEEP, 255), anchor="mm")
    # Main serif headline in VillaLush deep navy
    d.text((S // 2, 164), title, font=serif_b(96), fill=(*NAVY, 255), anchor="mm")
    if subtitle:
        d.text((S // 2, 248), subtitle, font=serif_i(46), fill=(*NAVY_SOFT, 245), anchor="mm")

    # Subtle VillaLush Studio badge top-right
    bt = "VillaLush Studio"
    bf = sans(34, 700)
    bw = int(d.textlength(bt, font=bf)) + 76
    bx1, by0 = S - 56, 48
    bx0, by1 = bx1 - bw, by0 + 70
    draw_shadow_rounded_rect(canvas, [bx0, by0, bx1, by1], radius=35,
                             fill=(*NAVY, 228), outline=(*AMBER, 160), outline_w=3,
                             shadow_alpha=36, shadow_blur=14, shadow_dy=6)
    d = ImageDraw.Draw(canvas)
    d.text(((bx0 + bx1) // 2, (by0 + by1) // 2 - 1), bt, font=bf, fill=(*CREAM, 255), anchor="mm")


def make_ov_02_how_it_works():
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw_top_header(canvas, "CUSTOM PHOTO JIGSAW PUZZLE", "Your Photo, Your Puzzle",
                    "Any sharp phone photo printed & precision-cut to order")

    # Bottom floating 3-step editorial pill bar (safe bottom 11%)
    bar = [88, S - 320, S - 88, S - 72]
    draw_shadow_rounded_rect(canvas, bar, radius=42, fill=(*CREAM, 242), outline=(*AMBER, 140), outline_w=3)
    d = ImageDraw.Draw(canvas)
    steps = [
        ("1", "Pick Your Size", "110 · 252 · 520 pieces"),
        ("2", "Upload Your Photo", "Landscape or portrait"),
        ("3", "Printed in the USA", "Arrives in gift-ready box"),
    ]
    inner_w = (bar[2] - bar[0]) / 3.0
    cy = (bar[1] + bar[3]) // 2
    for i, (num, head, sub) in enumerate(steps):
        sx = int(bar[0] + inner_w * i)
        if i > 0:
            d.line([(sx, bar[1] + 44), (sx, bar[3] - 44)], fill=(*NAVY, 45), width=3)
        # Number circle
        cx = sx + 96
        d.ellipse([cx - 38, cy - 38, cx + 38, cy + 38], fill=(*NAVY, 255))
        d.text((cx, cy - 1), num, font=sans(42, 800), fill=(*CREAM, 255), anchor="mm")
        tx = cx + 66
        d.text((tx, cy - 32), head, font=serif_b(46), fill=(*NAVY, 255), anchor="lm")
        d.text((tx, cy + 30), sub, font=sans(36, 600), fill=(*NAVY_SOFT, 240), anchor="lm")

    out = OUT_REF / "ov_02_how_it_works.png"
    canvas.save(out)
    print("OVERLAY SAVED:", out.name)


def make_ov_04_whats_inside():
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw_top_header(canvas, "HONEST PACKAGING · GIFT READY", "What Arrives in the Box",
                    "Sturdy 2-piece white box with your photo printed on the lid label")

    bar = [88, S - 320, S - 88, S - 72]
    draw_shadow_rounded_rect(canvas, bar, radius=42, fill=(*CREAM, 242), outline=(*AMBER, 140), outline_w=3)
    d = ImageDraw.Draw(canvas)
    cols = [
        ("Lid Reference Label", "Your photo right on the box"),
        ("2mm Sturdy Chipboard", "Thick interlocking pieces"),
        ("Low-Glare Satin Print", "Rich color, easy on the eyes"),
    ]
    inner_w = (bar[2] - bar[0]) / 3.0
    cy = (bar[1] + bar[3]) // 2
    for i, (head, sub) in enumerate(cols):
        sx = int(bar[0] + inner_w * i)
        if i > 0:
            d.line([(sx, bar[1] + 44), (sx, bar[3] - 44)], fill=(*NAVY, 45), width=3)
        cx = int(sx + inner_w / 2)
        # Small amber diamond/dot accent
        d.ellipse([cx - 10, bar[1] + 34, cx + 10, bar[1] + 54], fill=(*AMBER, 255))
        d.text((cx, cy - 12), head, font=serif_b(46), fill=(*NAVY, 255), anchor="mm")
        d.text((cx, cy + 48), sub, font=sans(36, 600), fill=(*NAVY_SOFT, 240), anchor="mm")

    out = OUT_REF / "ov_04_whats_inside.png"
    canvas.save(out)
    print("OVERLAY SAVED:", out.name)


def make_ov_05_quality_specs():
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw_top_header(canvas, "HEIRLOOM PRINT & CUT QUALITY", "Made to Build, Keep & Frame",
                    "Crisp photographic detail with satisfying snug-fit pieces")

    bar = [88, S - 308, S - 88, S - 72]
    draw_shadow_rounded_rect(canvas, bar, radius=42, fill=(*CREAM, 242), outline=(*AMBER, 140), outline_w=3)
    d = ImageDraw.Draw(canvas)
    specs = [
        ("2mm", "Sturdy Chipboard"),
        ("Satin", "Low-Glare Finish"),
        ("Precision", "Interlocking Cut"),
        ("USA", "Printed to Order"),
    ]
    inner_w = (bar[2] - bar[0]) / 4.0
    cy = (bar[1] + bar[3]) // 2
    for i, (big, sub) in enumerate(specs):
        sx = int(bar[0] + inner_w * i)
        if i > 0:
            d.line([(sx, bar[1] + 44), (sx, bar[3] - 44)], fill=(*NAVY, 45), width=3)
        cx = int(sx + inner_w / 2)
        d.text((cx, cy - 30), big, font=serif_b(62), fill=(*AMBER_DEEP, 255), anchor="mm")
        d.text((cx, cy + 42), sub, font=sans(34, 700), fill=(*NAVY, 255), anchor="mm")

    out = OUT_REF / "ov_05_quality_specs.png"
    canvas.save(out)
    print("OVERLAY SAVED:", out.name)


def make_ov_06_three_sizes():
    """Aligned directly with boxes in 06_uc_boyut_gercek_olcek:
    obj_1 (110pc): x=70..280  -> center 175/1000
    obj_2 (252pc): x=310..590 -> center 450/1000
    obj_3 (520pc): x=620..955 -> center 788/1000"""
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw_top_header(canvas, "TRUE PROPORTIONAL COMPARISON", "Three Sizes · Landscape or Portrait",
                    "Your photo keeps its natural shape — never stretched or distorted")

    cards = [
        (70, 770, "110 PIECES", "10 × 8 in · 25.4 × 20.3 cm", "Cozy Evening Gift", False),
        (815, 1595, "252 PIECES", "13.5 × 10.6 in · 34.3 × 26.9 cm", "Weekend Keepsake", True),
        (1640, S - 70, "520 PIECES", "20 × 16 in · 50.8 × 40.6 cm", "Frame-Worthy Statement", False),
    ]
    y0, y1 = S - 420, S - 78
    for x0, x1, title, dims, tag, popular in cards:
        fill = (*CREAM, 248)
        outline = (*AMBER, 245) if popular else (*NAVY, 70)
        ow = 6 if popular else 3
        draw_shadow_rounded_rect(canvas, [x0, y0, x1, y1], radius=38, fill=fill, outline=outline, outline_w=ow)
        d = ImageDraw.Draw(canvas)
        cx = (x0 + x1) // 2
        if popular:
            # Top amber pill badge
            pw, ph = 370, 58
            draw_shadow_rounded_rect(canvas, [cx - pw // 2, y0 - 30, cx + pw // 2, y0 + 28],
                                     radius=29, fill=(*AMBER, 255), shadow_alpha=30, shadow_blur=10, shadow_dy=4)
            d = ImageDraw.Draw(canvas)
            d.text((cx, y0 - 1), "MOST POPULAR", font=sans(30, 800), fill=(*NAVY, 255), anchor="mm")
        d.text((cx, y0 + 96), title, font=serif_b(60), fill=(*NAVY, 255), anchor="mm")
        d.text((cx, y0 + 186), dims, font=sans(36, 700), fill=(*AMBER_DEEP, 255), anchor="mm")
        d.text((cx, y0 + 266), tag, font=serif_i(40), fill=(*NAVY_SOFT, 240), anchor="mm")

    out = OUT_REF / "ov_06_three_sizes.png"
    canvas.save(out)
    print("OVERLAY SAVED:", out.name)


if __name__ == "__main__":
    make_rect_box_label(ART_DOG, "252 Piece Puzzle", TMP_DIR / "lbl_dog_252.png")
    make_rect_box_label(ART_COUPLE, "520 Piece Puzzle", TMP_DIR / "lbl_couple_520.png")
    make_rect_box_label(ART_CAT, "252 Piece Puzzle", TMP_DIR / "lbl_cat_252.png")
    make_clean_phone_screen(ART_DOG, TMP_DIR / "phone_dog_clean.png")
    make_ov_02_how_it_works()
    make_ov_04_whats_inside()
    make_ov_05_quality_specs()
    make_ov_06_three_sizes()
    print("ALL PIL ASSETS DONE.")
