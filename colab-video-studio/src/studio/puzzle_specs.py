"""Printify / PrintKK Doğrulanmış Fiziksel Ölçüler, Kutu Standardı, V3 Sahne Katalogları ve Prompt Şablonları.

Tek doğruluk kaynağı: PUZZLE_STUDIO_MAC_MASTER_REHBER.md
Baskı alanı (bleed dahil @300 DPI) ile bitmiş fiziksel ürün ölçüsü birbirinden ayrı tutulur.
"""
from __future__ import annotations

from typing import Any

# ---------------------------------------------------------------------------
# 1. Doğrulanmış Blueprint Ölçü Tabloları (Metre cinsinden)
# ---------------------------------------------------------------------------
BLUEPRINTS: dict[str, dict[str, Any]] = {
    "bp1149": {
        "id": "bp1149",
        "name": "Printify Blueprint 1149 — Standart Karton Yapboz",
        "material": "cardboard_eska",
        "thickness_m": 0.0020,          # Kesin 2.0 mm
        "default_orientation": "portrait",
        "orientations": ("portrait", "landscape"),
        "corner_radius_ratio": 0.0,
        "box_type": "printify_a5_white",
        "honesty_surface": "printed onto sturdy 2mm recycled blue-grey cardboard",
        "sizes": {
            "110": {
                "pieces": 110,
                "label": "110 Parça (8×10 in · 20.3×25.4 cm)",
                "portrait_in": (8.0, 10.0),
                "portrait_m": (0.203, 0.254),
                "portrait_grid": (10, 11),
                "print_px_300dpi": (2550, 3150),
                "sdf_px": (1920, 2400),
                "scale_anchor": "Kompakt A4 kağıdı",
            },
            "252": {
                "pieces": 252,
                "label": "252 Parça (10.6×13.5 in · 26.9×34.3 cm)",
                "portrait_in": (10.6, 13.5),
                "portrait_m": (0.269, 0.343),
                "portrait_grid": (14, 18),
                "print_px_300dpi": (3450, 4395),
                "sdf_px": (2042, 2600),
                "scale_anchor": "14 inç dizüstü bilgisayar (~1.95 cm parça)",
            },
            "520": {
                "pieces": 520,
                "label": "520 Parça (16×20 in · 40.6×50.8 cm)",
                "portrait_in": (16.0, 20.0),
                "portrait_m": (0.406, 0.508),
                "portrait_grid": (20, 26),
                "print_px_300dpi": (5100, 6300),
                "sdf_px": (2560, 3200),
                "scale_anchor": "Yetişkin omuz genişliği",
            },
            "1014": {
                "pieces": 1014,
                "label": "1014 Parça (19×28.5 in · 48.3×72.4 cm)",
                "portrait_in": (19.0, 28.5),
                "portrait_m": (0.483, 0.724),
                "portrait_grid": (26, 39),
                "print_px_300dpi": (5768, 8700),
                "sdf_px": (2400, 3600),
                "scale_anchor": "Geniş yemek masası ortası",
            },
        },
    },
    "bp1155": {
        "id": "bp1155",
        "name": "Printify Blueprint 1155 — 30 Parça Çocuk Yapbozu",
        "material": "cardboard_eska",
        "thickness_m": 0.0020,
        "default_orientation": "landscape",
        "orientations": ("landscape",),
        "corner_radius_ratio": 0.045,   # r = min(W, H) * 0.045 (~1.26 cm yuvarlak dış köşe)
        "box_type": "printify_a5_white",
        "honesty_surface": "printed onto thick 2mm child-safe rounded-corner cardboard",
        "sizes": {
            "30": {
                "pieces": 30,
                "label": "30 Parça Çocuk (14×11 in · 35.6×28.0 cm)",
                "portrait_in": (11.0, 14.0),
                "portrait_m": (0.280, 0.356),
                "portrait_grid": (5, 6),
                "print_px_300dpi": (3600, 4500),
                "sdf_px": (1920, 2400),
                "scale_anchor": "Büyük çocuk eline uygun 6×5 yuvarlak köşeli parça",
            },
        },
    },
    "bp532": {
        "id": "bp532",
        "name": "Printify Blueprint 532 — Teneke Kutulu Yapboz",
        "material": "cardboard_eska",
        "thickness_m": 0.0020,
        "default_orientation": "landscape",
        "orientations": ("landscape",),
        "corner_radius_ratio": 0.0,
        "box_type": "tin_box",
        "honesty_surface": "printed onto 2mm cardboard presented in a printed metal tin",
        "sizes": {
            "30": {
                "pieces": 30,
                "label": "30 Parça Teneke (10×8 in · 25.4×20.3 cm)",
                "portrait_in": (8.0, 10.0),
                "portrait_m": (0.203, 0.254),
                "portrait_grid": (5, 6),
                "print_px_300dpi": (2400, 3000),
                "sdf_px": (1920, 2400),
                "scale_anchor": "Kompakt A4 kağıdı (teneke kutu)",
            },
            "110": {
                "pieces": 110,
                "label": "110 Parça Teneke (10×8 in · 25.4×20.3 cm)",
                "portrait_in": (8.0, 10.0),
                "portrait_m": (0.203, 0.254),
                "portrait_grid": (10, 11),
                "print_px_300dpi": (2400, 3000),
                "sdf_px": (1920, 2400),
                "scale_anchor": "Kompakt A4 kağıdı (teneke kutu)",
            },
            "252": {
                "pieces": 252,
                "label": "252 Parça Teneke (14×11 in · 35.6×27.9 cm)",
                "portrait_in": (11.0, 14.0),
                "portrait_m": (0.279, 0.356),
                "portrait_grid": (14, 18),
                "print_px_300dpi": (3300, 4200),
                "sdf_px": (2042, 2600),
                "scale_anchor": "14 inç dizüstü bilgisayar (teneke kutu)",
            },
            "500": {
                "pieces": 500,
                "label": "500 Parça Teneke (21×15.5 in · 53.3×39.4 cm)",
                "portrait_in": (15.5, 21.0),
                "portrait_m": (0.394, 0.533),
                "portrait_grid": (20, 25),
                "print_px_300dpi": (4650, 6300),
                "sdf_px": (2400, 3200),
                "scale_anchor": "Orta sehpa genişliği (teneke kutu)",
            },
            "1000": {
                "pieces": 1000,
                "label": "1000 Parça Teneke (30×20 in · 76.2×50.8 cm)",
                "portrait_in": (20.0, 30.0),
                "portrait_m": (0.508, 0.762),
                "portrait_grid": (25, 40),
                "print_px_300dpi": (6000, 9000),
                "sdf_px": (2400, 3600),
                "scale_anchor": "Geniş yemek masası (teneke kutu)",
            },
            "2000": {
                "pieces": 2000,
                "label": "2000 Parça Teneke (40×28 in · 101.6×71.1 cm)",
                "portrait_in": (28.0, 40.0),
                "portrait_m": (0.711, 1.016),
                "portrait_grid": (40, 50),
                "print_px_300dpi": (8520, 12075),
                "sdf_px": (2560, 3600),
                "scale_anchor": "Dev galeri yemek masası (2000 parça)",
            },
        },
    },
    "printkk": {
        "id": "printkk",
        "name": "PrintKK Made-in-USA Ahşap Yapboz (Lazer Kesim)",
        "material": "wooden_laser",
        "thickness_m": 0.0040,          # 4.0 mm doğal ahşap lazer kesim
        "default_orientation": "portrait",
        "orientations": ("portrait", "landscape"),
        "corner_radius_ratio": 0.0,
        "box_type": "wooden_linen_box",
        "honesty_surface": "UV-printed onto 4mm laser-cut natural basswood with charred edges",
        "sizes": {
            "300": {
                "pieces": 300,
                "label": "300 Parça Ahşap (11×15 in · 28.0×38.1 cm)",
                "portrait_in": (11.0, 15.0),
                "portrait_m": (0.280, 0.381),
                "portrait_grid": (15, 20),
                "print_px_300dpi": (3450, 4650),
                "sdf_px": (2048, 2760),
                "scale_anchor": "Orta boy ahşap koleksiyon yapbozu",
            },
            "500": {
                "pieces": 500,
                "label": "500 Parça Ahşap (15×20 in · 38.1×50.8 cm)",
                "portrait_in": (15.0, 20.0),
                "portrait_m": (0.381, 0.508),
                "portrait_grid": (20, 25),
                "print_px_300dpi": (4650, 6150),
                "sdf_px": (2400, 3200),
                "scale_anchor": "Yetişkin omuz genişliği ahşap yapboz",
            },
            "1000": {
                "pieces": 1000,
                "label": "1000 Parça Ahşap (20×27.5 in · 50.8×69.8 cm)",
                "portrait_in": (20.0, 27.5),
                "portrait_m": (0.508, 0.698),
                "portrait_grid": (25, 40),
                "print_px_300dpi": (6150, 8400),
                "sdf_px": (2400, 3300),
                "scale_anchor": "Büyük yemek masası lüks ahşap yapboz",
            },
        },
    },
}

# Eski kısa adları (500/1000 -> bp1149 en yakın gerçek Printify boyutu) sorunsuz eşle
LEGACY_PIECE_ALIASES: dict[tuple[str, str], str] = {
    ("bp1149", "500"): "520",
    ("bp1149", "1000"): "1014",
}

# ---------------------------------------------------------------------------
# 2. Gerçek Printify BP 1149 A5 Kutu & Kapak Etiketi (`m8`) Standardı
# ---------------------------------------------------------------------------
PRINTIFY_BOX_SPEC: dict[str, Any] = {
    "landscape_m": (0.195, 0.136, 0.040),   # 19.5 x 13.6 x 4.0 cm (oran 1.43:1, A5 ciltli kitap)
    "portrait_m": (0.136, 0.195, 0.040),
    "tray_scale": 0.988,
    "tray_height_ratio": 0.54,
    "tray_bevel_m": 0.0014,
    "lid_scale": 1.000,
    "lid_height_ratio": 0.54,
    "lid_bevel_m": 0.0018,
    "wall_thickness_m": 0.0036,             # 3.6 mm açık kutu duvar kalınlığı
    "outer_srgb": (0.965, 0.960, 0.948),    # Mat beyaz dış yüzey
    "outer_roughness": 0.56,
    "inner_kraft_srgb": (0.64, 0.52, 0.39), # Sıcak kraft karton iç yüzey
    "inner_kraft_roughness": 0.86,
    "label_width_ratio": 0.50,              # Kapak genişliğinin %50'si
    "label_depth_ratio": 0.54,              # Kapak derinliğinin %54'ü
    "label_z_offset_m": 0.00035,            # +0.35 mm kapak üstünde
    "label_roughness": 0.42,
    "label_specular": 0.25,
    "label_px": (1330, 1000),               # m8 etiket PNG çözünürlüğü
    "label_bg_hex": "#141416",
    "label_radius_px": 32,
}

# ---------------------------------------------------------------------------
# 3. 14 Master Sahne ("Heirloom Atelier x Editorial") & V3 Sahne Paketleri
# ---------------------------------------------------------------------------
V3_SCENES: dict[str, dict[str, Any]] = {
    # --- Çekirdek V3.1 Etsy Handbook Uyumlu Aydınlık & Propsuz Paket ---
    "v3_hero_box": {
        "title": "01 · Aydınlık Traverten Kapak Hero (Yapboz + A5 Printify Kutu)",
        "kind": "board",
        "surface": "travertine",
        "camera_lens": 58.0,
        "camera_fstop": 5.6,
        "camera_elev_deg": 45.0,
        "camera_azim_deg": -7.0,
        "camera_fill": 0.78,
        "box_mode": "closed_angled",
        "props": (),
        "anti_glare": False,
        "light_rig": "etsy_daylight",
        "note": "Etsy Handbook Slot #1: sıfır amatör CGI prop, parlak gün ışığı, 1:1 ve 4:3 güvenli kapak.",
    },
    "v3_macro_4x3": {
        "title": "02 · 2.0 mm Eska Karton Makro (Carrara Mermer, 4×3 + Havada & Ters Parça)",
        "kind": "macro_4x3",
        "surface": "carrara_marble",
        "camera_lens": 92.0,
        "camera_fstop": 9.0,
        "camera_elev_deg": 22.0,
        "camera_azim_deg": -14.0,
        "camera_fill": 0.85,
        "box_mode": "none",
        "props": (),
        "lift_piece": True,
        "flipped_eska": True,
        "anti_glare": False,
        "light_rig": "raking_studio",
        "note": "0.22 mm yarık, +10.5 mm havada eşleşen parça, ters koyu mavi-gri Eska karton, sıfır CGI küre.",
    },
    "v3_macro_done": {
        "title": "03 · Makro Tamamlanmış (FLF2V Son Kare)",
        "kind": "macro_4x3",
        "surface": "carrara_marble",
        "camera_lens": 92.0,
        "camera_fstop": 9.0,
        "camera_elev_deg": 22.0,
        "camera_azim_deg": -14.0,
        "camera_fill": 0.85,
        "box_mode": "none",
        "props": (),
        "lift_piece": False,
        "flipped_eska": False,
        "anti_glare": False,
        "light_rig": "raking_studio",
        "note": "v3_macro_4x3 ile birebir aynı kamera; son parça tam yuvasına oturmuş hâli.",
    },
    "v3_cozy_table": {
        "title": "04 · Aydınlık Bal Meşe Yaşam Tarzı (Propsuz Temiz Zemin)",
        "kind": "board",
        "surface": "honey_oak",
        "camera_lens": 52.0,
        "camera_fstop": 3.5,
        "camera_elev_deg": 35.0,
        "camera_azim_deg": 9.0,
        "camera_fill": 0.74,
        "box_mode": "closed_corner",
        "props": ("back_wall",),
        "anti_glare": False,
        "light_rig": "etsy_daylight",
        "note": "Parlak bal meşe masa + krem arka duvar; proplar FLUX 3 Mod 2 ile foto-gerçekçi üretilir.",
    },
    "v3_wall_frame": {
        "title": "05 · Çerçeveli Duvar Tablosu (16×20 in Gerçek Oda Ölçeği)",
        "kind": "wall_frame",
        "surface": "limewash",
        "camera_lens": 50.0,
        "camera_fstop": 4.5,
        "camera_elev_deg": 0.0,
        "camera_azim_deg": 0.0,
        "camera_fill": 0.72,
        "box_mode": "none",
        "props": ("sideboard_console",),
        "anti_glare": True,
        "light_rig": "etsy_daylight",
        "note": "Gerçek 16×20 in ölçeğinde çerçeveli duvar tablosu; alt konsol kadrajda net görünür.",
    },
    "v3_flatlay_top": {
        "title": "06 · 90° Tepeden Anti-Glare Tam Sanat (Kireçtaşı Stüdyo)",
        "kind": "board",
        "surface": "limestone_sweep",
        "camera_lens": 55.0,
        "camera_fstop": 8.0,
        "camera_elev_deg": 90.0,
        "camera_azim_deg": 0.0,
        "camera_fill": 0.84,
        "box_mode": "none",
        "props": (),
        "anti_glare": True,
        "light_rig": "raking_studio",
        "note": "Sıfır beyaz parlama, 520 organik şerit-kesim parça net seçilen 90° üstten görünüm.",
    },
    "v3_open_box": {
        "title": "07 · Açık Kutu Açılışı (İçi Kraft + 160 Gerçek 3D Parça)",
        "kind": "open_box",
        "surface": "travertine",
        "camera_lens": 56.0,
        "camera_fstop": 5.6,
        "camera_elev_deg": 44.0,
        "camera_azim_deg": -10.0,
        "camera_fill": 0.78,
        "box_mode": "open_filled",
        "piece_count": 160,
        "props": (),
        "anti_glare": False,
        "light_rig": "etsy_daylight",
        "note": "5-duvarlı açık içi oyuk kraft kutu + 160 3D parça (144 kutu içi + 16 dökülen) + m8 etiketli kapak.",
    },
    "v3_studio_ref_pair": {
        "title": "08 · V3 Hibrit Stüdyo Ölçek Çifti (Kireçtaşı Sweep)",
        "kind": "board",
        "surface": "limestone_sweep",
        "camera_lens": 58.0,
        "camera_fstop": 5.6,
        "camera_elev_deg": 45.0,
        "camera_azim_deg": -7.0,
        "camera_fill": 0.78,
        "box_mode": "closed_angled",
        "props": (),
        "anti_glare": False,
        "light_rig": "etsy_daylight",
        "note": "Mod 2 V3 Hibrit (FLUX 3 Multi-Ref + 0-1000 boxes) için temiz #EFECE6 1:1 ölçek referansı.",
    },
    "v3_ref_puzzle": {
        "title": "09 · Mod 2 Stüdyo Tekil Yapboz Referansı (#EFECE6)",
        "kind": "board",
        "surface": "limestone_sweep",
        "camera_lens": 60.0,
        "camera_fstop": 5.6,
        "camera_elev_deg": 48.0,
        "camera_azim_deg": -5.0,
        "camera_fill": 0.84,
        "box_mode": "none",
        "props": (),
        "anti_glare": False,
        "light_rig": "raking_studio",
        "note": "Mod 2 V3 Hibrit refs[0]: 520 parça kesimi ve 2.0 mm Eska kenarı net gösteren temiz stüdyo ref.",
    },
    "v3_ref_box": {
        "title": "10 · Mod 2 Stüdyo Tekil A5 Kutu Referansı (#EFECE6)",
        "kind": "ref_box",
        "surface": "limestone_sweep",
        "camera_lens": 65.0,
        "camera_fstop": 5.6,
        "camera_elev_deg": 38.0,
        "camera_azim_deg": -14.0,
        "camera_fill": 0.76,
        "box_mode": "closed_angled",
        "props": (),
        "anti_glare": False,
        "light_rig": "etsy_daylight",
        "note": "Mod 2 V3 Hibrit refs[1]: kompakt A5 mat-beyaz kutu + %50×%54 m8 siyah etiket stüdyo ref.",
    },
    "v3_backside_eska": {
        "title": "11 · Arka Yüz Eska Karton Makrosu (7 Ters Parça + Bal Meşe)",
        "kind": "backside_macro",
        "surface": "honey_oak",
        "camera_lens": 75.0,
        "camera_fstop": 7.1,
        "camera_elev_deg": 36.0,
        "camera_azim_deg": -10.0,
        "camera_fill": 0.80,
        "box_mode": "none",
        "props": (),
        "anti_glare": False,
        "light_rig": "raking_studio",
        "note": "Kurulu köşe + 7 ters dönmüş Eska mavi-gri karton parça arka yüz malzeme kanıtı.",
    },
    "v3_size_comparison_4": {
        "title": "12 · 4 Boyut 1:1 Gerçek Ölçek Kıyas (110 / 252 / 520 / 1014 + 9 cm Kupa)",
        "kind": "size_chart",
        "surface": "limestone_sweep",
        "camera_lens": 55.0,
        "camera_fstop": 8.0,
        "camera_elev_deg": 72.0,
        "camera_azim_deg": 0.0,
        "camera_fill": 0.88,
        "box_mode": "none",
        "props": (),
        "anti_glare": True,
        "light_rig": "etsy_daylight",
        "note": "Etsy Group/Variant Shot: 4 Printify BP 1149 boyutu matematiksel 1:1 metre ölçeğinde + gerçek 9 cm kupa.",
    },
    # --- 14 Master Sahne Takma Adları ("Heirloom Atelier x Editorial") ---
    "01_kapak_traverten_hero": {
        "title": "01 · Traverten Kapak Hero (252 + Kutu + Kurdele)",
        "kind": "board",
        "surface": "travertine",
        "camera_lens": 55.0,
        "camera_fstop": 5.6,
        "camera_elev_deg": 46.0,
        "camera_azim_deg": -6.0,
        "box_mode": "closed_angled",
        "props": ("ribbon",),
        "anti_glare": False,
        "light_rig": "left_window",
    },
    "02_mermer_yasanmis_an": {
        "title": "02 · Carrara Mermeri Yaşanmış An",
        "kind": "board",
        "surface": "carrara_marble",
        "camera_lens": 50.0,
        "camera_fstop": 3.5,
        "camera_elev_deg": 38.0,
        "camera_azim_deg": 12.0,
        "box_mode": "none",
        "props": ("speckled_mug", "linen_napkin"),
        "anti_glare": False,
        "light_rig": "left_window",
    },
    "03_ceviz_aksam_eller": {
        "title": "03 · Koyu Ceviz Akşam (Temiz El Boşluğu)",
        "kind": "board",
        "surface": "dark_walnut",
        "camera_lens": 50.0,
        "camera_fstop": 2.8,
        "camera_elev_deg": 34.0,
        "camera_azim_deg": -8.0,
        "box_mode": "none",
        "props": ("speckled_mug", "back_wall"),
        "anti_glare": False,
        "light_rig": "left_window",
    },
    "04_kutu_ustunde_capraz": {
        "title": "04 · Carrara Mermeri Üstünde Çapraz Kutu (İmza)",
        "kind": "board",
        "surface": "carrara_marble",
        "camera_lens": 56.0,
        "camera_fstop": 5.0,
        "camera_elev_deg": 44.0,
        "camera_azim_deg": -10.0,
        "box_mode": "closed_corner_rest",
        "props": (),
        "anti_glare": False,
        "light_rig": "left_window",
    },
    "06_kutu_acilis_dolu": {
        "title": "06 · Traverten Açık Dolu Kutu",
        "kind": "open_box",
        "surface": "travertine",
        "camera_lens": 55.0,
        "camera_fstop": 4.0,
        "camera_elev_deg": 42.0,
        "camera_azim_deg": -12.0,
        "box_mode": "open_filled",
        "props": ("ribbon",),
        "anti_glare": False,
        "light_rig": "left_window",
    },
    "07_deri_koltuk_yadigar": {
        "title": "07 · Konyak Deri Koltuk & Ceviz Konsol Çerçeve",
        "kind": "wall_frame",
        "surface": "limewash",
        "camera_lens": 50.0,
        "camera_fstop": 4.0,
        "camera_elev_deg": 0.0,
        "camera_azim_deg": 0.0,
        "box_mode": "closed_console",
        "props": ("sideboard_console", "cognac_seat"),
        "anti_glare": True,
        "light_rig": "left_window",
    },
    "08_makro_2mm_kalite": {
        "title": "08 · Carrara Mermeri f/11 2.0 mm Kalite Makrosu",
        "kind": "macro_4x3",
        "surface": "carrara_marble",
        "camera_lens": 95.0,
        "camera_fstop": 11.0,
        "camera_elev_deg": 22.0,
        "camera_azim_deg": -15.0,
        "box_mode": "none",
        "props": (),
        "lift_piece": True,
        "flipped_eska": True,
        "anti_glare": False,
        "light_rig": "raking_studio",
    },
    "12_duvar_tablo_520": {
        "title": "12 · Kireç Sıva Duvar & Yumuşak Kanepe Tablosu",
        "kind": "wall_frame",
        "surface": "limewash",
        "camera_lens": 50.0,
        "camera_fstop": 4.0,
        "camera_elev_deg": 0.0,
        "camera_azim_deg": 0.0,
        "box_mode": "none",
        "props": ("sideboard_console", "soft_cushion", "ceramic_vase"),
        "anti_glare": True,
        "light_rig": "left_window",
    },
    "14_hediye_minimal_studyo": {
        "title": "14 · Kireçtaşı Sweep Minimal Hediye Stüdyo",
        "kind": "board",
        "surface": "limestone_sweep",
        "camera_lens": 60.0,
        "camera_fstop": 5.6,
        "camera_elev_deg": 42.0,
        "camera_azim_deg": -6.0,
        "box_mode": "closed_angled",
        "props": ("ribbon",),
        "anti_glare": False,
        "light_rig": "raking_studio",
    },
}

V3_SCENE_PACKS: dict[str, list[str]] = {
    "v3_starter": ["v3_hero_box", "v3_macro_4x3", "v3_macro_done", "v3_cozy_table", "v3_wall_frame"],
    "v3_seasonal_etsy": ["v3_hero_box", "v3_macro_4x3", "v3_macro_done", "v3_cozy_table", "v3_wall_frame", "v3_open_box"],
    "v3_hybrid_refs": ["v3_studio_ref_pair", "v3_macro_4x3", "v3_flatlay_top", "v3_open_box"],
    "atelier_core": [
        "01_kapak_traverten_hero",
        "04_kutu_ustunde_capraz",
        "06_kutu_acilis_dolu",
        "08_makro_2mm_kalite",
        "12_duvar_tablo_520",
        "14_hediye_minimal_studyo",
    ],
}

# ---------------------------------------------------------------------------
# 4. Hazır FLUX 3 & LTX-2.5 Prompt Blokları (Master Rehber Bölüm 5 & 6)
# ---------------------------------------------------------------------------
PROMPT_TEMPLATES: dict[str, str] = {
    "brand_dna": (
        "Shot on medium-format digital camera, 50mm lens, natural golden late-afternoon window sunlight, "
        "warm organic shadows, rich tactile materials, editorial boutique lifestyle photography for a luxury "
        "keepsake brand, cohesive sunlit heirloom home with warm honey-oak and walnut timber, warm cream "
        "limewash plaster walls, oatmeal linen, chunky cream wool knitwear, and subtle botanical greenery. "
        "Realistic photographic grain, natural color depth, authentic real-world scale."
    ),
    "flux_locked_table": (
        "Transform the scene in <ref_image_0> into an authentic editorial lifestyle photograph, preserving "
        "the exact camera angle, tabletop plane, and placement of every object. A warm matte oiled timber "
        "table fills the foreground with fine wood grain and a completely clear open flat center surface. "
        "Soft golden late-afternoon window light enters from the left, casting long gentle shadows to the "
        "right while the cozy room background falls into creamy natural bokeh. Shot on a 50mm lens at f/2.8, "
        "true-to-life warm editorial tones, subtle natural film grain."
    ),
    "flux_retouch_loose_pieces": (
        "Paint 8 small, classic interlocking 2mm die-cut cardboard jigsaw pieces matching the EXACT same tiny "
        "~1.8-2.0 cm piece scale and thin 2mm profile as the adjacent assembled puzzle in <ref_image_0>. Each "
        "piece has rounded knobs and concave sockets, softly rolled satin printed top shoulders, raw matte "
        "grey-beige fibrous 2mm cardboard cut rims, and carries ONLY a tiny abstract cropped texture fragment "
        "from <ref_image_1> (zero full faces/eyes on a single loose piece). Every piece rests flat and flush "
        "on the wood with ONLY a razor-thin 1-2mm hairline contact shadow."
    ),
    "flux_retouch_blank_card": (
        "Replace the masked area with completely smooth, clean, blank unprinted warm cotton/kraft cardstock "
        "matching the exact paper texture, color tone, and soft diagonal afternoon shadow of <ref_image_0> "
        "— completely blank stationery with clear empty surface."
    ),
    "ltx_cat_b_dolly": (
        "Smooth cinematic slow dolly push-in across a warm dark-walnut dining table inside a sunlit living "
        "room, following the exact camera path of the layout video. Soft warm wisps of steam rise gently from "
        "the ceramic mug in the background, golden fairy lights twinkle softly behind the greenery, and warm "
        "afternoon window light glides naturally across the walnut wood surface while the tabletop scene stays "
        "rich and filmic. Natural soundscape: cozy quiet room ambiance, subtle warm hearth crackle, gentle acoustic guitar."
    ),
    "ltx_locked_table_i2v": (
        "Completely locked-off stationary tripod camera with ZERO zoom, ZERO pan, and ZERO camera drift. "
        "The completed jigsaw puzzle and the compact matte-white gift box stay 100 percent still, crisp, and "
        "completely unaltered in the exact same position from the first frame to the last frame. Only subtle "
        "living atmosphere animates the scene: delicate wisps of warm steam curl slowly upward from the ceramic "
        "mug, gentle golden candlelight shimmers softly, and warm afternoon window sunbeams subtly breathe "
        "across the dark walnut wood. Natural soundscape: warm quiet room ambiance, distant gentle fireplace "
        "warmth, soft acoustic guitar notes."
    ),
}


def resolve_puzzle_spec(
    blueprint: str = "bp1149",
    pieces: str | int = "252",
    orientation: str = "auto",
) -> dict[str, Any]:
    """Blueprint + parça sayısı + yön için doğrulanmış fiziksel ölçüleri (metre & px) döndürür."""
    bp_key = str(blueprint or "bp1149").strip().lower()
    if bp_key not in BLUEPRINTS:
        raise ValueError(f"bilinmeyen puzzle blueprint: {blueprint!r} (geçerliler: {', '.join(BLUEPRINTS)})")
    bp = BLUEPRINTS[bp_key]

    p_raw = str(pieces or "252").strip()
    p_key = LEGACY_PIECE_ALIASES.get((bp_key, p_raw), p_raw)
    if p_key not in bp["sizes"]:
        raise ValueError(f"{bp_key} için geçersiz parça sayısı: {pieces!r} (geçerliler: {', '.join(bp['sizes'])})")
    sz = bp["sizes"][p_key]

    orient = str(orientation or "auto").strip().lower()
    if orient == "auto":
        orient = bp["default_orientation"]
    if orient not in bp["orientations"]:
        orient = bp["default_orientation"]

    pw_m, ph_m = sz["portrait_m"]
    pw_in, ph_in = sz["portrait_in"]
    p_cols, p_rows = sz["portrait_grid"]
    pr_w, pr_h = sz["print_px_300dpi"]
    sdf_w, sdf_h = sz["sdf_px"]

    if orient == "landscape":
        width_m, height_m = ph_m, pw_m
        width_in, height_in = ph_in, pw_in
        cols, rows = p_rows, p_cols
        print_w, print_h = pr_h, pr_w
        sdf_px = (sdf_h, sdf_w)
        box_m = PRINTIFY_BOX_SPEC["landscape_m"]
    else:
        width_m, height_m = pw_m, ph_m
        width_in, height_in = pw_in, ph_in
        cols, rows = p_cols, p_rows
        print_w, print_h = pr_w, pr_h
        sdf_px = (sdf_w, sdf_h)
        box_m = PRINTIFY_BOX_SPEC["portrait_m"]

    corner_r = min(width_m, height_m) * float(bp["corner_radius_ratio"])
    return {
        "blueprint": bp_key,
        "blueprint_name": bp["name"],
        "material": bp["material"],
        "pieces": sz["pieces"],
        "piece_key": p_key,
        "label": sz["label"],
        "orientation": orient,
        "width_m": round(width_m, 4),
        "height_m": round(height_m, 4),
        "width_cm": round(width_m * 100.0, 1),
        "height_cm": round(height_m * 100.0, 1),
        "width_in": width_in,
        "height_in": height_in,
        "thickness_m": float(bp["thickness_m"]),
        "thickness_mm": round(float(bp["thickness_m"]) * 1000.0, 2),
        "cols": cols,
        "rows": rows,
        "corner_radius_m": round(corner_r, 5),
        "print_px_300dpi": (print_w, print_h),
        "sdf_px": sdf_px,
        "scale_anchor": sz["scale_anchor"],
        "box_type": bp["box_type"],
        "box_m": box_m,
        "honesty_surface": bp["honesty_surface"],
    }


def list_blueprints_summary() -> dict[str, Any]:
    """MCP / REST API / UI için tüm doğrulanmış blueprint ve V3 sahne paketi kataloğu."""
    return {
        "blueprints": BLUEPRINTS,
        "printify_box": PRINTIFY_BOX_SPEC,
        "scene_packs": V3_SCENE_PACKS,
        "scenes": {k: {"title": v["title"], "kind": v["kind"], "surface": v["surface"], "note": v.get("note", "")}
                   for k, v in V3_SCENES.items()},
        "prompt_templates": PROMPT_TEMPLATES,
    }
