"""Import all VillaLush Studio Etsy puzzle designs into AssetLibrary (_library/products).

Reads:
  - C:/Users/musta/Desktop/VillaLush Studio Etsy/Puzzle Tasarimlari/*
  - C:/Users/musta/Desktop/VillaLush Studio Etsy/New Products/Animal puzzle 16x12

Populates clean product slots (artwork, box, hero_view, product_sheet, macro_only,
surface_closeup, pieces, packaging, scale_pair, other), extracts dominant color palettes,
assigns @vl_<slug> handles, and sets crisp default_ref_id thumbnails.
"""
from __future__ import annotations

import io
import os
import re
import sys
from pathlib import Path
from typing import Optional

from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "src"))

from studio.library import AssetLibrary  # noqa: E402

VILLALUSH_ROOT = Path(r"C:\Users\musta\Desktop\VillaLush Studio Etsy")
PUZZLE_DIR = VILLALUSH_ROOT / "Puzzle Tasarimlari"
NEW_PRODUCTS_DIR = VILLALUSH_ROOT / "New Products"
LIBRARY_ROOT = Path(r"C:\Users\musta\Documents\Colab Video Studio\_library")

MAX_IMAGE_SIDE = 4096  # Full 4K master cap so ComfyUI/Gemini never hit payload limits


# Curated Turkish/English catalog metadata keyed by folder slug prefix
CATALOG_META: dict[str, dict] = {
    "Alphabet": {
        "handle": "@vl_alphabet",
        "name": "VillaLush · Alfabe & Hayvanlar Çocuk Puzzle (Alphabet)",
        "pieces": ["30pc", "110pc", "252pc", "520pc", "1014pc", "2000pc"],
        "theme": ["kids", "educational", "nursery", "toddler"],
        "desc": "Sevimli hayvan illüstrasyonlarıyla A'dan Z'ye İngilizce harfleri öğreten renkli eğitici VillaLush çocuk yapbozu. 30 büyük parçalı (14x11 in, yuvarlatılmış köşeli) çocuk versiyonundan aile boylarına kadar üretilir.",
        "anchor": "Vibrant illustrated A-to-Z animal alphabet educational jigsaw puzzle printed on matte chipboard with rounded safety corners and matte white VillaLush box.",
    },
    "Autumn-Harbor": {
        "handle": "@vl_autumn_harbor",
        "name": "VillaLush · Sonbahar Limanı Puzzle (Autumn Harbor)",
        "pieces": ["252pc", "520pc", "1014pc"],
        "theme": ["landscape", "autumn", "coastal", "adult"],
        "desc": "Altın sonbahar yaprakları, sıcak sahil kasabası evleri ve yelkenli teknelerle huzurlu liman manzarası VillaLush yapbozu (dikey 252 / 520 / 1014 parça).",
        "anchor": "Warm golden autumn coastal harbor illustration jigsaw puzzle with boats, cozy waterfront cottages, crisp ribbon-cut matte chipboard pieces.",
    },
    "Christmas-Market": {
        "handle": "@vl_christmas_market",
        "name": "VillaLush · Işıltılı Yılbaşı Pazarı Puzzle (Christmas Market)",
        "pieces": ["252pc", "520pc", "1014pc"],
        "theme": ["christmas", "winter", "holiday", "adult"],
        "desc": "Karlar altında sıcak ışıklı ahşap tezgâhlar, süslü çam ağacı ve kış akşamı atmosferiyle Avrupa Yılbaşı Pazarı VillaLush yapbozu.",
        "anchor": "Festive snowy European Christmas market twilight illustration jigsaw puzzle with glowing wooden stalls, giant decorated tree, matte chipboard.",
    },
    "Christmas-Snowman-Kids": {
        "handle": "@vl_christmas_snowman_kids",
        "name": "VillaLush · Neşeli Kardan Adam Çocuk Yılbaşı Puzzle",
        "pieces": ["30pc", "110pc", "252pc"],
        "theme": ["christmas", "winter", "kids", "holiday"],
        "desc": "Gülümseyen kardan adam, orman dostları ve yılbaşı hediyeleriyle küçük çocuklar için yuvarlatılmış köşeli 30 büyük parçalı kış yapbozu.",
        "anchor": "Cheerful winter snowman and woodland friends kids Christmas jigsaw puzzle with 30 oversized rounded-corner matte chipboard pieces.",
    },
    "Christmas-Village": {
        "handle": "@vl_christmas_village",
        "name": "VillaLush · Kişiselleştirilebilir Yılbaşı Köyü Puzzle",
        "pieces": ["252pc", "520pc", "1014pc"],
        "theme": ["christmas", "winter", "custom", "family"],
        "desc": "Aile ismiyle kişiselleştirilebilen ahşap tabelalı, karlı köprü ve kilise manzaralı ikonik VillaLush Yılbaşı Köyü aile yapbozu.",
        "anchor": "Cozy snowy Christmas village illustration puzzle featuring customizable family name wooden sign, glowing cottages, stone bridge, matte chipboard.",
    },
    "Construction": {
        "handle": "@vl_construction",
        "name": "VillaLush · İnşaat Araçları Çocuk Puzzle (Construction)",
        "pieces": ["30pc", "110pc", "252pc"],
        "theme": ["kids", "toddler", "vehicles"],
        "desc": "Sarı kepçe, vinç, kamyon ve buldozer illüstrasyonlarıyla araç meraklısı çocuklar için 30 büyük parçalı eğitici VillaLush yapboz.",
        "anchor": "Bright illustrated construction site vehicles kids puzzle with yellow excavator, crane, dump truck, 30 large rounded-corner chipboard pieces.",
    },
    "Custom-Photo-Jigsaw": {
        "handle": "@vl_custom_photo",
        "name": "VillaLush · Kişisel Fotoğraflı Özel Hediye Puzzle",
        "pieces": ["110pc", "252pc", "520pc", "1014pc"],
        "theme": ["custom", "gift", "family", "photo"],
        "desc": "Müşterinin kendi aile, düğün, tatil veya özel anı fotoğrafından üretilen yüksek çözünürlüklü mat dokulu VillaLush özel yapboz.",
        "anchor": "Custom personalized family photograph printed onto fine matte linen-textured jigsaw puzzle chipboard with clean interlocking pieces and white box.",
    },
    "Custom-Photo-Kids": {
        "handle": "@vl_custom_photo_kids",
        "name": "VillaLush · Kişisel Fotoğraflı Büyük Parça Çocuk Puzzle",
        "pieces": ["30pc"],
        "theme": ["custom", "kids", "toddler", "gift", "photo"],
        "desc": "Bebek ve küçük çocuklar için aile/çocuk fotoğrafından üretilen 30 büyük parçalı, yuvarlatılmış güvenli köşeli özel yapboz.",
        "anchor": "Custom personalized child or family photo 30-piece oversized toddler jigsaw puzzle with rounded safety corners on thick matte chipboard.",
    },
    "Dinosaur-Names": {
        "handle": "@vl_dinosaur_names",
        "name": "VillaLush · Dinozor İsimleri Eğitici Çocuk Puzzle",
        "pieces": ["30pc", "110pc", "252pc"],
        "theme": ["kids", "educational", "dinosaurs"],
        "desc": "T-Rex, Triceratops, Stegosaurus ve Brachiosaurus gibi dinozorları isimleriyle öğreten renkli tarih öncesi VillaLush çocuk yapbozu.",
        "anchor": "Educational illustrated dinosaur species puzzle with printed dinosaur names, lush prehistoric scenery, 30 large rounded-corner chipboard pieces.",
    },
    "Dinosaur-Valley": {
        "handle": "@vl_dinosaur_valley",
        "name": "VillaLush · Dinozor Vadisi Macera Çocuk Puzzle",
        "pieces": ["30pc", "110pc", "252pc"],
        "theme": ["kids", "dinosaurs", "adventure"],
        "desc": "Volkanlar, şelaleler ve sevimli dinozorlarla dolu canlı Dinozor Vadisi sahnesi; 30 büyük parçalı çocuk ve aile boyu seçenekleriyle.",
        "anchor": "Colorful prehistoric Dinosaur Valley kids puzzle with friendly dinosaurs, volcano, waterfall, 30 oversized rounded-corner matte chipboard pieces.",
    },
    "Farm-Animals": {
        "handle": "@vl_farm_animals",
        "name": "VillaLush · Sevimli Çiftlik Hayvanları Çocuk Puzzle",
        "pieces": ["30pc", "110pc", "252pc"],
        "theme": ["kids", "toddler", "nursery", "animals"],
        "desc": "Kırmızı ahır, traktör, inek, kuzu, at ve civcivlerle okul öncesi çocuklar için sıcak renkli Çiftlik Hayvanları VillaLush yapbozu.",
        "anchor": "Cheerful red barn and farm animals kids jigsaw puzzle with cow, sheep, horse, tractor, 30 oversized rounded-corner matte chipboard pieces.",
    },
    "Hunters-2000-Tin": {
        "handle": "@vl_hunters_tin_2000",
        "name": "VillaLush · Karda Avcılar 2000 Parça Teneke Kutulu Puzzle",
        "pieces": ["2000pc", "tin_box"],
        "theme": ["fine_art", "winter", "museum", "adult"],
        "desc": "Pieter Bruegel'in 1565 tarihli 'Hunters in the Snow' başyapıtı; koleksiyonluk özel baskılı metal teneke kutuda 2000 parçalık (40x28 in) dev müze serisi yapboz.",
        "anchor": "Pieter Bruegel Hunters in the Snow 2000-piece large 40x28 inch fine-art jigsaw puzzle paired with matching printed rectangular metal tin box.",
    },
    "Hunters-in-the-Snow": {
        "handle": "@vl_hunters_snow",
        "name": "VillaLush · Karda Avcılar Klasik Sanat Puzzle (Bruegel)",
        "pieces": ["520pc", "1014pc"],
        "theme": ["fine_art", "winter", "museum", "adult"],
        "desc": "Pieter Bruegel'in ikonik kış tablosu Karda Avcılar; mat müze kalitesinde karton baskı ile 520 ve 1014 parça koleksiyon yapbozu.",
        "anchor": "Pieter Bruegel Hunters in the Snow classic Renaissance winter landscape painting printed on glare-free matte fine-art jigsaw puzzle pieces.",
    },
    "Name-Dino": {
        "handle": "@vl_name_dino",
        "name": "VillaLush · Çocuğa Özel İsimli Dinozor Puzzle",
        "pieces": ["30pc"],
        "theme": ["custom", "kids", "dinosaurs", "gift"],
        "desc": "Çocuğun kendi adıyla kişiselleştirilen sevimli dinozor temalı 30 büyük parçalı doğum günü ve karne hediyesi yapboz.",
        "anchor": "Personalized child name dinosaur kids jigsaw puzzle with colorful friendly dinosaurs and 30 large rounded-corner matte chipboard pieces.",
    },
    "Netherlandish-Proverbs": {
        "handle": "@vl_netherlandish_proverbs",
        "name": "VillaLush · Felemenk Atasözleri Klasik Sanat Puzzle (Bruegel)",
        "pieces": ["520pc", "1014pc"],
        "theme": ["fine_art", "museum", "adult"],
        "desc": "Pieter Bruegel'in yüzlerce ince detay barındıran 'Netherlandish Proverbs' tablosu; puzzle tutkunları için 520 ve 1014 parça müze serisi.",
        "anchor": "Pieter Bruegel Netherlandish Proverbs richly detailed Renaissance village painting jigsaw puzzle on matte non-glare chipboard.",
    },
    "Personalized-Christmas": {
        "handle": "@vl_personalized_christmas",
        "name": "VillaLush · Aile İsimli Kişisel Yılbaşı Hatıra Puzzle",
        "pieces": ["252pc", "520pc", "1014pc"],
        "theme": ["custom", "christmas", "family", "gift"],
        "desc": "Aile soyadı ve yılıyla kişiselleştirilen sıcak kış/yılbaşı illüstrasyonlu özel aile hediyesi VillaLush yapbozu.",
        "anchor": "Personalized family name Christmas holiday keepsake illustration jigsaw puzzle printed on matte chipboard with clean white gift box.",
    },
    "Pet-Memorial": {
        "handle": "@vl_pet_memorial",
        "name": "VillaLush · Evcil Hayvan Portre & Anı Puzzle (Pet Custom)",
        "pieces": ["110pc", "252pc", "520pc", "1014pc"],
        "theme": ["custom", "pets", "gift", "photo"],
        "desc": "Sevimli köpek veya kedi fotoğrafı ve ismiyle hazırlanan duygusal evcil hayvan anı & hediye VillaLush yapbozu.",
        "anchor": "Custom pet portrait and name keepsake jigsaw puzzle featuring beloved dog or cat photography printed on matte chipboard.",
    },
    "Photo-Name-Balloon": {
        "handle": "@vl_photo_name_balloon",
        "name": "VillaLush · Fotoğraflı & İsimli Balon Bebek/Çocuk Puzzle",
        "pieces": ["30pc"],
        "theme": ["custom", "kids", "nursery", "toddler", "gift"],
        "desc": "Pastel uçan balonlar arasında çocuğun fotoğrafı ve isminin yer aldığı 30 büyük parçalı bebek/çocuk odası hediye yapbozu.",
        "anchor": "Pastel hot-air balloon personalized child photo and name 30-piece oversized nursery jigsaw puzzle with rounded corners.",
    },
    "Picture-Puzzle-Photo": {
        "handle": "@vl_picture_puzzle",
        "name": "VillaLush · Özel Anı Fotoğrafından Çerçevelik Puzzle",
        "pieces": ["110pc", "252pc", "520pc", "1014pc"],
        "theme": ["custom", "photo", "gift", "couple"],
        "desc": "Çift, nişan, yıldönümü ve aile karelerini mat sanatsal dokulu yapboza dönüştüren kişiselleştirilebilir VillaLush fotoğraf puzzle.",
        "anchor": "Custom personal memory photograph jigsaw puzzle printed on non-glare matte chipboard with precision ribbon-cut pieces.",
    },
    "Snowy-Mountain-Village": {
        "handle": "@vl_snowy_mountain",
        "name": "VillaLush · Karlı Dağ Köyü Kişisel Tabelalı Kış Puzzle",
        "pieces": ["252pc", "520pc", "1014pc"],
        "theme": ["winter", "christmas", "custom", "landscape"],
        "desc": "Ön plandaki ahşap tabelaya istenen mesajın yazılabildiği, gün batımı ışığında buz pateni pisti ve karlı dağ köyü manzaralı VillaLush yapbozu.",
        "anchor": "Snowy alpine mountain village sunset winter puzzle with customizable wooden foreground sign, frozen pond skaters, glowing church spire.",
    },
    "Solar-System": {
        "handle": "@vl_solar_system",
        "name": "VillaLush · Güneş Sistemi & Gezegenler Çocuk Puzzle",
        "pieces": ["30pc", "110pc", "252pc"],
        "theme": ["kids", "educational", "space"],
        "desc": "Güneş ve sekiz gezegeni isimleriyle ve yörüngeleriyle öğreten canlı uzay illüstrasyonlu eğitici VillaLush çocuk yapbozu.",
        "anchor": "Illustrated Solar System planets educational kids puzzle showing Sun, Earth, Saturn, Jupiter with labeled names on 30 large rounded chipboard pieces.",
    },
    "Space": {
        "handle": "@vl_space",
        "name": "VillaLush · Uzay Macerası & Astronot Çocuk Puzzle (Space)",
        "pieces": ["30pc", "110pc", "252pc", "520pc"],
        "theme": ["kids", "space", "adventure"],
        "desc": "Sevimli astronotlar, roketler, gezegenler ve yıldızlarla dolu renkli Uzay Macerası VillaLush çocuk yapbozu.",
        "anchor": "Playful outer space astronaut and rocket ship kids puzzle with colorful planets and stars on 30 oversized rounded-corner matte chipboard pieces.",
    },
    "Starry-Night": {
        "handle": "@vl_starry_night",
        "name": "VillaLush · Yıldızlı Gece Klasik Sanat Puzzle (Van Gogh)",
        "pieces": ["110pc", "252pc", "520pc"],
        "theme": ["fine_art", "museum", "adult"],
        "desc": "Vincent van Gogh'un ölümsüz eseri Yıldızlı Gece (The Starry Night); fırça darbesi dokusunu yansıtan mat baskılı 110, 252 ve 520 parça sanat yapbozu.",
        "anchor": "Vincent van Gogh The Starry Night swirling cobalt blue and golden stars fine-art painting jigsaw puzzle on matte non-glare chipboard.",
    },
    "Under-the-Sea": {
        "handle": "@vl_under_the_sea",
        "name": "VillaLush · Deniz Altı Dünyası Çocuk Puzzle (Under the Sea)",
        "pieces": ["30pc", "110pc", "252pc"],
        "theme": ["kids", "ocean", "animals"],
        "desc": "Yunus, deniz kaplumbağası, ahtapot, mercan resifleri ve rengârenk balıklarla dolu Deniz Altı Dünyası eğitici çocuk yapbozu.",
        "anchor": "Vibrant underwater coral reef ocean animals kids jigsaw puzzle with dolphin, sea turtle, octopus, 30 oversized rounded-corner chipboard pieces.",
    },
    "Unicorn": {
        "handle": "@vl_unicorn",
        "name": "VillaLush · Gökkuşağı & Unicorn Çocuk Puzzle (30 Parça)",
        "pieces": ["30pc"],
        "theme": ["kids", "toddler", "unicorn", "fantasy"],
        "desc": "Pastel gökkuşağı, bulutlar, şato ve sevimli unicorn illüstrasyonlarıyla küçük çocuklar için 30 büyük parçalı masalsı yapboz.",
        "anchor": "Dreamy pastel rainbow and magical unicorn kids jigsaw puzzle with fairytale castle and clouds, 30 oversized rounded-corner matte chipboard pieces.",
    },
    "Victorian-Aviary": {
        "handle": "@vl_victorian_aviary",
        "name": "VillaLush · Viktorya Dönemi Kuş Bahçesi Puzzle (Aviary)",
        "pieces": ["252pc", "520pc", "1014pc"],
        "theme": ["botanical", "birds", "fine_art", "adult"],
        "desc": "Zarif cam sera kubbesi altında egzotik kuşlar ve botanik çiçeklerle bezeli Viktorya Dönemi Kuş Bahçesi dikey sanat yapbozu.",
        "anchor": "Ornate Victorian glasshouse aviary botanical illustration jigsaw puzzle filled with colorful exotic birds and lush flowers on matte chipboard.",
    },
    "Winter-Skating-Pond": {
        "handle": "@vl_winter_skating",
        "name": "VillaLush · Donmuş Gölde Buz Pateni Nostaljik Kış Puzzle",
        "pieces": ["110pc", "252pc", "520pc", "1014pc"],
        "theme": ["winter", "christmas", "landscape", "adult"],
        "desc": "Karlı çam ağaçları ve sıcak ışıklı köy evleri önünde donmuş gölde buz pateni yapan ailelerin yer aldığı huzurlu kış manzarası yapbozu.",
        "anchor": "Nostalgic winter ice-skating pond village illustration jigsaw puzzle with snow-laden pines, warm glowing windows, matte chipboard.",
    },
    "Winter-Train-Station": {
        "handle": "@vl_winter_train",
        "name": "VillaLush · Kış Tren İstasyonu Nostaljik Buharlı Tren Puzzle",
        "pieces": ["110pc", "252pc", "520pc", "1014pc"],
        "theme": ["winter", "christmas", "train", "adult"],
        "desc": "Karlar altındaki viktoryen taş istasyona yanaşan klasik buharlı lokomotif, sıcak fener ışıkları ve kış akşamı atmosferiyle en sevilen VillaLush yapbozlarından biri.",
        "anchor": "Atmospheric snowy winter train station illustration jigsaw puzzle with vintage steam locomotive, warm glowing Victorian platform lanterns, matte chipboard.",
    },
    "World-Map": {
        "handle": "@vl_world_map",
        "name": "VillaLush · Dünya Haritası & Kıtalar Eğitici Çocuk Puzzle",
        "pieces": ["30pc", "110pc", "252pc", "520pc", "1014pc", "2000pc"],
        "theme": ["kids", "educational", "world_map", "animals"],
        "desc": "Yedi kıtayı ve her kıtaya özgü sevimli hayvanları (panda, aslan, kanguru, penguen, balina) öğreten çok satan VillaLush Dünya Haritası çocuk yapbozu.",
        "anchor": "Colorful illustrated World Map continents and wildlife educational kids puzzle (North America, Europe, Asia, Africa, Australia, Antarctica) on rounded matte chipboard.",
    },
}

NEW_PEG_META = {
    "handle": "@vl_wooden_peg_animals",
    "name": "VillaLush · Ahşap Tutmalı Bebek Hayvanlar Puzzle (16×12 Yeni Ürün)",
    "pieces": ["12pc_peg", "wooden"],
    "theme": ["nursery", "toddler", "wooden", "animals", "new_product"],
    "desc": "12 sevimli hayvan figürü (Lion, Puppy, Fox, Bear, Piggy, Cow, Sheep, Bunny, Penguin, Koala, Elephant, Giraffe) ve doğal ahşap tutma pimlerinden oluşan 16x12 inç Montessori bebek/küçük çocuk ahşap yapbozu.",
    "anchor": "16x12 inch Montessori wooden peg animal puzzle board on botanical cream background featuring 12 Cute labeled animal cutouts (Lion, Puppy, Fox, Bear, Piggy, Cow, Sheep, Bunny, Penguin, Koala, Elephant, Giraffe) each with a natural round wooden knob.",
}


def extract_palette(img_path: Path, n_colors: int = 5) -> list[str]:
    """Sample dominant hex colors from an image using adaptive palette quantization."""
    try:
        with Image.open(img_path) as im:
            rgb = im.convert("RGB")
            rgb.thumbnail((240, 240), Image.Resampling.BILINEAR)
            quant = rgb.quantize(colors=n_colors + 2, method=Image.Quantize.MEDIANCUT)
            pal = quant.getpalette() or []
            counts = sorted(quant.getcolors() or [], reverse=True)
            hexes: list[str] = []
            for _, idx in counts:
                base = idx * 3
                if base + 2 < len(pal):
                    r, g, b = pal[base], pal[base + 1], pal[base + 2]
                    # Skip pure white border pixels when possible
                    if r > 248 and g > 248 and b > 248 and len(hexes) < n_colors:
                        continue
                    hx = f"#{r:02X}{g:02X}{b:02X}"
                    if hx not in hexes:
                        hexes.append(hx)
                if len(hexes) >= n_colors:
                    break
            return hexes or ["#D8CFC2", "#4A6B82", "#C97A40"]
    except Exception:
        return ["#D8CFC2", "#4A6B82", "#C97A40"]


def prepare_image_bytes(path: Path) -> tuple[str, bytes]:
    """Read image bytes; if dimensions exceed MAX_IMAGE_SIDE or file > 16MB, downsample cleanly to 4K."""
    raw_size = path.stat().st_size
    with Image.open(path) as im:
        w, h = im.size
        if max(w, h) <= MAX_IMAGE_SIDE and raw_size <= 16 * 1024 * 1024:
            return path.name, path.read_bytes()
        scale = MAX_IMAGE_SIDE / float(max(w, h))
        nw, nh = max(1, int(round(w * scale))), max(1, int(round(h * scale)))
        resized = im.convert("RGB").resize((nw, nh), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        out_name = path.stem + "_4k.jpg"
        resized.save(buf, format="JPEG", quality=95, subsampling=0, optimize=True)
        return out_name, buf.getvalue()


def classify_baski_files(bk_dir: Path) -> list[tuple[str, Path, str]]:
    """Return ordered list of (slot, file_path, caption) for clean baski-kaynak files."""
    if not bk_dir.is_dir():
        return []
    files = sorted([f for f in bk_dir.iterdir() if f.is_file()])
    out: list[tuple[str, Path, str]] = []

    # 1. Identify raw artwork print files (skip *_QC.*, skip numbered render sheets 01_..15_)
    artwork_candidates: list[Path] = []
    for f in files:
        low = f.name.lower()
        if low.endswith((".json", ".svg", ".ds_store")) or "_qc." in low:
            continue
        if not low.endswith((".jpg", ".jpeg", ".png", ".webp")):
            continue
        if re.match(r"^\d{2}_", low):
            continue
        artwork_candidates.append(f)

    # Sort artwork candidates so highest-res / master / 520-1014 print comes first
    def _art_rank(p: Path) -> tuple[int, int]:
        low = p.name.lower()
        # Prefer 520/1014/30_2000/master over tiny 110 or huge 12075 if multiple exist
        score = 50
        if "30_2000" in low or "master" in low:
            score = 100
        elif "520" in low:
            score = 95
        elif "4500x3600" in low or "252" in low:
            score = 90
        elif "1014" in low:
            score = 85
        elif "2000h" in low:
            score = 80
        elif low in ("print.jpg", "print.png"):
            score = 75
        return (-score, -p.stat().st_size)

    artwork_candidates.sort(key=_art_rank)
    if artwork_candidates:
        best_art = artwork_candidates[0]
        out.append(("artwork", best_art, f"Baskı Kaynak Tasarım ({best_art.name})"))

    # 2. Classify structured studio render sheets (04_box_exact, 07_clean_hero, etc.)
    for f in files:
        low = f.name.lower()
        if not low.endswith((".jpg", ".jpeg", ".png", ".webp")) or "_qc." in low:
            continue
        if "box_exact" in low:
            out.append(("box", f, "Orijinal VillaLush Kutu & Parça Referansı"))
        elif "clean_hero" in low:
            out.append(("hero_view", f, "Temiz Masaüstü Ana Vitrin Açısı (Yazısız)"))
        elif "rich_hero" in low:
            out.append(("hero_view", f, "Zengin Sahne Ana Vitrin Açısı"))
        elif "flatlay" in low:
            out.append(("product_sheet", f, "90° Kuş Bakışı Flat-Lay Görünüm"))
        elif "rich_macro" in low:
            out.append(("macro_only", f, "100mm Makro Parça & Kesim Dokusu"))
        elif "rich_hands" in low:
            out.append(("surface_closeup", f, "Ellerle Parça Birleştirme Yakın Plan"))
        elif "rich_inprogress" in low:
            out.append(("pieces", f, "Yapım Aşamasında Dağınık & Kilitli Parçalar"))
        elif "rich_gift" in low:
            out.append(("packaging", f, "Hediye Kutusu & Sunum Sahnesi"))
        elif "rich_scale" in low:
            out.append(("scale_pair", f, "Gerçek Parça & Bütün Boyut Karşılaştırması"))

    return out


def add_ref_file(lib: AssetLibrary, asset_id: str, slot: str, path: Path, caption: str) -> str:
    fname, data = prepare_image_bytes(path)
    res = lib.add_reference(
        asset_id=asset_id,
        filename=fname,
        stream=io.BytesIO(data),
        length=len(data),
        slot=slot,
        caption=caption,
    )
    # Return newly added ref id (last reference)
    refs = res.get("references") or []
    return refs[-1]["id"] if refs else ""


def main() -> None:
    # Clean any partial empty asset dir without asset.json from interrupted run
    prod_dir = LIBRARY_ROOT / "products"
    if prod_dir.is_dir():
        import shutil
        for d in prod_dir.iterdir():
            if d.is_dir() and not (d / "asset.json").is_file():
                shutil.rmtree(d)

    lib = AssetLibrary(LIBRARY_ROOT)
    existing_by_handle: dict[str, str] = {}
    for item in lib.list_assets()["assets"]:
        vc = item.get("visual_characteristics") or {}
        extra = vc.get("extra") or {}
        if extra.get("handle"):
            existing_by_handle[extra["handle"]] = item["id"]

    imported = 0
    skipped = 0

    # 1. Import all 29 active Etsy folders under Puzzle Tasarimlari
    for folder in sorted(PUZZLE_DIR.iterdir()):
        if not folder.is_dir() or "__" not in folder.name:
            continue
        slug, listing_id = folder.name.split("__", 1)
        meta = CATALOG_META.get(slug)
        if not meta:
            print(f"[WARN] Metadata tanimli degil, atlandi: {folder.name}")
            continue

        handle = meta["handle"]
        if handle in existing_by_handle:
            print(f"[SKIP] Zaten mevcut: {handle} -> {existing_by_handle[handle]}")
            skipped += 1
            continue

        bk_dir = folder / "baski-kaynak"
        eg_dir = folder / "etsy-galeri"
        bk_items = classify_baski_files(bk_dir)
        eg_files = sorted([
            f for f in (eg_dir.iterdir() if eg_dir.is_dir() else [])
            if f.is_file() and f.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")
        ])

        # Sample dominant colors from primary artwork or first clean image
        sample_src: Optional[Path] = bk_items[0][1] if bk_items else (eg_files[0] if eg_files else None)
        palette = extract_palette(sample_src) if sample_src else ["#D8CFC2", "#4A6B82", "#C97A40"]

        is_tin = "tin_box" in meta["pieces"]
        materials = (
            "2mm matte linen-textured chipboard, printed collectible metal tin box, non-glare archival ink"
            if is_tin
            else "2mm matte recycled chipboard, non-glare archival print surface, matte white rigid cardboard box"
        )
        tags = ["villalush", "etsy", "puzzle"] + list(meta["pieces"]) + list(meta["theme"])

        created = lib.create_asset(
            category="products",
            scope="global",
            name=meta["name"],
            description=meta["desc"],
            tags=tags,
            visual_characteristics={
                "identity_anchor": meta["anchor"],
                "palette": palette,
                "materials": materials,
                "extra": {
                    "handle": handle,
                    "brand": "VillaLush Studio",
                    "etsy_listing_id": listing_id,
                    "dimensions": "40x28 in (2000pc Tin)" if is_tin else "14x11 in (30pc) .. 19x28.5 in (1014pc)",
                    "source_folder": folder.name,
                },
            },
            deterministic_protection={
                "enabled": True,
                "print_slot": "artwork",
                "protect_objects": ["PuzzleBoard", "PuzzleBox"],
            },
        )
        aid = created["id"]

        preferred_default_rid: Optional[str] = None
        has_hero = any(s == "hero_view" for s, _, _ in bk_items)

        for slot, fpath, cap in bk_items:
            rid = add_ref_file(lib, aid, slot, fpath, cap)
            if slot == "artwork" and not preferred_default_rid:
                preferred_default_rid = rid
            elif slot == "hero_view" and not preferred_default_rid:
                preferred_default_rid = rid

        # Import top 3 Etsy gallery shots so current live listing visuals are always on hand
        for idx, eg_file in enumerate(eg_files[:3], 1):
            slot = "hero_view" if (idx == 1 and not has_hero) else "other"
            rid = add_ref_file(lib, aid, slot, eg_file, f"Mevcut Etsy Galeri Görseli #{idx} ({eg_file.name})")
            if not preferred_default_rid:
                preferred_default_rid = rid

        if preferred_default_rid:
            lib.update_asset(aid, {"default_ref_id": preferred_default_rid})

        final_asset = lib.get_asset(aid)
        print(f"[OK] {aid} | {handle:26s} | refs={len(final_asset['references']):2d} | {meta['name']}")
        imported += 1

    # 2. Import New Products / Animal puzzle 16x12
    peg_dir = NEW_PRODUCTS_DIR / "Animal puzzle 16x12"
    if peg_dir.is_dir() and NEW_PEG_META["handle"] not in existing_by_handle:
        main_img = peg_dir / "843_762_us_ss4.jpeg"
        gemini_imgs = sorted([
            f for f in peg_dir.iterdir()
            if f.is_file() and f.name.startswith("Gemini_Generated_Image_") and f.suffix.lower() in (".jpg", ".jpeg", ".png")
        ])
        palette = extract_palette(main_img if main_img.is_file() else gemini_imgs[0])
        created = lib.create_asset(
            category="products",
            scope="global",
            name=NEW_PEG_META["name"],
            description=NEW_PEG_META["desc"],
            tags=["villalush", "puzzle", "new_product", "wooden", "peg_puzzle", "nursery", "toddler", "16x12"],
            visual_characteristics={
                "identity_anchor": NEW_PEG_META["anchor"],
                "palette": palette,
                "materials": "natural smooth birch plywood, solid wooden grasping pegs, non-toxic matte botanical print",
                "extra": {
                    "handle": NEW_PEG_META["handle"],
                    "brand": "VillaLush Studio",
                    "dimensions": "16x12 in (40.6 x 30.5 cm)",
                    "source_folder": "New Products/Animal puzzle 16x12",
                },
            },
            deterministic_protection={
                "enabled": True,
                "print_slot": "hero_view",
                "protect_objects": ["PuzzleBoard"],
            },
        )
        aid = created["id"]
        default_rid = ""
        if main_img.is_file():
            default_rid = add_ref_file(lib, aid, "hero_view", main_img, "Ana Ürün Görünümü — 16x12 Ahşap Tutmalı Hayvanlar Puzzle")
            # Also store as artwork reference for flat top-down fidelity
            add_ref_file(lib, aid, "artwork", main_img, "Üstten Düz Tasarım Referansı (12 Hayvan & İsimler)")
        for idx, gimg in enumerate(gemini_imgs[:4], 1):
            add_ref_file(lib, aid, "other", gimg, f"Konsept Yaşam Alanı Referansı #{idx}")
        if default_rid:
            lib.update_asset(aid, {"default_ref_id": default_rid})
        final_asset = lib.get_asset(aid)
        print(f"[OK] {aid} | {NEW_PEG_META['handle']:26s} | refs={len(final_asset['references']):2d} | {NEW_PEG_META['name']}")
        imported += 1

    lib.sync_index()
    summary = lib.list_assets()
    print(f"\nDONE! Imported={imported}, Skipped={skipped}, Total Library Assets={summary['total']}, Counts={summary['counts']}")


if __name__ == "__main__":
    main()
