"""Create the turnkey all-inclusive flagship trial project: villalush_ilk_deneme.

Combines:
  - Newly imported VillaLush Studio puzzle assets (@vl_world_map, @vl_wooden_peg_animals,
    @vl_space, @vl_unicorn, @vl_winter_train, @vl_starry_night, @vl_hunters_tin_2000,
    @vl_victorian_aviary, @vl_autumn_harbor)
  - Physical scale & packaging templates (@ref_puzzle_30pc, @ref_puzzle_520pc, @ref_puzzle_1014pc,
    @ref_cardboard_box, @ref_metal_tin_box)
  - Modern Scandinavian Hygge rooms (@loc_nursery, @loc_kids_room, @loc_toddler_room,
    @loc_walnut_room, @loc_study_nook, @loc_sunroom, @loc_backyard, @loc_entryway)
  - Consistent family cast (@elena, @daniel, @maya, @noah, @baby_leo, @arthur, @martha,
    @dog_barnaby, @cat_milo, @hands_pov) + prop kits (@prop_gift_kit, @prop_everyday_kit)
  - 14 FLUX 3 Klein 'base' (A100 full quality, 2.0 MP, 2x upscale) photo frames with Director optics
  - 6 LTX-2.5 24fps cinematic video shots with Camera LoRA + diegetic sound + AutoEdit
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path
from typing import Optional

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "src"))

from studio.library import AssetLibrary  # noqa: E402
from studio.lint import lint_project, project_errors, write_guide  # noqa: E402
from studio.project import LAYOUT, DELIVER_DIR, load_project  # noqa: E402

WORKSPACE_ROOT = Path(r"C:\Users\musta\Documents\Colab Video Studio")
LIBRARY_ROOT = WORKSPACE_ROOT / "_library"
PROJECT_NAME = "villalush_ilk_deneme"
PROJECT_DIR = WORKSPACE_ROOT / PROJECT_NAME


def find_asset_by_handle(lib: AssetLibrary, handle: str) -> dict:
    for item in lib.list_assets()["assets"]:
        vc = item.get("visual_characteristics") or {}
        extra = vc.get("extra") or {}
        if extra.get("handle") == handle:
            return lib.get_asset(item["id"])
    raise RuntimeError(f"Kutuphanede handle bulunamadi: {handle}")


def pick_ref_path(lib: AssetLibrary, asset: dict, preferred_slots: tuple[str, ...]) -> Path:
    cat = asset["category"]
    aid = asset["id"]
    asset_dir = LIBRARY_ROOT / cat / aid
    refs = asset.get("references") or []
    for slot in preferred_slots:
        for r in refs:
            if r.get("slot") == slot:
                p = asset_dir / r["file"]
                if p.is_file():
                    return p
    # Fallback to default_ref_id or first reference
    def_id = asset.get("default_ref_id")
    if def_id:
        for r in refs:
            if r.get("id") == def_id:
                p = asset_dir / r["file"]
                if p.is_file():
                    return p
    if refs:
        p = asset_dir / refs[0]["file"]
        if p.is_file():
            return p
    raise RuntimeError(f"Varlikta gorsel referans bulunamadi: {aid}")


def copy_ref(src: Path, dst_dir: Path, stem: str) -> str:
    ext = src.suffix.lower()
    dst = dst_dir / f"{stem}{ext}"
    shutil.copy2(src, dst)
    return f"04_assets/references/{dst.name}"


def main() -> None:
    lib = AssetLibrary(LIBRARY_ROOT)

    # Create project directory layout
    PROJECT_DIR.mkdir(parents=True, exist_ok=True)
    for rel in LAYOUT:
        (PROJECT_DIR / rel).mkdir(parents=True, exist_ok=True)
    (PROJECT_DIR / DELIVER_DIR).mkdir(parents=True, exist_ok=True)

    refs_dir = PROJECT_DIR / "04_assets" / "references"
    designs_dir = PROJECT_DIR / "04_assets" / "designs"
    # Clean previous references if re-running so directory stays spotless
    for old_f in refs_dir.iterdir():
        if old_f.is_file():
            old_f.unlink()

    used_asset_ids: set[str] = set()

    def grab(handle: str, slots: tuple[str, ...], stem: str, also_design: bool = False) -> tuple[str, str]:
        asset = find_asset_by_handle(lib, handle)
        used_asset_ids.add(asset["id"])
        src = pick_ref_path(lib, asset, slots)
        rel_ref = copy_ref(src, refs_dir, stem)
        if also_design:
            shutil.copy2(src, designs_dir / f"{stem}{src.suffix.lower()}")
        return rel_ref, asset["id"]

    # 0. Four showcase mosaic preview visuals (sorted first so project card 2x2 mosaic looks iconic!)
    vitrin_world, id_world = grab("@vl_world_map", ("hero_view", "artwork"), "00_vitrin_1_dunya_haritasi")
    vitrin_peg, id_peg = grab("@vl_wooden_peg_animals", ("hero_view", "artwork"), "00_vitrin_2_ahsap_tutmali_hayvanlar")
    vitrin_train, id_train = grab("@vl_winter_train", ("artwork", "hero_view"), "00_vitrin_3_kis_tren_istasyonu")
    vitrin_hunters, id_hunters2k = grab("@vl_hunters_tin_2000", ("artwork", "hero_view"), "00_vitrin_4_karda_avcilar_2000")

    # 1. VillaLush Product Artworks & Exact Boxes
    r_world_art, _ = grab("@vl_world_map", ("artwork",), "urun_world_map_baski", also_design=True)
    r_world_box, _ = grab("@vl_world_map", ("box",), "urun_world_map_kutu")
    r_peg_art, _ = grab("@vl_wooden_peg_animals", ("artwork", "hero_view"), "urun_ahsap_hayvanlar_16x12", also_design=True)
    r_space_art, id_space = grab("@vl_space", ("artwork",), "urun_uzay_baski", also_design=True)
    r_unicorn_box, id_unicorn = grab("@vl_unicorn", ("box", "hero_view"), "urun_unicorn_kutu")
    r_train_art, _ = grab("@vl_winter_train", ("artwork",), "urun_kis_treni_baski", also_design=True)
    r_starry_art, id_starry = grab("@vl_starry_night", ("artwork",), "urun_yildizli_gece_baski", also_design=True)
    r_hunters_art, _ = grab("@vl_hunters_tin_2000", ("artwork",), "urun_karda_avcilar_2000_baski", also_design=True)
    r_aviary_art, id_aviary = grab("@vl_victorian_aviary", ("artwork",), "urun_viktorya_kus_bahcesi_baski", also_design=True)
    r_harbor_art, id_harbor = grab("@vl_autumn_harbor", ("artwork",), "urun_sonbahar_limani_baski", also_design=True)

    # 2. Physical Scale & Box Templates
    r_scale_30, _ = grab("@ref_puzzle_30pc", ("hero_view", "product_sheet"), "olcek_30_parca_cocuk")
    r_macro_30, _ = grab("@ref_puzzle_30pc", ("macro_only",), "olcek_30_parca_makro")
    r_scale_520, _ = grab("@ref_puzzle_520pc", ("hero_view", "product_sheet"), "olcek_520_parca_standart")
    r_macro_520, _ = grab("@ref_puzzle_520pc", ("macro_only",), "olcek_520_parca_makro")
    r_scale_1014, _ = grab("@ref_puzzle_1014pc", ("hero_view", "product_sheet"), "olcek_1014_parca_buyuk")
    r_white_box, _ = grab("@ref_cardboard_box", ("box", "product_sheet"), "kutu_mat_beyaz_standart")
    r_tin_box, _ = grab("@ref_metal_tin_box", ("box", "product_sheet"), "kutu_metal_teneke_2000")

    # 3. Modern Scandinavian Hygge Rooms
    r_nursery_table, id_nursery = grab("@loc_nursery", ("table_surface", "wide_establishing"), "oda_bebek_nursery_masa")
    r_kids_wide, id_kids = grab("@loc_kids_room", ("wide_establishing",), "oda_montessori_cocuk_genis")
    r_kids_table, _ = grab("@loc_kids_room", ("table_surface",), "oda_montessori_cocuk_masa")
    r_toddler_wide, id_toddler = grab("@loc_toddler_room", ("wide_establishing",), "oda_kucuk_cocuk_odasi")
    r_salon_wide, id_salon = grab("@loc_walnut_room", ("wide_establishing",), "oda_iskandinav_salon_genis")
    r_salon_table, _ = grab("@loc_walnut_room", ("table_surface",), "oda_iskandinav_salon_masa")
    r_salon_top, _ = grab("@loc_walnut_room", ("topdown_surface",), "oda_iskandinav_salon_kusbakisi")
    r_study_wall, id_study = grab("@loc_study_nook", ("reverse_wall", "wide_establishing"), "oda_somine_kutuphane_duvar")
    r_sunroom_table, id_sunroom = grab("@loc_sunroom", ("table_surface", "wide_establishing"), "oda_gunesli_kis_bahcesi")
    r_backyard_table, id_backyard = grab("@loc_backyard", ("table_surface", "wide_establishing"), "oda_arka_bahce_veranda")
    r_entry_table, id_entry = grab("@loc_entryway", ("table_surface", "wide_establishing"), "oda_iskandinav_giris_holu")

    # 4. Family Characters & Pets & Props
    r_elena, id_elena = grab("@elena", ("full_body", "character_sheet"), "karakter_anne_elena")
    r_daniel, id_daniel = grab("@daniel", ("full_body", "character_sheet"), "karakter_baba_daniel")
    r_maya, id_maya = grab("@maya", ("full_body", "character_sheet"), "karakter_kiz_maya_5y")
    r_noah, id_noah = grab("@noah", ("full_body", "character_sheet"), "karakter_erkek_noah_8y")
    r_leo, id_leo = grab("@baby_leo", ("full_body", "character_sheet"), "karakter_bebek_leo_11ay")
    r_arthur, id_arthur = grab("@arthur", ("full_body", "character_sheet"), "karakter_buyukbaba_arthur")
    r_martha, id_martha = grab("@martha", ("full_body", "character_sheet"), "karakter_buyukanne_martha")
    r_barnaby, id_barnaby = grab("@dog_barnaby", ("three_quarter", "character_sheet"), "karakter_kopek_barnaby")
    r_milo, id_milo = grab("@cat_milo", ("three_quarter", "character_sheet"), "karakter_kedi_milo")
    r_hands, id_hands = grab("@hands_pov", ("character_sheet",), "karakter_pov_eller_seti")
    r_gift_kit, id_gift = grab("@prop_gift_kit", ("knolling_kit",), "prop_hediye_paketleme_kiti")
    r_home_kit, id_home = grab("@prop_everyday_kit", ("knolling_kit",), "prop_gunluk_iskandinav_ev_kiti")

    # Also associate style, lighting, camera assets
    id_style = find_asset_by_handle(lib, "@sty_heirloom")["id"]
    id_light = find_asset_by_handle(lib, "@lgt_golden_left")["id"]
    id_cam = find_asset_by_handle(lib, "@cam_hero45")["id"]
    used_asset_ids.update({id_style, id_light, id_cam})

    # 5. Build 14 lint-clean, A100 full-quality Photo Specs
    # Note: Every <ref_image_k> tag appears AT MOST ONCE per prompt (Higgsfield ACTIVE REFERENCES rule),
    # positive phrasing only, zero buzzwords.
    photos = [
        {
            "id": "01_dunya_haritasi_cocuk_masa_hero",
            "name": "01 · World Map (30p) · Montessori Çocuk Odasında Meşe Masa & Kutu Vitrin",
            "layout": r_kids_table,
            "refs": [r_world_art, r_world_box, r_scale_30],
            "prompt": (
                "Sunlit Scandinavian Montessori playroom tabletop photograph framed at a natural 45-degree editorial angle "
                "on the pale natural oak kids table from <ref_image_0>. Centered on the smooth oak wood grain is the completed "
                "14-by-11-inch rounded-corner 30-piece World Map wildlife puzzle printed with the exact colorful continents and "
                "animals from <ref_image_1>, matching the oversized toddler piece proportions shown in <ref_image_3>. Angled "
                "neatly to the upper left sits the matte white rigid gift box with its black square World Map label from "
                "<ref_image_2>, while two loose thick chipboard pieces rest beside the lower right corner ready to click in. "
                "Soft morning daylight filters through sheer linen curtains, creating gentle grounded contact shadows and crisp "
                "non-glare matte cardboard texture against warm birch shelving in soft bokeh."
            ),
            "seed": 10101,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "etsy_warm",
                "camera_body": "medium_format",
                "lens": "50mm_natural",
                "aperture": "f4",
                "lighting": "window_diffused",
            },
        },
        {
            "id": "02_dunya_haritasi_maya_ve_leo_oyun",
            "name": "02 · World Map (30p) · Küçük Çocuk Odasında Maya & Bebek Leo Kardeş Oyunu",
            "layout": r_toddler_wide,
            "refs": [r_world_art, r_maya, r_leo, r_world_box],
            "prompt": (
                "Candid warm family editorial photograph inside the sunlit Scandinavian toddler bedroom from <ref_image_0> "
                "shot on a 35mm prime lens at f/2.8. Sitting together on the soft woven oatmeal wool rug in gentle morning "
                "window light, 5-year-old girl Maya from <ref_image_2> smiles warmly as she places a large rounded corner piece "
                "into the colorful 30-piece World Map animal jigsaw puzzle printed with the exact continent artwork from "
                "<ref_image_1>, while 11-month-old baby brother Leo from <ref_image_3> sits happily beside her watching the "
                "illustrated whales and penguins. Resting naturally nearby on the rug is the matte white World Map puzzle box "
                "from <ref_image_4>. Peaceful Nordic wood furniture, linen bedding, and natural skin tones rendered with fine "
                "Kodak Portra film warmth."
            ),
            "seed": 10202,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "etsy_warm",
                "camera_body": "film_35mm",
                "lens": "35mm_editorial",
                "aperture": "f2_8",
                "lighting": "window_diffused",
            },
        },
        {
            "id": "03_dunya_haritasi_cocuk_elleri_makro",
            "name": "03 · World Map (30p) · Çocuk Elleriyle Kilitlenen Büyük Parça 100mm Makro",
            "layout": r_world_art,
            "refs": [r_hands, r_macro_30],
            "prompt": (
                "Intimate 100mm macro close-up photograph at f/2.8 over a sunlit pale oak playroom table, capturing a young "
                "child's natural hands from <ref_image_1> gently pressing an oversized rounded-corner jigsaw piece into the "
                "colorful World Map Africa and ocean illustration from <ref_image_0>. Side morning daylight rakes across the "
                "velvety non-glare matte print and highlights the sturdy 2mm recycled grey chipboard bevel thickness and "
                "precision interlocking tab geometry shown in <ref_image_2>. Warm oak grain in the foreground and creamy "
                "background bokeh convey authentic tactile craftsmanship."
            ),
            "seed": 10303,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "studio_macro",
                "camera_body": "macro_studio",
                "lens": "100mm_macro",
                "aperture": "f2_8",
                "lighting": "window_diffused",
            },
        },
        {
            "id": "04_ahsap_tutmali_hayvanlar_bebek_odasi",
            "name": "04 · Yeni Ürün (16×12 Ahşap Tutmalı) · Bebek Odasında Anne Elena & Bebek Leo",
            "layout": r_nursery_table,
            "refs": [r_peg_art, r_elena, r_leo],
            "prompt": (
                "Tender Scandinavian nursery lifestyle photograph shot on a 50mm lens at f/2.8 inside the serene sunlit baby "
                "room from <ref_image_0>. Mother Elena from <ref_image_2> in a soft cream knit cardigan sits beside her "
                "11-month-old baby Leo from <ref_image_3> at the low pale birch play table, guiding Leo's tiny hand as he "
                "grasps the smooth round wooden peg of the Lion cutout from the 16-by-12-inch botanical wooden peg animal "
                "puzzle board in <ref_image_1>. Preserve all twelve labeled cute animal cutouts, botanical leaf pattern, and "
                "natural wooden grasping knobs in accurate perspective with soft diffused window light and calm linen nursery decor."
            ),
            "seed": 10404,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "etsy_warm",
                "camera_body": "film_35mm",
                "lens": "50mm_natural",
                "aperture": "f2_8",
                "lighting": "window_diffused",
            },
        },
        {
            "id": "05_uzay_ve_unicorn_kardesler_montessori",
            "name": "05 · Space & Unicorn (30p) · Montessori Oyun Odasında Noah & Maya Hafta Sonu",
            "layout": r_kids_wide,
            "refs": [r_space_art, r_unicorn_box, r_noah, r_maya],
            "prompt": (
                "Joyful sunlit weekend morning photograph inside the airy Scandinavian Montessori kids playroom from "
                "<ref_image_0> shot on a 35mm lens at f/2.8. At the natural birch table, 8-year-old boy Noah from <ref_image_3> "
                "and 5-year-old sister Maya from <ref_image_4> lean in happily assembling the vibrant 30-piece Outer Space "
                "astronaut and planets puzzle printed with the exact artwork from <ref_image_1>. Resting on the corner of the "
                "birch table beside a cup of wooden colored pencils sits the pastel Unicorn puzzle gift box from <ref_image_2>, "
                "showcasing a multi-gift sibling bundle in calm natural daylight."
            ),
            "seed": 10505,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "etsy_warm",
                "camera_body": "modern_cinema",
                "lens": "35mm_editorial",
                "aperture": "f2_8",
                "lighting": "window_diffused",
            },
        },
        {
            "id": "06_kis_treni_iskandinav_salon_hero",
            "name": "06 · Winter Train Station (520p) · İskandinav Salon Meşe Masada 45° Vitrin & Kutu",
            "layout": r_salon_table,
            "refs": [r_train_art, r_white_box, r_scale_520, r_home_kit],
            "prompt": (
                "Refined 50mm f/4 commercial editorial tabletop photograph on the wide natural white-oak dining table in the "
                "Scandinavian living room from <ref_image_0>. Prominently displayed in the center is the nearly completed "
                "16-by-20-inch 520-piece Winter Train Station jigsaw puzzle reproducing the glowing vintage steam locomotive "
                "and snowy platform illustration from <ref_image_1> with authentic ribbon-cut piece scale matching "
                "<ref_image_3>. Standing at a subtle three-quarter angle to the left is the clean matte white cardboard box "
                "from <ref_image_2>, paired with a stoneware mug of tea and linen coaster from <ref_image_4> in warm golden-hour "
                "side window light."
            ),
            "seed": 10606,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "luxury_35mm",
                "camera_body": "medium_format",
                "lens": "50mm_natural",
                "aperture": "f4",
                "lighting": "golden_hour",
            },
        },
        {
            "id": "07_kis_treni_aile_aksami_elena_daniel",
            "name": "07 · Winter Train Station (520p) · Sıcak Akşam Lambası Altında Elena, Daniel & Kedi Milo",
            "layout": r_salon_wide,
            "refs": [r_train_art, r_elena, r_daniel, r_milo],
            "prompt": (
                "Cozy Scandinavian hygge evening lifestyle photograph inside the oak dining and living room from <ref_image_0> "
                "shot on a 35mm Kodak film lens at f/2.8. Seated side by side at the oak dining table under a warm ceramic "
                "pendant lamp, Elena from <ref_image_2> and Daniel from <ref_image_3> in relaxed oatmeal and olive knitwear "
                "share a quiet smile while fitting interlocking pieces into the 520-piece Winter Train Station steam locomotive "
                "puzzle from <ref_image_1>. Curled peacefully on the cushioned oak bench beside them is ginger-and-white tabby "
                "cat Milo from <ref_image_4>, bathed in soft tungsten lamp glow and twilight window ambiance."
            ),
            "seed": 10707,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "cozy_evening",
                "camera_body": "film_35mm",
                "lens": "35mm_editorial",
                "aperture": "f2_8",
                "lighting": "warm_lamp",
            },
        },
        {
            "id": "08_kis_treni_kusbakisi_flatlay_hediye",
            "name": "08 · Winter Train Station (520p) · 90° Kuş Bakışı Flat-Lay & Hediye Paketi",
            "layout": r_salon_top,
            "refs": [r_train_art, r_white_box, r_gift_kit],
            "prompt": (
                "Crisp 90-degree overhead flat-lay photograph at f/8 directly above the natural white-oak table surface from "
                "<ref_image_0> in even diffused daylight. Centered neatly on the wood grain is the completed vertical 520-piece "
                "Winter Train Station jigsaw puzzle printed with the exact snowy locomotive scene from <ref_image_1> showing "
                "fine interlocking grid lines across its glare-free matte finish. Arranged harmoniously beside the puzzle is "
                "the matte white gift box from <ref_image_2> accented with natural satin ribbon, kraft gift tag, and dried "
                "botanical sprigs inspired by <ref_image_3>."
            ),
            "seed": 10808,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "etsy_warm",
                "camera_body": "medium_format",
                "lens": "50mm_natural",
                "aperture": "f8",
                "lighting": "overcast_matte",
            },
        },
        {
            "id": "09_yildizli_gece_somine_calisma_cerceve",
            "name": "09 · Starry Night (520p) · Şömineli Hobi Odasında Ceviz Çerçeveli Duvar Dekoru",
            "layout": r_study_wall,
            "refs": [r_starry_art, r_scale_520],
            "prompt": (
                "Architectural interior editorial photograph shot on a 35mm lens at f/4 inside the quiet Scandinavian study "
                "and fireplace library room from <ref_image_0>. Mounted inside a slim handcrafted natural walnut frame resting "
                "above the warm plaster console and bookshelves is the completed 20-by-16-inch 520-piece Starry Night fine-art "
                "jigsaw puzzle from <ref_image_1>, displaying subtle authentic jigsaw piece seams matching the scale of "
                "<ref_image_2>. Soft directional side window daylight illuminates the swirling cobalt blues, golden stars, "
                "ceramic vessels, and linen art books."
            ),
            "seed": 10909,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "luxury_35mm",
                "camera_body": "medium_format",
                "lens": "35mm_editorial",
                "aperture": "f4",
                "lighting": "window_diffused",
            },
        },
        {
            "id": "10_karda_avcilar_2000_teneke_kis_bahcesi",
            "name": "10 · Hunters in the Snow (2000p Teneke Kutu) · Kış Bahçesinde Arthur & Martha",
            "layout": r_sunroom_table,
            "refs": [r_hunters_art, r_tin_box, r_arthur, r_martha],
            "prompt": (
                "Serene sunlit morning lifestyle photograph inside the glass-walled Scandinavian sunroom conservatory from "
                "<ref_image_0> shot on a 35mm lens at f/2.8. Seated together at the generous wide oak table surrounded by "
                "indoor olive trees, grandfather Arthur from <ref_image_3> and grandmother Martha from <ref_image_4> enjoy "
                "assembling the grand 40-by-28-inch 2000-piece Pieter Bruegel Hunters in the Snow museum jigsaw puzzle from "
                "<ref_image_1>, with a small cluster of tiny interlocking pieces near the lower right corner. Standing beside "
                "their porcelain teacups is the collectible rectangular metal tin puzzle box from <ref_image_2>."
            ),
            "seed": 11010,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "etsy_warm",
                "camera_body": "film_35mm",
                "lens": "35mm_editorial",
                "aperture": "f2_8",
                "lighting": "window_diffused",
            },
        },
        {
            "id": "11_viktorya_kus_bahcesi_veranda_barnaby",
            "name": "11 · Victorian Aviary (1014p) · Arka Bahçe Ahşap Verandada Golden Retriever Barnaby",
            "layout": r_backyard_table,
            "refs": [r_aviary_art, r_barnaby, r_scale_1014],
            "prompt": (
                "Golden-hour outdoor Scandinavian wooden deck lifestyle photograph from <ref_image_0> shot on a 35mm prime lens "
                "at f/2.8. Laid across the smooth natural teak outdoor dining table in warm late-afternoon sunlight is the "
                "large 19-by-28.5-inch 1014-piece Victorian Aviary botanical bird jigsaw puzzle printed with the intricate "
                "glasshouse artwork from <ref_image_1> at the generous piece density of <ref_image_3>. Resting calmly beside "
                "the table with chin near the bench is friendly golden retriever Barnaby from <ref_image_2>, surrounded by "
                "lush garden greenery in soft bokeh."
            ),
            "seed": 11111,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "etsy_warm",
                "camera_body": "film_35mm",
                "lens": "35mm_editorial",
                "aperture": "f2_8",
                "lighting": "golden_hour",
            },
        },
        {
            "id": "12_elde_gercek_boyut_portre_elena",
            "name": "12 · İnsan Ölçeği Kanıtı · Pencere Önünde Elena'nın İki Elinde Tamamlanmış 520 Parça",
            "layout": r_salon_wide,
            "refs": [r_harbor_art, r_elena, r_scale_520],
            "prompt": (
                "Authentic human-scale portrait photograph shot on an 85mm prime lens at f/2.8 in the bright sunlit Scandinavian "
                "living room from <ref_image_0>. Standing near the tall sheer-curtained window, Elena from <ref_image_2> in an "
                "unbleached cream linen shirt holds the completed 16-by-20-inch 520-piece Autumn Harbor jigsaw puzzle from "
                "<ref_image_1> mounted in a slim oak frame at chest height in both hands, demonstrating true real-world proportions "
                "matching <ref_image_3>. Natural side daylight reveals crisp interlocking piece lines across the golden coastal "
                "illustration with creamy interior bokeh behind her."
            ),
            "seed": 11212,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "etsy_warm",
                "camera_body": "medium_format",
                "lens": "85mm_portrait",
                "aperture": "f2_8",
                "lighting": "window_diffused",
            },
        },
        {
            "id": "13_hediye_kutu_acilisi_giris_holu",
            "name": "13 · Hediye Sunumu · İskandinav Giriş Holünde Kurdeleli Özel Kutu Açılışı",
            "layout": r_entry_table,
            "refs": [r_world_box, r_gift_kit, r_hands],
            "prompt": (
                "Warm boutique unboxing photograph on the pale oak console bench in the sunlit Scandinavian entryway from "
                "<ref_image_0> shot on a 50mm lens at f/2.8. Two natural feminine hands from <ref_image_3> in soft oatmeal knit "
                "sleeves gently untie a champagne satin ribbon wrapped around the crisp matte white VillaLush puzzle gift box "
                "from <ref_image_1>, accompanied by a textured ivory greeting card and eucalyptus sprig from <ref_image_2>. "
                "Morning daylight highlights the fine matte paperboard grain and clean gift presentation."
            ),
            "seed": 11313,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "luxury_35mm",
                "camera_body": "medium_format",
                "lens": "50mm_natural",
                "aperture": "f2_8",
                "lighting": "window_diffused",
            },
        },
        {
            "id": "14_dokunsal_kesit_2mm_karton_makro",
            "name": "14 · Kalite Kanıtı · 100mm Makro Mat Keten Doku & 2mm Kalın Karton Kesit",
            "layout": r_train_art,
            "refs": [r_macro_520, r_hands],
            "prompt": (
                "Precision 100mm studio macro photograph at f/2.8 near a bright side window, showing two natural adult fingertips "
                "from <ref_image_2> holding two interlocking ribbon-cut puzzle pieces from the snowy Winter Train Station artwork "
                "in <ref_image_0> right as they click together above a blurred oak tabletop. Raking natural daylight reveals the "
                "glare-free linen-embossed print texture and thick 2mm dense recycled chipboard cross-section matching "
                "<ref_image_1>, with soft warm background bokeh."
            ),
            "seed": 11414,
            "megapixels": 2.0,
            "upscale": 2.0,
            "variant": "distilled",
            "director": {
                "bundle": "studio_macro",
                "camera_body": "macro_studio",
                "lens": "100mm_macro",
                "aperture": "f2_8",
                "lighting": "window_diffused",
            },
        },
    ]

    # 6. Build 6 Cinematic LTX-2.5 24fps Video Storyboard Shots (121 frames = 5.04s)
    # 5 keyframe-driven i2v shots + 1 immediately-ready multi-reference Ingredients showcase shot!
    shots = [
        {
            "id": "v01_dunya_haritasi_dolly_in",
            "name": "V01 · World Map Çocuk Masası — Yavaş Sinematik Dolly-In Vitrin",
            "mode": "i2v",
            "length": 121,
            "first": "04_assets/keyframes/01_dunya_haritasi_cocuk_masa_hero.png",
            "camera_lora": "dolly_in",
            "camera_lora_strength": 0.85,
            "seed": 20101,
            "director": {
                "camera_body": "medium_format",
                "lens": "50mm_natural",
                "aperture": "f4",
                "lighting": "window_diffused",
                "pacing": "calm",
                "motion": "dolly_in",
            },
            "prompt": (
                "The camera pushes forward smoothly in a calm cinematic dolly-in toward the completed colorful 30-piece World Map "
                "kids puzzle and matte white VillaLush box on the sunlit pale oak Montessori table. Sheer white linen curtains sway "
                "gently in the soft morning breeze as warm window sunlight glides across the matte rounded chipboard pieces. Quiet "
                "peaceful morning room tone and subtle soft rustle of linen."
            ),
        },
        {
            "id": "v02_maya_ve_leo_oyun_ani",
            "name": "V02 · Maya & Bebek Leo — Çocuk Odasında Canlı Kardeş Oyunu",
            "mode": "i2v",
            "length": 121,
            "first": "04_assets/keyframes/02_dunya_haritasi_maya_ve_leo_oyun.png",
            "seed": 20202,
            "director": {
                "camera_body": "film_35mm",
                "lens": "35mm_editorial",
                "aperture": "f2_8",
                "lighting": "window_diffused",
                "pacing": "calm",
                "motion": "handheld_breathe",
            },
            "prompt": (
                "Subtle organic handheld camera movement inside the sunlit Scandinavian toddler bedroom as 5-year-old Maya gently "
                "presses the final large rounded corner piece into the colorful World Map animal puzzle on the wool rug while baby "
                "Leo claps his tiny hands with a bright happy smile. Crisp satisfying click of thick cardboard piece locking into "
                "place, soft joyful child giggle, quiet warm home ambiance."
            ),
        },
        {
            "id": "v03_ahsap_tutmali_hayvanlar_kesif",
            "name": "V03 · Yeni Ahşap Tutmalı Hayvanlar Puzzle — Bebek Odasında İlk Keşif",
            "mode": "i2v",
            "length": 121,
            "first": "04_assets/keyframes/04_ahsap_tutmali_hayvanlar_bebek_odasi.png",
            "camera_lora": "dolly_in",
            "camera_lora_strength": 0.75,
            "seed": 20303,
            "director": {
                "camera_body": "film_35mm",
                "lens": "50mm_natural",
                "aperture": "f2_8",
                "lighting": "window_diffused",
                "pacing": "calm",
                "motion": "dolly_in",
            },
            "prompt": (
                "Slow gentle dolly-in inside the serene sunlit nursery as mother Elena smiles warmly and guides baby Leo's hand to "
                "place the wooden Lion peg piece smoothly into its matching slot on the 16-by-12 botanical wooden animal puzzle "
                "board. Soft natural wooden tap as the peg piece settles cleanly into the birch board, calm loving atmosphere."
            ),
        },
        {
            "id": "v04_kis_treni_masa_yorungesi",
            "name": "V04 · Winter Train Station — İskandinav Salonda 18° Masa Yörüngesi",
            "mode": "i2v",
            "length": 121,
            "first": "04_assets/keyframes/06_kis_treni_iskandinav_salon_hero.png",
            "camera_lora": "orbit_right",
            "camera_lora_strength": 0.85,
            "seed": 20404,
            "director": {
                "camera_body": "medium_format",
                "lens": "50mm_natural",
                "aperture": "f4",
                "lighting": "golden_hour",
                "pacing": "single_shot",
                "motion": "table_orbit",
            },
            "prompt": (
                "Continuous silky 18-degree horizontal camera orbit gliding rightward around the completed 520-piece Winter Train "
                "Station puzzle and matte white gift box on the white-oak dining table. Delicate wisps of warm steam rise from the "
                "stoneware teacup beside the puzzle while golden afternoon window light reveals the non-glare matte jigsaw grid. "
                "Quiet peaceful Nordic living room tone."
            ),
        },
        {
            "id": "v05_kis_treni_aile_aksami",
            "name": "V05 · Elena & Daniel Aile Akşamı — Sıcak Lamba Işığında Son Parça",
            "mode": "i2v",
            "length": 121,
            "first": "04_assets/keyframes/07_kis_treni_aile_aksami_elena_daniel.png",
            "camera_lora": "dolly_out",
            "camera_lora_strength": 0.80,
            "seed": 20505,
            "director": {
                "camera_body": "film_35mm",
                "lens": "35mm_editorial",
                "aperture": "f2_8",
                "lighting": "warm_lamp",
                "pacing": "calm",
                "motion": "dolly_out",
            },
            "prompt": (
                "Smooth unhurried dolly-out from the oak dining table as Elena clicks a puzzle piece into the glowing Winter Train "
                "Station locomotive scene and shares a warm relaxed smile with Daniel under the cozy pendant lamp while ginger tabby "
                "cat Milo blinks sleepily on the bench. Soft tactile click of chipboard piece, gentle quiet evening home ambiance."
            ),
        },
        {
            "id": "v06_dogrudan_referans_dunya_haritasi_tanitim",
            "name": "V06 · Hemen Hazır Referans Video (IC-LoRA Ingredients) — World Map & Maya",
            "mode": "ref",
            "ic_lora": "ic_ingredients",
            "length": 121,
            "ref": vitrin_world,
            "refs": [r_world_box, r_maya, r_kids_wide],
            "seed": 20606,
            "director": {
                "camera_body": "modern_cinema",
                "lens": "35mm_editorial",
                "aperture": "f2_8",
                "lighting": "window_diffused",
                "pacing": "calm",
                "motion": "dolly_in",
            },
            "prompt": (
                "Warm sunlit Scandinavian Montessori playroom commercial clip: 5-year-old girl Maya sits happily at a pale birch "
                "table placing a large rounded jigsaw piece into the colorful 30-piece World Map animal puzzle beside its matte "
                "white VillaLush box. Gentle cinematic push-in with natural morning window daylight, crisp click of cardboard "
                "puzzle piece, soft cheerful room tone."
            ),
        },
    ]

    # 7. Pre-saved Scene Builder definitions linking Library Asset IDs
    scenes = [
        {
            "id": "scn_01_world_map_montessori",
            "title": "Sahne 1 · World Map Çocuk Odası Vitrin & Kardeşler",
            "pipeline_mode": "multi_engine",
            "roles": {
                "main_character": id_maya,
                "extra_characters": [id_leo],
                "main_product": id_world,
                "secondary_objects": [],
                "environment": id_toddler,
                "visual_style": id_style,
                "lighting": id_light,
                "camera": id_cam,
            },
            "action_brief": "Maya ve kardeşi Bebek Leo güneşli İskandinav çocuk odasında yuvarlak köşeli 30 parça Dünya Haritası yapbozunu tamamlar.",
        },
        {
            "id": "scn_02_wooden_peg_nursery",
            "title": "Sahne 2 · Yeni 16×12 Ahşap Tutmalı Hayvanlar Bebek Odası",
            "pipeline_mode": "multi_engine",
            "roles": {
                "main_character": id_elena,
                "extra_characters": [id_leo],
                "main_product": id_peg,
                "secondary_objects": [],
                "environment": id_nursery,
                "visual_style": id_style,
                "lighting": id_light,
                "camera": id_cam,
            },
            "action_brief": "Anne Elena güneşli bebek odasında Bebek Leo ile 16x12 ahşap tutmalı hayvanlar yapbozunu keşfeder.",
        },
        {
            "id": "scn_03_winter_train_living_room",
            "title": "Sahne 3 · Winter Train Station İskandinav Salon Aile Akşamı",
            "pipeline_mode": "multi_engine",
            "roles": {
                "main_character": id_elena,
                "extra_characters": [id_daniel, id_milo],
                "main_product": id_train,
                "secondary_objects": [id_home],
                "environment": id_salon,
                "visual_style": id_style,
                "lighting": id_light,
                "camera": id_cam,
            },
            "action_brief": "Elena ve Daniel meşe yemek masasında sıcak akşam lambası altında 520 parça Kış Tren İstasyonu yapbozunu birleştirir.",
        },
        {
            "id": "scn_04_hunters_2000_sunroom",
            "title": "Sahne 4 · Karda Avcılar 2000p Teneke Kutu & Kış Bahçesi",
            "pipeline_mode": "multi_engine",
            "roles": {
                "main_character": id_arthur,
                "extra_characters": [id_martha],
                "main_product": id_hunters2k,
                "secondary_objects": [],
                "environment": id_sunroom,
                "visual_style": id_style,
                "lighting": id_light,
                "camera": id_cam,
            },
            "action_brief": "Büyükbaba Arthur ve Büyükanne Martha güneşli İskandinav kış bahçesinde teneke kutulu 2000 parça Karda Avcılar yapbozunu yapar.",
        },
    ]

    project_data = {
        "project": PROJECT_NAME,
        "model": "ltx25",
        "width": 1024,
        "height": 1280,
        "fps": 24,
        "defaults": {
            "seed": 2026,
        },
        "auto_qc": True,
        "post": {
            "deflicker": True,
            "upscale": 1.0,
            "upscaler": "lanczos",
            "color_grade": "warm_etsy",
            "sharpen": 0.15,
        },
        "edit": {
            "enabled": True,
            "transition": "fade",
            "transition_s": 0.4,
            "keep_audio": True,
            "end_card": False,
            "aspects": ["source", "9:16", "1:1"],
            "fit": "crop",
        },
        "renders": [],
        "photos": photos,
        "shots": shots,
        "scenes": scenes,
    }

    proj_file = PROJECT_DIR / "project.json"
    proj_file.write_text(json.dumps(project_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    write_guide(PROJECT_DIR, "ltx25")

    # Associate all used assets (plus all VillaLush products!) with this flagship trial project
    for item in lib.list_assets()["assets"]:
        aid = item["id"]
        tags = item.get("tags") or []
        if aid in used_asset_ids or "villalush" in tags:
            cur_projs = set(item.get("associated_projects") or [])
            if PROJECT_NAME not in cur_projs:
                cur_projs.add(PROJECT_NAME)
                lib.update_asset(aid, {"associated_projects": sorted(cur_projs)})

    lib.sync_index()

    # Validate project strictly!
    loaded = load_project(PROJECT_DIR)
    errs = project_errors(loaded)
    warns = lint_project(loaded)
    print(f"Project: {loaded.project} | model={loaded.model} | {loaded.width}x{loaded.height} @ {loaded.fps}fps")
    print(f"Photos: {len(loaded.photos)} | Shots: {len(loaded.shots)} | Scenes: {len(loaded.scenes)} | Refs copied: {len(list(refs_dir.iterdir()))}")
    print(f"Validation errors ({len(errs)}): {errs}")
    print(f"Lint warnings ({len(warns)}): {warns}")
    if errs or warns:
        sys.exit(1)


if __name__ == "__main__":
    main()
