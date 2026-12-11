"""Claude icin yerel MCP sunucusu (stdio): projelere dogrulamali, sinirli erisim.

  studio mcp --workspace <klasor>        # ya da: python -m studio.mcp_server --workspace <klasor>

Bilerek YOK: Colab uretim/render baslatma. Colab oturumu kullanicinin kredisini harcar; onu yalniz kullanici,
programdaki onay penceresinden baslatir. Claude burada yalniz icerik, varlik, sahne ve yerel paket hazirlar.

Protokol: satir basina bir JSON-RPC 2.0 mesaji (MCP stdio tasimasi). Yalniz stdlib.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from importlib import resources
from pathlib import Path
from typing import Any, Callable, Optional

from . import __version__ as VERSION
from . import click_to_ad, clip_chain, cloud_api, director, edit as edit_mod, etsy_export, etsy_prep, feedback, history, local_blender, miniapps, optimizer, overlay_gen, puzzle_specs, scene_builder, smart_mask, soul_id, staging, system_audit, voiceover
from .adapters import infinitetalk, qwen_edit
from . import settings as settings_mod
from .catalog import ADAPTERS, PHOTO_ADAPTERS
from .colab import ColabError
from .library import CATEGORY_META, AssetLibrary, LibraryError
from .project import PROJECT_FILE, SCENE_DIR, Project, ProjectError, load_project
from .server import ApiError, Workspace, model_info, photo_info
from .ui_names import safe_name

SERVER_NAME = "colab-video-studio"
PROTOCOL = "2024-11-05"


def rules_text() -> str:
    text = resources.files("studio").joinpath("claude/SKILL.md").read_text(encoding="utf-8")
    if text.startswith("---"):                      # skill on-bilgisini at
        text = text.split("---", 2)[2].lstrip()
    return text


def _obj(props: dict, required: list[str]) -> dict:
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


S = {"type": "string"}
PROJECT = {"type": "string", "description": "Proje adı (klasör adı)"}

TOOLS: list[dict] = [
    {"name": "get_rules", "description": "Çalışma kuralları, proje yapısı, prompt yazım rehberi ve modellerin güncel kısıtları. Her işin başında çağır.",
     "inputSchema": _obj({}, [])},
    {"name": "list_projects", "description": "Çalışma alanındaki projeleri listeler (model, boyut, shot ve klip sayısı).",
     "inputSchema": _obj({}, [])},
    {"name": "get_project", "description": "Bir projenin tamamı: project.json, shot durumları (güncel / üretilecek / girdi eksik), mevcut dosyalar, Blender sahneleri ve kapanmamış kullanıcı notları.",
     "inputSchema": _obj({"project": PROJECT}, ["project"])},
    {"name": "create_project", "description": "Yeni, boş bir proje açar. Boyutlar modelin katına uymalı (get_rules). 'components' ile projede kullanılacak yan modelleri önceden seç (get_rules → models[].components; yalnız ready olanlar).",
     "inputSchema": _obj({"project": PROJECT, "model": {"type": "string", "enum": list(ADAPTERS + PHOTO_ADAPTERS), "description": "Video modeli; yalnız fotoğraf üretilecekse fotoğraf modeli (flux3_klein veya flux2_dev): o projede shot olmaz"},
                          "width": {"type": "integer"}, "height": {"type": "integer"},
                          "components": {"type": "array", "items": {"type": "string"}, "description": "Yan model kimlikleri; verilmezse hazır olanların hepsi kullanılabilir"}},
                         ["project", "model", "width", "height"])},
    {"name": "setup_project", "description": "TEK SEFERDE atomik proje kurulumu/güncellemesi: dosyaları (assets) kopyalar, tüm render/fotoğraf/shot kayıtlarını tek çağrıda doğrulayıp yazar ve mevcut çıktıları (05_outputs) korur. Çoklu çağrı yerine bunu tercih et; dönüşte doğrudan hazirlik raporu (ready, warnings, errors) gelir.",
     "inputSchema": _obj({"project": PROJECT,
                          "spec": {"type": "object", "description": "Tam project.json nesnesi (model, width, height, defaults?, components?, notes?, renders?, photos?, shots?, auto_qc?, post?, edit?)"},
                          "assets": {"type": "array", "items": {"type": "object"}, "description": "Kopyalanacak yerel dosyalar: [{kind: keyframes|references|control|scenes, source_path, filename?}]"},
                          "update": {"type": "boolean", "description": "Varsa mevcut projeyi çıktıları koruyarak güncelle (varsayılan true)"}},
                         ["project", "spec"])},
    {"name": "check_project", "description": "Üretim öncesi tam hazırlık ve prompt kalite denetimi: eksik dosyaları, şema hatalarını ve kalite uyarılarını (kilitli fotoğrafta ürün tarifi, Wan hızlı modda NAG eksikliği vb.) raporlar.",
     "inputSchema": _obj({"project": PROJECT}, ["project"])},
    {"name": "update_shot", "description": "Bir shot'ı ekler (kimlik yoksa) ya da verilen alanlarını günceller. Yalnız verdiğin alanlar değişir; değeri null olan alan silinir. Kayıt modelin kurallarına göre doğrulanır, geçmezse hiçbir şey yazılmaz. Yeni alanlar: ref_handles (insancıl @etiket haritası, ör. {\"04_assets/references/a.png\": \"@elena\"}, otomatik <Picture N> olarak derlenir), audio, audio_lock (MiniMax-H3 yerel dudak senkronu), audio_caption (Kandinsky 6.0 ses/ortam tarifi), realism_people, upscale_2k (MiniMax-H3 2K veya Kandinsky VSR 2.0 1080p), ref_image_size (match|max). Not: MiniMax-H3 mode='ref' için geçerli preset'ler yalnızca 'full' (20–26 adım), 'anyflow2' (4 adım) ve 'draft' (4 adım); 'fast' yoktur. Kandinsky 6.0 Pro (MIT) 'i2v' ve 't2v' modları ile 'pro_distill' / 'lite_distill' / 'lite_full' / 'pro_full' destekler.",
     "inputSchema": _obj({"project": PROJECT, "shot_id": {"type": "string", "description": "Shot kimliği; yoksa yeni shot oluşur"},
                          "fields": {"type": "object", "description": "Ör. {\"prompt\": \"...\", \"mode\": \"ref\", \"preset\": \"full\", \"ref\": \"04_assets/references/a.png\", \"ref_handles\": {\"04_assets/references/a.png\": \"@elena\"}, \"audio\": \"04_assets/audio/vo.wav\", \"audio_lock\": true, \"length\": 124}"}},
                         ["project", "shot_id", "fields"])},
    {"name": "remove_shot", "description": "Bir shot'ı projeden çıkarır. Üretilmiş klip dosyası diskte kalır.",
     "inputSchema": _obj({"project": PROJECT, "shot_id": S}, ["project", "shot_id"])},
    {"name": "set_render", "description": "Bir Blender render çıktısı ekler (kimlik yoksa) ya da günceller. Alanlar: scene (04_assets/blender_scenes içindeki .blend adı, uzantısız), type (still|animation), pass (beauty|graybox|depth|mask|shadow), frame (still), start/end (animation), fps, samples, camera, camera_preset, protect, resolution (project|scene). Render'ı kullanıcı programdan başlatır.",
     "inputSchema": _obj({"project": PROJECT, "render_id": {"type": "string", "description": "Çıktı kimliği; dosya adı olur"},
                          "fields": {"type": "object"}}, ["project", "render_id", "fields"])},
    {"name": "remove_render", "description": "Bir render çıktısını listeden çıkarır. Render edilmiş dosya diskte kalır.",
     "inputSchema": _obj({"project": PROJECT, "render_id": S}, ["project", "render_id"])},
    {"name": "set_video_render_pack", "description": "Tek bir .blend sahnesinden 4 senkron animasyon geçişi ekler (LTX-2.5 için graybox veya Wan için depth + mask, beauty, opsiyonel shadow), opsiyonel olarak ilk kare kilidi (f1_beauty, f1_mask, f1_shadow) ve 16 3D kamera rig'inden birini uygular.",
     "inputSchema": _obj({"project": PROJECT, "scene": {"type": "string", "description": "04_assets/blender_scenes içindeki .blend adı (uzantısız)"},
                          "protect": {"type": "array", "items": S, "description": "Maske ve gölge geçişinde korunacak nesne/koleksiyon adları (ör. [\"URUN\"])"},
                          "prefix": S, "start": {"type": "integer"}, "end": {"type": "integer"}, "fps": {"type": "integer"},
                          "camera": S, "camera_preset": {"type": "string", "enum": list(director.BLENDER_CAMERA_PRESETS)},
                          "samples": {"type": "integer"}, "include_shadow": {"type": "boolean"},
                          "control_pass": {"type": "string", "enum": ["auto", "graybox", "depth"], "description": "Kontrol videosu geçişi: auto (ltx25->graybox, diğerleri->depth), graybox veya depth"},
                          "include_first_frame": {"type": "boolean", "description": "True ise Kategori B ilk kare kilidi için f1_<prefix>_beauty, f1_<prefix>_mask ve f1_<prefix>_shadow (frame=start) ekler"}},
                         ["project", "scene", "protect"])},
    {"name": "apply_catalog", "description": "Bir ürün kataloğunu (katalog.json içeren klasör) uygular: her ürün için fotoğraf projesi açar ya da günceller; render ve fotoğraf kayıtlarını sahne şablonlarından üretir. Tekrar çalıştırılabilir. 'only' ile yalnız bazı ürünler.",
     "inputSchema": _obj({"path": {"type": "string", "description": "Katalog klasörünün tam yolu"},
                          "only": {"type": "array", "items": {"type": "string"}, "description": "Yalnız bu ürün kimlikleri"}}, ["path"])},
    {"name": "set_photo", "description": "Bir fotoğraf kaydı ekler (kimlik yoksa) ya da günceller: FLUX 3 Klein / FLUX.2 dev için layout (opsiyonel; yoksa T2I), refs (0..9), ref_handles (insancıl @etiket haritası, ör. {\"04_assets/references/urun.png\": \"@urun\"}, otomatik <ref_image_N> olarak derlenir), prompt, boxes, variant (distilled|base), upsample_prompt, seed, megapixels, upscale, lock, restore, overlays.",
     "inputSchema": _obj({"project": PROJECT, "photo_id": {"type": "string", "description": "Fotoğraf kimliği; dosya adı olur"},
                          "fields": {"type": "object"}}, ["project", "photo_id", "fields"])},
    {"name": "remove_photo", "description": "Bir fotoğraf kaydını listeden çıkarır. Üretilmiş kare diskte kalır.",
     "inputSchema": _obj({"project": PROJECT, "photo_id": S}, ["project", "photo_id"])},
    {"name": "update_project", "description": "Proje düzeyi alanları günceller: notes, defaults, width, height, fps, components, auto_qc, post, edit. Boyut değişirse bütün shot'lar yeniden üretilir.",
     "inputSchema": _obj({"project": PROJECT, "fields": {"type": "object"}}, ["project", "fields"])},
    {"name": "configure_pipeline", "description": "Tek tıkla tam otomatik Colab son-işlem ayarlarını (proje düzeyi auto_qc, post, edit ve/veya shot bazlı composite / post) doğrular ve kaydeder.",
     "inputSchema": _obj({"project": PROJECT,
                          "auto_qc": {"type": "boolean"},
                          "post": {"type": "object", "description": "Proje varsayılan post ayarı (deflicker, upscale, target_fps, color_grade, sharpen) veya null"},
                          "edit": {"type": "object", "description": "Otomatik final kurgu ayarı (enabled, transition, transition_s, keep_audio, music, end_card, aspects, fit) veya null"},
                          "shot_id": {"type": "string", "description": "Belirli bir shot için composite / post ayarlanacaksa shot kimliği"},
                          "shot_composite": {"type": "object", "description": "Shot Kategori B ürün kilidi (beauty, mask, shadow?, shadow_strength?, grain?, temporal_smooth?, relight?)"},
                          "shot_post": {"type": "object", "description": "Shot bazlı post-prodüksiyon ayarı"}},
                         ["project"])},
    {"name": "add_asset", "description": "Bu bilgisayardaki bir dosyayı projenin doğru klasörüne kopyalar. kind: keyframes, references, control, scenes, designs, audio. Dönen 'path' değerini shot/photo alanına yaz.",
     "inputSchema": _obj({"project": PROJECT, "kind": {"type": "string", "enum": ["keyframes", "references", "control", "scenes", "designs", "audio"]},
                          "source_path": {"type": "string", "description": "Kaynak dosyanın tam yolu"},
                          "filename": {"type": "string", "description": "Projedeki dosya adı (verilmezse kaynak adı)"}},
                         ["project", "kind", "source_path"])},
    {"name": "list_feedback", "description": "Kullanıcının kliplere düştüğü notlar. status: open, review_requested (senden değerlendirme isteniyor), resolved.",
     "inputSchema": _obj({"project": PROJECT, "shot_id": S, "include_resolved": {"type": "boolean"}}, ["project"])},
    {"name": "resolve_feedback", "description": "Bir notu 'ele alındı' olarak kapatır. resolution: ne değiştirdiğini bir cümleyle yaz. Değişiklik yapmadıysan çağırma.",
     "inputSchema": _obj({"project": PROJECT, "note_id": S, "resolution": S}, ["project", "note_id", "resolution"])},
    # -- Faz 1: Kalici Yerel Varlik Kutuphanesi (Asset Library) ----------------
    {"name": "list_library", "description": "Kalıcı yerel Varlık Kütüphanesindeki (_library) 7 kategorideki (characters, products, environments, props, visual_styles, lighting, camera) varlıkları proje ve kapsam (global/project) filtresiyle listeler/arar.",
     "inputSchema": _obj({"category": {"type": "string", "enum": list(CATEGORY_META.keys())}, "tag": S, "search": S, "project": S, "scope": {"type": "string", "enum": ["all", "global", "project"]}}, [])},
    {"name": "get_library_asset", "description": "Kütüphanedeki tek bir varlığın tüm referanslarını, görsel kimlik çapasını, varyasyonlarını ve koruma ayarlarını döndürür.",
     "inputSchema": _obj({"asset_id": S}, ["asset_id"])},
    {"name": "create_library_asset", "description": "Varlık Kütüphanesinde yeni kalıcı varlık oluşturur (karakter, ürün, ortam, prop, stil, ışık, kamera); scope ('global'|'project') ve associated_projects belirlenebilir.",
     "inputSchema": _obj({"category": {"type": "string", "enum": list(CATEGORY_META.keys())}, "name": S,
                          "description": S, "tags": {"type": "array", "items": S},
                          "scope": {"type": "string", "enum": ["global", "project"]},
                          "associated_projects": {"type": "array", "items": S},
                          "visual_characteristics": {"type": "object"}, "deterministic_protection": {"type": "object"},
                          "soul_identity": {"type": "object"}},
                         ["category", "name"])},
    {"name": "add_library_ref", "description": "Bilgisayardaki bir görsel/video/ses/.blend dosyasını kütüphanedeki bir varlığın yuvasına (slot) ekler.",
     "inputSchema": _obj({"asset_id": S, "source_path": S, "slot": S, "label": S, "notes": S}, ["asset_id", "source_path"])},
    {"name": "project_library_schema", "description": "Belirli bir proje için 7 kategorilik Varlık Sınıflama Şemasını (atanmış proje-özel ve genel marka varlıkları, eksik roller, hazırlık skoru) döndürür.",
     "inputSchema": _obj({"project": PROJECT}, ["project"])},
    {"name": "assign_library_asset", "description": "Kütüphanedeki bir varlığı belirtilen projeye atar (assign=true) veya projeden çıkarır (assign=false).",
     "inputSchema": _obj({"asset_id": S, "project": PROJECT, "assign": {"type": "boolean"}}, ["asset_id", "project"])},
    {"name": "sync_brand_kit_to_library", "description": "Brand Kit projesinde (varsayılan 'library_brand_kit') üretilen FLUX 3 karakter/ortam/prop görsellerini tek hamlede kalıcı _library varlıklarına aktarır.",
     "inputSchema": _obj({"project": S}, [])},
    # -- Faz 2: Gorsel Scene Builder -------------------------------------------
    {"name": "scene_builder_meta", "description": "Scene Builder 8 rol yuvasını, kamera/hareket ön-ayarlarını, 4 hat modunu (photo_only, multi_engine, direct_ref, direct_control) ve model referans bütçelerini döndürür.",
     "inputSchema": _obj({}, [])},
    {"name": "preview_scene", "description": "Bir SceneSpec tarifini kütüphane varlıklarıyla derleyip oluşacak fotoğraf + video promptlarını ve uyarıları dosyaya yazmadan önizler.",
     "inputSchema": _obj({"project": PROJECT, "spec": {"type": "object"}}, ["project", "spec"])},
    {"name": "apply_scene", "description": "Bir SceneSpec tarifini kütüphane varlıklarından projeye derleyip uygular (referansları kopyalar, Photo ve/veya Shot kayıtlarını oluşturur).",
     "inputSchema": _obj({"project": PROJECT, "spec": {"type": "object"}}, ["project", "spec"])},
    # -- Faz 4: Degismez Uretim Gecmisi (History) ------------------------------
    {"name": "list_history", "description": "Bir shot veya fotoğrafın değişmez üretim sürüm geçmişini listeler.",
     "inputSchema": _obj({"project": PROJECT, "kind": {"type": "string", "enum": ["shot", "photo"]}, "item_id": S},
                         ["project", "kind", "item_id"])},
    {"name": "restore_history", "description": "Bir shot veya fotoğrafı geçmişteki değişmez bir sürüme (run_id) geri yükler.",
     "inputSchema": _obj({"project": PROJECT, "kind": {"type": "string", "enum": ["shot", "photo"]}, "item_id": S, "run_id": S},
                         ["project", "kind", "item_id", "run_id"])},
    # -- Yerel 0 CU Blender / V3 Puzzle / Infografik Katman / Etsy Teslim Paketi -
    {"name": "list_puzzle_blueprints", "description": "Printify BP 1149 / BP 1155 / BP 532 ve PrintKK ahşap yapbozlarının doğrulanmış fiziksel ölçülerini, 2.0 mm kalınlık + A5 kutu standardını, V3 sahne paketlerini ve hazır FLUX/LTX şablonlarını döndürür (0 CU).",
     "inputSchema": _obj({}, [])},
    {"name": "build_puzzle_scene", "description": "Tasarım görselinden yerel Blender 5.3+ (0 CU, Mac METAL) ile V3 (2.0 mm Eska karton, 16-bit SDF, 4×3 makro, A5 Printify kutu) veya klasik 3D puzzle .blend sahneleri üretir ve projeye kaydeder.",
     "inputSchema": _obj({"project": PROJECT, "artwork": {"type": "string", "description": "Tasarım görseli (proje içi yol veya tam dosya yolu)"},
                          "engine": {"type": "string", "enum": ["v3", "v0"], "description": "Varsayılan V3 (gerçek 2.0 mm Eska + SDF + A5 kutu)"},
                          "blueprint": {"type": "string", "enum": list(puzzle_specs.BLUEPRINTS)},
                          "preset": {"type": "string", "description": "Parça sayısı (BP 1149: 110/252/520/1014, BP 1155: 30, BP 532: 30..2000, PrintKK: 300/500/1000)"},
                          "orientation": {"type": "string", "enum": ["auto", "portrait", "landscape"]},
                          "scene_pack": {"type": "string", "enum": list(puzzle_specs.V3_SCENE_PACKS)},
                          "scenes": {"type": "array", "items": S, "description": "Belirli V3 sahne kimlikleri (ör. [\"v3_hero_box\", \"v3_macro_4x3\"])"},
                          "include_box": {"type": "boolean"},
                          "box_label": S, "box_title": S,
                          "cols": {"type": "integer"}, "rows": {"type": "integer"},
                          "only": S,
                          "samples": {"type": "integer"}, "render_local_preview": {"type": "boolean"},
                          "register_renders": {"type": "boolean"}, "register_lock_passes": {"type": "boolean"}},
                         ["project", "artwork"])},
    {"name": "create_box_label", "description": "Printify m8 standardında (1330×1000 RGBA, #141416, radius=32) yuvarlak köşeli mat siyah kutu kapağı etiketi üretir ve 04_assets/references içine kaydeder (0 CU).",
     "inputSchema": _obj({"project": PROJECT, "artwork": S, "title": S, "pieces": {"type": "integer"},
                          "blueprint": {"type": "string", "enum": list(puzzle_specs.BLUEPRINTS)},
                          "label_id": S, "bg_hex": S, "text_color": S},
                         ["project", "artwork"])},
    {"name": "prepare_print_file", "description": "Seçilen Printify/PrintKK Blueprint'ine göre 300 DPI baskı dosyası üretir; Lab L kanalında CLAHE (clipLimit 2.5-4.0, 8×8) ile ölü/düşük kontrastlı alanları açıp parça kontrast raporu verir (0 CU).",
     "inputSchema": _obj({"project": PROJECT, "artwork": S,
                          "blueprint": {"type": "string", "enum": list(puzzle_specs.BLUEPRINTS)},
                          "pieces": S, "orientation": {"type": "string", "enum": ["auto", "portrait", "landscape"]},
                          "apply_clahe": {"type": "boolean"}, "clahe_clip": {"type": "number"}, "out_name": S},
                         ["project", "artwork"])},
    {"name": "etsy_mobile_qc", "description": "Projenin hazır fotoğraflarını gerçek 230 px Etsy mobil arama kartı boyutunda simüle eder, beyaz kenar boşluğu/kontrast/dürüstlük denetimi yapar ve QC iletişim sayfası kaydeder (0 CU).",
     "inputSchema": _obj({"project": PROJECT, "photo_id": S, "image_path": S, "thumb_px": {"type": "integer"}},
                         ["project"])},
    {"name": "preview_render_local", "description": "Bir Blender Render kaydının yerel Blender (Mac METAL) ile 0 CU hızlı düşük çözünürlüklü (16 sample, <=640px) kadraj/maske önizlemesini alır.",
     "inputSchema": _obj({"project": PROJECT, "render_id": S, "samples": {"type": "integer"}, "max_dim": {"type": "integer"}, "frame": {"type": "integer"}},
                         ["project", "render_id"])},
    {"name": "create_overlay", "description": "Parametrik şeffaf PNG Etsy infografik / rozet bindirme katmanı üretir (2× supersampled, 1500px'te >=46px altnot korumalı) ve istenirse bir fotoğrafa bağlar.",
     "inputSchema": _obj({"project": PROJECT, "overlay_id": S,
                          "style": {"type": "string", "enum": ["etsy_badge", "size_bar", "corner_ribbon", "minimal_frame", "how_it_works", "museum_card"]},
                          "title": S, "subtitle": S, "ribbon": S, "badges": {"type": "array", "items": S},
                          "accent": S, "surface": S, "text_color": S,
                          "position": {"type": "string", "enum": ["bottom", "top"]},
                          "attach_photo_id": S},
                         ["project", "overlay_id"])},
    {"name": "export_etsy_pack", "description": "Projenin hazır fotoğraf (4:5 + 1:1 sRGB <=10 MB) ve listing videosunu (<=15 sn) Etsy ilan teslim paketine ve ZIP dosyasına dışa aktarır.",
     "inputSchema": _obj({"project": PROJECT, "include_square": {"type": "boolean"}, "include_video": {"type": "boolean"},
                          "make_zip": {"type": "boolean"}, "max_video_s": {"type": "number"}},
                         ["project"])},
    # -- Faz 1 Sinema Yonetmeni / 2D Sahneleme / Mini-App VFX Sablonlari ------
    {"name": "director_catalog", "description": "Sinema Yönetmeni Kontrol Merkezi kataloğunu döndürür: 6 kamera gövdesi, 7 lens, 5 diyafram, 7 ışık atmosferi, 4 tempo, 20 kamera hareketi, 16 Blender 3D kamera rig'i ve 6 tek-tık sinema stil paketi.",
     "inputSchema": _obj({}, [])},
    {"name": "compose_director_prompt", "description": "Yapılandırılmış Yönetmen profilinden (bundle veya camera_body/lens/aperture/lighting/pacing/motion) sinematik prompt bloğu derler; project + target_id verilirse doğrudan ilgili Photo veya Shot'a uygular.",
     "inputSchema": _obj({"prompt": S, "director": {"type": "object"}, "kind": {"type": "string", "enum": ["video", "photo"]},
                          "project": PROJECT, "target_id": S},
                         ["director"])},
    {"name": "stage_product_2d", "description": "2D Sürükle-Bırak Ürün Sahneleme (0 CU, Blender gerekmez): ürün görselini otomatik dekupe edip seçili arka plana yerleştirir, yönlü gölge + piksel-kilidi maskesi + <obj_1> kutusu üretip projeye FLUX 3 Klein Photo kaydı olarak yazar.",
     "inputSchema": _obj({"project": PROJECT, "product_ref": {"type": "string", "description": "Proje içi ürün görseli yolu"},
                          "photo_id": S, "name": S, "width": {"type": "integer"}, "height": {"type": "integer"},
                          "x": {"type": "number"}, "y": {"type": "number"}, "scale": {"type": "number"},
                          "rotation": {"type": "number"}, "flip_x": {"type": "boolean"},
                          "cutout_mode": {"type": "string", "enum": ["auto", "none", "flood"]},
                          "cutout_tolerance": {"type": "integer"}, "backdrop": S, "backdrop_image": S,
                          "shadow_angle": {"type": "number"}, "shadow_distance": {"type": "number"},
                          "shadow_blur": {"type": "number"}, "shadow_opacity": {"type": "number"},
                          "scene_prompt": S, "product_desc": S, "director": {"type": "object"},
                          "lock_product": {"type": "boolean"}},
                         ["project", "product_ref"])},
    {"name": "list_miniapps", "description": "Yerleşik ve kullanıcı (_workflows/) Mini-App / VFX şablonlarını (Bullet-Time, Crash-Zoom, A/B 3 Hook, 4'lü Işık Seti, 9:16 Outpaint vb.) listeler.",
     "inputSchema": _obj({"category": {"type": "string", "enum": ["all", "vfx", "product", "cinema", "social", "relight"]}}, [])},
    {"name": "apply_miniapp", "description": "Bir Mini-App VFX/Reklam şablonunu doğrulanmış Photo / Shot / 4-pass Render kayıtlarına dönüştürüp projeye ekler (0 CU; Colab üretimi başlatmaz).",
     "inputSchema": _obj({"project": PROJECT, "app_id": S, "inputs": {"type": "object"}}, ["project", "app_id"])},
    # -- Faz 2: Qwen-Image-Edit / Akilli Maskeleme / Soul ID -------------------
    {"name": "qwen_edit_variants", "description": "Tek bir 2D fotoğraftan 3D model olmadan çoklu kamera açısı (left_45, right_45, side_left, side_right, top_down, low_hero, closeup_macro, back_view) veya nöral yeniden aydınlatma (morning_window, golden_hour, dark_luxury, studio_softbox, warm_lamp, overcast_natural) Photo kayıtları oluşturur.",
     "inputSchema": _obj({"project": PROJECT, "source_image": S,
                          "mode": {"type": "string", "enum": ["multi_angle", "relight"]},
                          "presets": {"type": "array", "items": S}, "custom_note": S,
                          "switch_to_qwen": {"type": "boolean"}},
                         ["project", "source_image"])},
    {"name": "smart_mask_photo", "description": "0 CU tek-tık akıllı maskeleme: pozitif (+, label:1) / negatif (-, label:0) tıklama noktalarından kenar-duyarlı jeodezik maske veya mode='subject' ile tek tık özne maskesi üretir ve istenirse PNG olarak kaydeder.",
     "inputSchema": _obj({"project": PROJECT, "source_ref": S,
                          "mode": {"type": "string", "enum": ["points", "subject"]},
                          "points": {"type": "array", "items": {"type": "object"}},
                          "sensitivity": {"type": "integer"}, "tolerance": {"type": "integer"},
                          "feather": {"type": "number"}, "fill_holes": {"type": "boolean"}, "save_as": S},
                         ["project", "source_ref"])},
    {"name": "prepare_soul_turnaround", "description": "Soul ID 4-Açılı Turnaround Sheet: Kütüphanedeki bir karakter/ürün varlığının tek fotoğrafından 4 tutarlı açı (ön, 3/4, yan, yakın) içeren projeyi 0 CU hazırlar.",
     "inputSchema": _obj({"asset_id": S, "project_name": S, "ref_id": S,
                          "model": {"type": "string", "enum": ["flux3_klein", "qwen_edit", "flux2_dev"]},
                          "trigger_word": S},
                         ["asset_id"])},
    {"name": "import_soul_turnaround", "description": "Turnaround Sheet projesinde üretilmiş kareleri (04_assets/keyframes/turn_*.png) kütüphanedeki varlığın ilgili yuvalarına aktarır.",
     "inputSchema": _obj({"asset_id": S, "project_name": S}, ["asset_id"])},
    {"name": "prepare_soul_lora_kit", "description": "Colab A100 Soul ID LoRA Eğitim Kiti (0 CU): kütüphane varlığının görsellerinden trigger_word altyazılı dataset, ai-toolkit YAML ve run_colab_lora.py hazırlar.",
     "inputSchema": _obj({"asset_id": S, "trigger_word": S,
                          "target": {"type": "string", "enum": ["flux3_klein", "flux2_dev", "qwen_edit", "wan22", "ltx25"]},
                          "steps": {"type": "integer"}, "rank": {"type": "integer"}, "lr": {"type": "number"}},
                         ["asset_id"])},
    {"name": "attach_soul_lora", "description": "Eğitilmiş bir .safetensors Soul ID LoRA dosyasını kütüphane varlığına bağlar (Scene Builder & FLUX 3 / Qwen otomatik kullanır).",
     "inputSchema": _obj({"asset_id": S, "lora_file": S, "trigger_word": S,
                          "strength": {"type": "number"},
                          "target": {"type": "string", "enum": ["flux3_klein", "flux2_dev", "qwen_edit", "wan22", "ltx25"]}},
                         ["asset_id", "lora_file"])},
    {"name": "synthesize_voiceover", "description": "0 CU yerel TTS (Chatterbox Multilingual v3 resmi Türkçe klonlama, Qwen3-TTS MLX EN/10-dil, Breeze-TTS-2, VoiceStudio, edge-tts veya macOS say) ile proje için dış ses / sunucu sesi üretip 04_assets/audio/ altına kaydeder.",
     "inputSchema": _obj({"project": PROJECT, "text": S, "output_id": S, "voice": S,
                          "lang": {"type": "string", "enum": ["tr", "en", "auto"]}, "rate": {"type": ["integer", "string"]},
                          "engine": {"type": "string", "enum": ["auto", "chatterbox", "qwen3_tts", "breeze_tts", "voicestudio", "macos_say", "edge_tts"]},
                          "sample_rate": {"type": "integer", "enum": [16000, 48000]},
                          "speed": {"type": "number"}, "num_step": {"type": "integer"},
                          "guidance_scale": {"type": "number"}, "instruct": S, "description": S,
                          "model": S, "ref_audio": S, "ref_text": S, "duration": {"type": "number"}, "seed": {"type": "integer"},
                          "denoise": {"type": "boolean"}, "preprocess_prompt": {"type": "boolean"}},
                         ["project", "text"])},
    {"name": "convert_voice", "description": "0 CU yerel Seed-VC v2/v1 Speech-to-Speech ses dönüştürme: gerçek insan konuşma kaydının (source_audio) oyunculuğunu ve Türkçe telaffuzunu %100 koruyarak hedef ses örneğine (target_audio) dönüştürür ve 04_assets/audio/ altına kaydeder.",
     "inputSchema": _obj({"project": PROJECT, "source_audio": S, "target_audio": S, "output_id": S,
                          "version": {"type": "string", "enum": ["v2", "v1"]},
                          "convert_style": {"type": "boolean"},
                          "diffusion_steps": {"type": "integer"}, "semi_tone_shift": {"type": "integer"},
                          "auto_f0_adjust": {"type": "boolean"}, "f0_condition": {"type": "boolean"},
                          "sample_rate": {"type": "integer", "enum": [16000, 48000]}},
                         ["project", "source_audio", "target_audio"])},
    {"name": "apply_room_acoustics", "description": "0 CU yerel Fiziksel Mekân Akustiği V2 (Gerçek MIT Ölçülmüş Oda IR + ASMR Nefes Sönümleme + Kafa Hareketi + Stereo iPhone Video AGC): kuru stüdyo/TTS sesini 0-sample dudak senkronuyla gerçek bir oturma odası, aydınlık salon, yatak odası, mutfak, ofis, kafe, araç içi veya açık hava kaydına dönüştürür.",
     "inputSchema": _obj({"project": PROJECT, "source_audio": S,
                          "preset": {"type": "string", "description": "living_room_phone | living_room_sunlit | bedroom_cozy | kitchen_bright | office_desk | cafe_ambient | car_interior | outdoor_street | custom:<dosya.wav>"},
                          "distance": {"type": "string", "enum": ["close", "arm", "room"]},
                          "mic_profile": {"type": "string", "enum": ["iphone_video", "camera_shotgun", "natural_room"]},
                          "room_amount": {"type": "number"}, "add_room_tone": {"type": "boolean"},
                          "tame_breaths": {"type": "boolean"}, "head_motion": {"type": "boolean"},
                          "stereo": {"type": "boolean"},
                          "output_id": S, "sample_rate": {"type": "integer", "enum": [16000, 48000]}},
                         ["project", "source_audio"])},
    {"name": "add_video_foley", "description": "0 CU yerel MMAudio v2 Video→Ses foley motoru: üretilmiş MP4 videoyu izleyerek senkron ortam ve foley sesleri (karton, masa dokunuşu, oda havası) üretir ve konuşmayla dengeli karıştırır.",
     "inputSchema": _obj({"project": PROJECT, "video_path": S, "prompt": S, "negative_prompt": S,
                          "foley_volume": {"type": "number"}, "mix_into_video": {"type": "boolean"}, "output_id": S},
                         ["project", "video_path"])},
    {"name": "render_edit", "description": "0 CU yerel FFmpeg kurgu: projeyi Etsy (4:5/1:1, sessiz, <=15 sn) ve/veya Sosyal (9:16, dış ses + müzik ducking + altyazı) hedeflerine göre birleştirir.",
     "inputSchema": _obj({"project": PROJECT, "options": {"type": "object"}}, ["project"])},
    {"name": "create_talking_avatar", "description": "InfiniteTalk UGC Konuşan Avatar shot'ı hazırlar (0 CU): portre + ses dosyası (veya doğrudan metinden 0 CU TTS sentezi) ile 30 sn'ye kadar dudak senkronlu shot kurar.",
     "inputSchema": _obj({"project": PROJECT, "portrait_ref": S, "audio_ref": S, "speech_text": S,
                          "voice": S, "lang": {"type": "string", "enum": ["tr", "en"]}, "prompt": S,
                          "shot_id": S, "name": S, "director": {"type": "object"}, "switch_model": {"type": "boolean"}},
                         ["project", "portrait_ref"])},
    {"name": "extend_video_shot", "description": "15-30 sn kesintisiz klip zincirleme (0 CU): mevcut bir shot'ın üretilmiş klibinden tam son kareyi (ffmpeg) çıkarıp yönetmen optiğini koruyarak zincirli devam shot'ı ekler.",
     "inputSchema": _obj({"project": PROJECT, "shot_id": S, "prompt": S, "duration_s": {"type": "number"},
                          "new_shot_id": S, "name": S, "inherit_director": {"type": "boolean"}},
                         ["project", "shot_id"])},
    {"name": "stitch_video_chain", "description": "0 CU yerel ffmpeg ile 2 veya daha fazla zincirlenmiş (veya seçili) üretilmiş klibi tek kesintisiz 15-30 sn master MP4 dosyasında birleştirir.",
     "inputSchema": _obj({"project": PROJECT, "shot_ids": {"type": "array", "items": S},
                          "output_name": S, "crossfade_s": {"type": "number"}},
                         ["project", "shot_ids"])},
    {"name": "preview_ad_campaign", "description": "Click-to-Ad & Script-to-Storyboard (0 CU): ürün adı, açıklama veya Etsy/Shopify URL'sinden 3 A/B Hook + 4 sahnelik yönetmen storyboard'u ve dış ses metni önizler.",
     "inputSchema": _obj({"product_name": S, "description": S, "url": S,
                          "goal": {"type": "string", "enum": ["etsy_listing_15s", "reels_viral_hook_15s", "ugc_talking_ad_20s", "luxury_brand_20s"]},
                          "aspect": {"type": "string", "enum": ["9:16", "4:5", "1:1", "16:9"]},
                          "lang": {"type": "string", "enum": ["tr", "en"]},
                          "product_image": S, "avatar_image": S, "brand_name": S, "price_tag": S},
                         [])},
    {"name": "apply_ad_campaign", "description": "preview_ad_campaign ile oluşturulan reklam storyboard'unu seçili Hook, isteğe bağlı 0 CU ses sentezi, Etsy rozeti, SeedVR2 4K ayarı ve AutoEdit ile projeye uygular.",
     "inputSchema": _obj({"project": PROJECT, "campaign": {"type": "object"},
                          "selected_hook": {"type": "string", "enum": ["hook_a", "hook_b", "hook_c"]},
                          "product_image": S, "avatar_image": S, "synthesize_vo": {"type": "boolean"},
                          "voice": S, "create_overlay": {"type": "boolean"}, "enable_auto_edit": {"type": "boolean"},
                          "seedvr2_4k": {"type": "boolean"}, "replace_existing": {"type": "boolean"}},
                         ["project", "campaign"])},
    {"name": "list_cloud_engines", "description": "BYOK Frontier Bulut API kataloğunu (Kling 4.0, Kling 3.0 Pro/4K, Google Veo 3.1, OpenAI Sora 2, Nano Banana Pro, FLUX Kontext Pro), USD maliyet tahminlerini ve hangi sağlayıcıların bağlı olduğunu listeler (anahtar sızdırmaz).",
     "inputSchema": _obj({}, [])},
    {"name": "assign_cloud_engine", "description": "Hibrit zaman çizelgesi (0 maliyet): projedeki tek bir shot veya fotoğrafa BYOK Bulut API motoru atar (veya engine=null ile Colab GPU'ya geri alır). Üretimi yine kullanıcı arayüzden onaylayarak başlatır.",
     "inputSchema": _obj({"project": PROJECT,
                          "kind": {"type": "string", "enum": ["video", "photo"]},
                          "target_id": S,
                          "engine": {"type": "string", "description": "CLOUD_MODELS kimliği (boş = Colab GPU varsayılanı)"}},
                         ["project", "kind", "target_id"])},
    {"name": "get_optimization_profile", "description": "Kayıpsız (Zero-Degradation) optimizasyon motorunun aktif profilini, tüm 11 üretim motoru için etkin hızlandırıcıları ve GPU CU/saat matrisini döndürür (0 maliyet).",
     "inputSchema": _obj({}, [])},
    {"name": "advise_hardware", "description": "Belirli bir iş türü, model ve toplu adet için üretim kalitesinden ödün vermeden en ekonomik ve en hızlı Colab GPU'sunu önerir (0 maliyet).",
     "inputSchema": _obj({"kind": {"type": "string", "enum": ["video", "photo", "render", "media", "seedvr2", "sam2", "lora"]},
                          "model": S,
                          "item_count": {"type": "integer"}},
                         ["kind"])},
    {"name": "audit_system", "description": "Stüdyonun tüm 8 katmanını (adaptörler, graf kuru-testleri, uzak işçiler, kayıpsız optimizasyon, 16 Mini-App, 16 3D rig, BYOK bulut, MCP ve yerel çalışma ortamı) 0 CU maliyetle denetler.",
     "inputSchema": _obj({}, [])},
    {"name": "estimate_plan", "description": "0 CU / 0 disk yazımı ile üretim öncesi aşama, tahmini süre ve kredi (CU) planını döndürür. Hiçbir GPU/Colab işi BAŞLATMAZ; kullanıcıya onay öncesi özet sunmak için çağır.",
     "inputSchema": _obj({"project": PROJECT,
                          "kind": {"type": "string", "enum": ["pipeline", "generate", "photo", "render", "media"],
                                   "description": "Varsayılan 'pipeline'"},
                          "shots": {"type": "array", "items": S, "description": "Yalnız belirli shot kimlikleri (opsiyonel)"},
                          "photos": {"type": "array", "items": S, "description": "Yalnız belirli fotoğraf kimlikleri (opsiyonel)"},
                          "gpu": {"type": "string", "description": "Hedef GPU (ör. A100, L4, T4; opsiyonel)"}},
                         ["project"])},
]


class Tools:
    def __init__(self, workspace: Workspace, library_dir: Optional[str | Path] = None):
        self.ws = workspace
        self._explicit_library_dir = Path(library_dir).expanduser().resolve() if library_dir else None
        self._library: Optional[AssetLibrary] = None

    @property
    def library(self) -> AssetLibrary:
        cfg = self._explicit_library_dir
        if cfg is None:
            raw = settings_mod.load().get("library_dir")
            cfg = Path(raw).expanduser().resolve() if raw else (self.ws.root / "_library").resolve()
        if self._library is None or self._library.root != cfg:
            self._library = AssetLibrary(cfg)
        return self._library

    def get_rules(self) -> dict:
        return {"rules": rules_text(), "models": [model_info(n) for n in ADAPTERS],
                "photo_model": photo_info(), "photo_models": [photo_info(n) for n in PHOTO_ADAPTERS],
                "workspace": str(self.ws.root), "library_root": str(self.library.root)}

    def list_projects(self) -> dict:
        return {"projects": [self.ws.summary(n) for n in self.ws.names()]}

    def get_project(self, project: str) -> dict:
        d = self.ws.detail(project)
        d["notes"] = [n for n in d["notes"] if n["status"] != "resolved"]
        if d.get("model"):                           # kurallar get_rules'ta; burada yalniz kimlik yeter
            d["model"] = {k: d["model"][k] for k in ("id", "display_name", "audio", "modes", "presets", "constraints")}
        return d

    def create_project(self, project: str, model: str, width: int, height: int, components: Optional[list] = None) -> dict:
        d = self.ws.create(project, model, int(width), int(height), components=components)
        return {"created": d["name"], "dir": d["dir"]}

    def setup_project(self, project: str, spec: dict, assets: Optional[list] = None, update: bool = True) -> dict:
        return self.ws.setup_project(project, spec, assets=assets, update=bool(update))

    def check_project(self, project: str) -> dict:
        return self.ws.check_ready(project)

    def update_shot(self, project: str, shot_id: str, fields: dict) -> dict:
        return self.ws.update_shot(project, shot_id, fields)

    def remove_shot(self, project: str, shot_id: str) -> dict:
        return self.ws.remove_shot(project, shot_id)

    def update_project(self, project: str, fields: dict) -> dict:
        return self.ws.update_project(project, fields)

    def set_render(self, project: str, render_id: str, fields: dict) -> dict:
        return self.ws.update_render(project, render_id, fields)

    def remove_render(self, project: str, render_id: str) -> dict:
        return self.ws.remove_render(project, render_id)

    def set_video_render_pack(
        self,
        project: str,
        scene: str,
        protect: list[str],
        prefix: Optional[str] = None,
        start: int = 1,
        end: int = 81,
        fps: Optional[int] = None,
        camera: Optional[str] = None,
        camera_preset: Optional[str] = None,
        samples: int = 48,
        include_shadow: bool = True,
        control_pass: str = "auto",
        include_first_frame: bool = False,
    ) -> dict:
        pdir = self.ws.dir(project)
        pf = pdir / PROJECT_FILE
        if not pf.is_file():
            raise ApiError(404, "project.json yok")
        if not (pdir / SCENE_DIR / f"{scene}.blend").is_file():
            raise ApiError(404, f"Blender sahnesi bulunamadi: {scene}")
        clean_protect = [str(x).strip() for x in (protect or []) if str(x).strip()]
        if not clean_protect:
            raise ApiError(400, "en az bir korunacak nesne adi ('protect') gerekli")
        raw = json.loads(pf.read_text(encoding="utf-8"))
        cpass = str(control_pass or "auto").strip().lower()
        if cpass == "auto":
            cpass = "graybox" if raw.get("model") == "ltx25" else "depth"
        if cpass not in ("graybox", "depth"):
            raise ApiError(400, f"gecersiz control_pass: {control_pass!r} (auto|graybox|depth)")
        pref = re.sub(r"[^A-Za-z0-9_\-]+", "_", str(prefix or scene)).strip("_")[:32] or "pack"
        cp = None if (not camera_preset or camera_preset == "scene") else camera_preset
        common: dict[str, Any] = {"scene": scene, "type": "animation", "start": int(start), "end": int(end)}
        if fps:
            common["fps"] = int(fps)
        if camera:
            common["camera"] = camera
        if cp:
            common["camera_preset"] = cp
        pack = [
            {**common, "id": f"{pref}_{cpass}", "pass": cpass, "samples": 32 if cpass == "graybox" else 4},
            {**common, "id": f"{pref}_mask", "pass": "mask", "samples": 8, "protect": clean_protect},
            {**common, "id": f"{pref}_beauty", "pass": "beauty", "samples": max(8, min(512, int(samples)))},
        ]
        if include_shadow:
            pack.append({**common, "id": f"{pref}_shadow", "pass": "shadow", "samples": 24, "protect": clean_protect})
        if include_first_frame:
            f1_common: dict[str, Any] = {"scene": scene, "type": "still", "frame": int(start)}
            if camera:
                f1_common["camera"] = camera
            pack.append({**f1_common, "id": f"f1_{pref}_beauty", "pass": "beauty", "samples": max(32, min(512, int(samples)))})
            pack.append({**f1_common, "id": f"f1_{pref}_blank", "pass": "beauty", "samples": max(32, min(512, int(samples))), "hide": clean_protect})
            pack.append({**f1_common, "id": f"f1_{pref}_mask", "pass": "mask", "samples": 8, "protect": clean_protect})
            if include_shadow:
                pack.append({**f1_common, "id": f"f1_{pref}_shadow", "pass": "shadow", "samples": 32, "protect": clean_protect})
        new_ids = {r["id"] for r in pack}
        raw["renders"] = [r for r in (raw.get("renders") or []) if not (isinstance(r, dict) and r.get("id") in new_ids)] + pack
        Project.model_validate(raw)
        tmp = pf.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(pf)
        return {"added": [r["id"] for r in pack], "renders": pack}

    def apply_catalog(self, path: str, only: Optional[list] = None) -> dict:
        return self.ws.apply_catalog(path, only)

    def set_photo(self, project: str, photo_id: str, fields: dict) -> dict:
        return self.ws.update_photo(project, photo_id, fields)

    def remove_photo(self, project: str, photo_id: str) -> dict:
        return self.ws.remove_photo(project, photo_id)

    def configure_pipeline(
        self,
        project: str,
        auto_qc: Optional[bool] = None,
        post: Optional[dict] = None,
        edit: Optional[dict] = None,
        shot_id: Optional[str] = None,
        shot_composite: Optional[dict] = None,
        shot_post: Optional[dict] = None,
    ) -> dict:
        pdir = self.ws.dir(project)
        pf = pdir / PROJECT_FILE
        raw = json.loads(pf.read_text(encoding="utf-8"))
        if auto_qc is not None:
            raw["auto_qc"] = bool(auto_qc)
        if post is not None:
            raw["post"] = post
        if edit is not None:
            raw["edit"] = edit
        if shot_id:
            shots = list(raw.get("shots") or [])
            target = next((s for s in shots if isinstance(s, dict) and s.get("id") == shot_id), None)
            if target is None:
                raise ApiError(404, f"shot bulunamadi: {shot_id}")
            if shot_composite is not None:
                target["composite"] = shot_composite
            if shot_post is not None:
                target["post"] = shot_post
            raw["shots"] = shots
        proj = Project.model_validate(raw)
        tmp = pf.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(pf)
        return {
            "project": proj.project,
            "auto_qc": proj.auto_qc,
            "post": proj.post.model_dump() if proj.post else None,
            "edit": proj.edit.model_dump() if proj.edit else None,
            "shot_updated": shot_id,
        }

    def add_asset(self, project: str, kind: str, source_path: str, filename: str | None = None) -> dict:
        src = Path(source_path)
        return self.ws.add_asset_from_path(project, kind, source_path, safe_name(filename or src.name))

    def list_feedback(self, project: str, shot_id: str | None = None, include_resolved: bool = False) -> dict:
        notes = feedback.load(self.ws.dir(project))
        return {"notes": [n for n in notes if (include_resolved or n["status"] != "resolved")
                          and (not shot_id or n["shot"] == shot_id)]}

    def resolve_feedback(self, project: str, note_id: str, resolution: str) -> dict:
        return {"note": feedback.update(self.ws.dir(project), note_id, status="resolved", resolution=resolution)}

    # -- Faz 1: Asset Library --------------------------------------------------
    def list_library(
        self,
        category: Optional[str] = None,
        tag: Optional[str] = None,
        search: Optional[str] = None,
        project: Optional[str] = None,
        scope: Optional[str] = None,
    ) -> dict:
        return self.library.list_assets(category=category, tag=tag, q=search, project=project, scope=scope)

    def get_library_asset(self, asset_id: str) -> dict:
        return self.library.get_asset(asset_id)

    def create_library_asset(
        self,
        category: str,
        name: str,
        description: str = "",
        tags: Optional[list[str]] = None,
        scope: Optional[str] = None,
        associated_projects: Optional[list[str]] = None,
        visual_characteristics: Optional[dict] = None,
        deterministic_protection: Optional[dict] = None,
        soul_identity: Optional[dict] = None,
    ) -> dict:
        return self.library.create_asset(
            category,
            name,
            description=description,
            tags=tags,
            scope=scope,
            associated_projects=associated_projects,
            visual_characteristics=visual_characteristics,
            deterministic_protection=deterministic_protection,
            soul_identity=soul_identity,
        )

    def add_library_ref(
        self,
        asset_id: str,
        source_path: str,
        slot: str = "other",
        label: str = "",
        notes: str = "",
    ) -> dict:
        src = Path(source_path).expanduser().resolve()
        if not src.is_file():
            raise ProjectError(f"kaynak dosya bulunamadi: {source_path}")
        cap = " — ".join(x for x in (label.strip(), notes.strip()) if x)
        return self.library.add_reference_from_path(asset_id, src, slot=slot, caption=cap)

    def project_library_schema(self, project: str) -> dict:
        self.ws.dir(project)
        return self.library.project_schema(project)

    def assign_library_asset(self, asset_id: str, project: str, assign: bool = True) -> dict:
        self.ws.dir(project)
        asset = self.library.assign_project(asset_id, project, assign=assign)
        return {"asset": asset, "schema": self.library.project_schema(project)}

    def sync_brand_kit_to_library(self, project: str = "library_brand_kit") -> dict:
        pdir = self.ws.dir(project)
        return self.library.sync_brand_kit_from_project(pdir, project)

    # -- Faz 2: Scene Builder --------------------------------------------------
    def scene_builder_meta(self) -> dict:
        return scene_builder.builder_meta()

    def preview_scene(self, project: str, spec: dict) -> dict:
        self.ws.dir(project)
        parsed = scene_builder.SceneSpec.model_validate(spec)
        return scene_builder.compile_scene(parsed, self.library)

    def apply_scene(self, project: str, spec: dict) -> dict:
        pdir = self.ws.dir(project)
        parsed = scene_builder.SceneSpec.model_validate(spec)
        return scene_builder.apply_scene_to_project(parsed, self.library, pdir, project)

    # -- Faz 4: History --------------------------------------------------------
    def list_history(self, project: str, kind: str, item_id: str) -> dict:
        pdir = self.ws.dir(project)
        if kind == "photo":
            return {"history": history.list_photo_history(pdir, item_id)}
        return {"history": history.list_shot_history(pdir, item_id)}

    def restore_history(self, project: str, kind: str, item_id: str, run_id: str) -> dict:
        pdir = self.ws.dir(project)
        if kind == "photo":
            return history.restore_photo_history(pdir, item_id, run_id)
        return history.restore_shot_history(pdir, item_id, run_id)

    # -- Yerel 0 CU Blender / V3 Puzzle / Overlay / Etsy -----------------------
    def list_puzzle_blueprints(self) -> dict:
        return puzzle_specs.list_blueprints_summary()

    def build_puzzle_scene(
        self,
        project: str,
        artwork: str,
        preset: str = "252",
        cols: Optional[int] = None,
        rows: Optional[int] = None,
        only: Optional[str] = None,
        samples: int = 48,
        render_local_preview: bool = False,
        register_renders: bool = True,
        engine: str = "v3",
        blueprint: Optional[str] = None,
        orientation: str = "auto",
        scene_pack: Optional[str] = None,
        scenes: Optional[list[str]] = None,
        include_box: bool = True,
        box_label: Optional[str] = None,
        box_title: Optional[str] = None,
        register_lock_passes: bool = True,
    ) -> dict:
        # Klasik v0 sahne adi (s1_hero_first vb.) verildiyse geriye donuk v0 kullan
        eff_engine = "v0" if (only in local_blender.ALL_STATES and engine != "v3" or (only in local_blender.ALL_STATES and not blueprint and not scene_pack)) else engine
        return local_blender.build_puzzle_scenes(
            self.ws.dir(project),
            artwork,
            preset=preset,
            cols=cols,
            rows=rows,
            only=only,
            samples=samples,
            render_local_preview=render_local_preview,
            register_renders=register_renders,
            engine=eff_engine,
            blueprint=blueprint,
            orientation=orientation,
            scene_pack=scene_pack,
            scenes=scenes,
            include_box=include_box,
            box_label=box_label,
            box_title=box_title,
            register_lock_passes=register_lock_passes,
        )

    def create_box_label(
        self,
        project: str,
        artwork: str,
        title: Optional[str] = None,
        pieces: Optional[int] = None,
        blueprint: str = "bp1149",
        label_id: str = "kutu_etiket",
        bg_hex: str = "#141416",
        text_color: str = "#FAF6EF",
    ) -> dict:
        return etsy_prep.create_box_label(
            self.ws.dir(project),
            artwork,
            title=title,
            pieces=pieces,
            blueprint=blueprint,
            label_id=label_id,
            bg_hex=bg_hex,
            text_color=text_color,
        )

    def prepare_print_file(
        self,
        project: str,
        artwork: str,
        blueprint: str = "bp1149",
        pieces: str = "252",
        orientation: str = "auto",
        apply_clahe: bool = True,
        clahe_clip: float = 3.0,
        out_name: Optional[str] = None,
    ) -> dict:
        return etsy_prep.prepare_print_file(
            self.ws.dir(project),
            artwork,
            blueprint=blueprint,
            pieces=pieces,
            orientation=orientation,
            apply_clahe=apply_clahe,
            clahe_clip=clahe_clip,
            out_name=out_name,
        )

    def etsy_mobile_qc(
        self,
        project: str,
        photo_id: Optional[str] = None,
        image_path: Optional[str] = None,
        thumb_px: int = 230,
    ) -> dict:
        return etsy_prep.etsy_mobile_qc(
            self.ws.dir(project),
            photo_id=photo_id,
            image_path=image_path,
            thumb_px=thumb_px,
        )

    def preview_render_local(
        self,
        project: str,
        render_id: str,
        samples: int = 16,
        max_dim: int = 640,
        frame: Optional[int] = None,
    ) -> dict:
        return local_blender.preview_render_local(
            self.ws.dir(project),
            render_id,
            samples=samples,
            max_dim=max_dim,
            frame=frame,
        )

    def create_overlay(
        self,
        project: str,
        overlay_id: str,
        style: str = "etsy_badge",
        title: str = "",
        subtitle: str = "",
        ribbon: str = "",
        badges: Optional[list[str]] = None,
        accent: str = "#0A84FF",
        surface: str = "#111114",
        text_color: str = "#F5F5F7",
        position: str = "bottom",
        attach_photo_id: Optional[str] = None,
    ) -> dict:
        return overlay_gen.create_project_overlay(
            self.ws.dir(project),
            overlay_id,
            style=style,
            title=title,
            subtitle=subtitle,
            ribbon=ribbon,
            badges=badges,
            accent=accent,
            surface=surface,
            text_color=text_color,
            position=position,
            attach_photo_id=attach_photo_id,
        )

    def export_etsy_pack(
        self,
        project: str,
        include_square: bool = True,
        include_video: bool = True,
        make_zip: bool = True,
        max_video_s: float = 15.0,
    ) -> dict:
        return etsy_export.export_etsy_pack(
            self.ws.dir(project),
            include_square=include_square,
            include_video=include_video,
            make_zip=make_zip,
            max_video_s=max_video_s,
        )

    def director_catalog(self) -> dict:
        return director.director_catalog()

    def compose_director_prompt(
        self,
        director: dict,
        prompt: str = "",
        kind: str = "video",
        project: Optional[str] = None,
        target_id: Optional[str] = None,
    ) -> dict:
        from . import director as director_mod

        k = "photo" if kind == "photo" else "video"
        cfg = director_mod.normalize_director(director)
        out_prompt = director_mod.apply_director_prompt(prompt, cfg, kind=k)
        applied = False
        if project and target_id:
            if k == "photo":
                cur = self.ws.detail(project)
                existing = next((p for p in (cur.get("project") or {}).get("photos", []) if p["id"] == target_id), None)
                base_p = prompt or (existing.get("prompt", "") if existing else "")
                out_prompt = director_mod.apply_director_prompt(base_p, cfg, kind="photo")
                self.ws.set_photo(project, target_id, {"prompt": out_prompt, "director": cfg})
            else:
                cur = self.ws.detail(project)
                existing = next((s for s in (cur.get("project") or {}).get("shots", []) if s["id"] == target_id), None)
                base_p = prompt or (existing.get("prompt", "") if existing else "")
                out_prompt = director_mod.apply_director_prompt(base_p, cfg, kind="video")
                self.ws.update_shot(project, target_id, {"prompt": out_prompt, "director": cfg})
            applied = True
        return {
            "director": cfg,
            "clause": director_mod.compose_director_clause(cfg, kind=k),
            "prompt": out_prompt,
            "blender_preset": director_mod.blender_preset_for_motion(cfg.get("motion")),
            "applied": applied,
        }

    def stage_product_2d(self, project: str, product_ref: str, **kwargs) -> dict:
        return staging.stage_product_2d(self.ws.dir(project), product_ref=product_ref, **kwargs)

    def list_miniapps(self, category: Optional[str] = None) -> dict:
        return {
            "categories": miniapps.MINIAPP_CATEGORIES,
            "apps": miniapps.list_miniapps(self.ws.root, category=category),
            "custom_dir": str((self.ws.root / "_workflows").resolve()),
        }

    def apply_miniapp(self, project: str, app_id: str, inputs: Optional[dict] = None) -> dict:
        return miniapps.apply_miniapp(self.ws.dir(project), app_id, inputs=inputs or {}, workspace_dir=self.ws.root)

    def qwen_edit_variants(
        self,
        project: str,
        source_image: str,
        mode: str = "multi_angle",
        presets: Optional[list] = None,
        custom_note: str = "",
        switch_to_qwen: bool = False,
    ) -> dict:
        return qwen_edit.create_edit_variants(
            self.ws.dir(project),
            source_image=source_image,
            mode=mode,
            presets=presets,
            custom_note=custom_note,
            switch_to_qwen=switch_to_qwen,
        )

    def smart_mask_photo(
        self,
        project: str,
        source_ref: str,
        mode: str = "points",
        points: Optional[list] = None,
        sensitivity: int = 50,
        tolerance: int = 36,
        feather: float = 1.0,
        fill_holes: bool = True,
        save_as: Optional[str] = None,
    ) -> dict:
        res = smart_mask.smart_segment_photo(
            self.ws.dir(project),
            source_ref,
            mode=mode,
            points=points or [],
            sensitivity=sensitivity,
            tolerance=tolerance,
            feather=feather,
            fill_holes=fill_holes,
            save_as=save_as,
        )
        # MCP yanıtında devasa base64 data URL'ini şişirmeden meta + kayıt yolunu döndür
        return {k: v for k, v in res.items() if k != "mask_data_url"}

    def prepare_soul_turnaround(
        self,
        asset_id: str,
        project_name: Optional[str] = None,
        ref_id: Optional[str] = None,
        model: str = "flux3_klein",
        trigger_word: Optional[str] = None,
    ) -> dict:
        return soul_id.prepare_turnaround_sheet(
            self.library,
            self.ws.root,
            asset_id,
            project_name=project_name,
            ref_id=ref_id,
            model=model,
            trigger_word=trigger_word,
        )

    def import_soul_turnaround(self, asset_id: str, project_name: Optional[str] = None) -> dict:
        return soul_id.import_turnaround_to_library(self.library, self.ws.root, asset_id, project_name=project_name)

    def prepare_soul_lora_kit(
        self,
        asset_id: str,
        trigger_word: Optional[str] = None,
        target: str = "flux3_klein",
        steps: int = 800,
        rank: int = 16,
        lr: float = 1e-4,
    ) -> dict:
        return soul_id.prepare_lora_training_kit(
            self.library,
            asset_id,
            trigger_word=trigger_word,
            target=target,
            steps=steps,
            rank=rank,
            lr=lr,
        )

    def attach_soul_lora(
        self,
        asset_id: str,
        lora_file: str,
        trigger_word: Optional[str] = None,
        strength: float = 0.85,
        target: Optional[str] = None,
    ) -> dict:
        return soul_id.attach_lora_to_asset(
            self.library,
            asset_id,
            lora_file=lora_file,
            trigger_word=trigger_word,
            strength=strength,
            target=target,
        )

    def synthesize_voiceover(
        self,
        project: str,
        text: str,
        output_id: Optional[str] = None,
        voice: Optional[str] = None,
        lang: str = "tr",
        rate: int | str = 180,
        engine: str = "auto",
        sample_rate: int = 16000,
        speed: Optional[float] = None,
        num_step: Optional[int] = None,
        guidance_scale: Optional[float] = None,
        instruct: Optional[str] = None,
        description: Optional[str] = None,
        model: Optional[str] = None,
        ref_audio: Optional[str] = None,
        ref_text: Optional[str] = None,
        duration: Optional[float] = None,
        seed: Optional[int] = None,
        denoise: bool = True,
        preprocess_prompt: bool = True,
    ) -> dict:
        wpm = voiceover.parse_voice_rate(rate, 180)
        cfg = settings_mod.load()
        return voiceover.synthesize_voiceover(
            self.ws.dir(project),
            text,
            output_id=output_id or "voiceover",
            voice=voice,
            lang=lang,
            rate=wpm,
            engine=engine,
            sample_rate=sample_rate,
            voicestudio_url=cfg.get("voicestudio_url"),
            breeze_tts_url=cfg.get("breeze_tts_url"),
            speed=speed,
            num_step=num_step,
            guidance_scale=guidance_scale,
            instruct=instruct,
            description=description,
            model=model,
            ref_audio=ref_audio,
            ref_text=ref_text,
            duration=duration,
            seed=seed,
            denoise=denoise,
            preprocess_prompt=preprocess_prompt,
        )

    def convert_voice(
        self,
        project: str,
        source_audio: str,
        target_audio: str,
        output_id: Optional[str] = None,
        version: str = "v2",
        convert_style: bool = False,
        diffusion_steps: int = 25,
        semi_tone_shift: int = 0,
        auto_f0_adjust: bool = True,
        f0_condition: bool = False,
        sample_rate: int = 48000,
    ) -> dict:
        from . import local_voice_engines as lve
        return lve.convert_voice_seed_vc(
            self.ws.dir(project),
            source_audio,
            target_audio,
            output_id=output_id or "voice_converted",
            version=version,
            convert_style=convert_style,
            diffusion_steps=diffusion_steps,
            semi_tone_shift=semi_tone_shift,
            auto_f0_adjust=auto_f0_adjust,
            f0_condition=f0_condition,
            sample_rate=sample_rate,
        )

    def apply_room_acoustics(
        self,
        project: str,
        source_audio: str,
        preset: str = "living_room_phone",
        distance: str = "arm",
        mic_profile: str = "iphone_video",
        room_amount: Optional[float] = None,
        add_room_tone: bool = True,
        tame_breaths: bool = True,
        head_motion: bool = True,
        stereo: bool = True,
        output_id: Optional[str] = None,
        sample_rate: int = 48000,
    ) -> dict:
        from . import room_acoustics
        return room_acoustics.apply_room_acoustics(
            self.ws.dir(project),
            source_audio,
            preset=preset,
            distance=distance,
            mic_profile=mic_profile,
            room_amount=room_amount,
            add_room_tone=add_room_tone,
            tame_breaths=tame_breaths,
            head_motion=head_motion,
            stereo=stereo,
            output_id=output_id,
            sample_rate=sample_rate,
        )

    def add_video_foley(
        self,
        project: str,
        video_path: str,
        prompt: str = "natural indoor room ambiance, subtle object handling foley",
        negative_prompt: str = "music, singing, speech, voice, loud noise, distortion",
        foley_volume: float = 0.28,
        mix_into_video: bool = True,
        output_id: Optional[str] = None,
    ) -> dict:
        from . import foley_audio
        return foley_audio.generate_video_foley(
            self.ws.dir(project),
            video_path,
            prompt=prompt,
            negative_prompt=negative_prompt,
            foley_volume=foley_volume,
            mix_into_video=mix_into_video,
            output_id=output_id,
        )

    def render_edit(self, project: str, options: Optional[dict] = None) -> dict:
        pdir = self.ws.dir(project)
        proj = load_project(pdir)
        lines: list[str] = []
        rec = edit_mod.edit_project(pdir, proj, options, settings_mod.load().get("brand"), say=lines.append)
        return {"final": rec, "lines": lines}

    def create_talking_avatar(
        self,
        project: str,
        portrait_ref: str,
        audio_ref: Optional[str] = None,
        speech_text: Optional[str] = None,
        voice: Optional[str] = None,
        lang: str = "tr",
        prompt: str = "",
        shot_id: Optional[str] = None,
        name: Optional[str] = None,
        director: Optional[dict] = None,
        switch_model: bool = True,
    ) -> dict:
        return infinitetalk.create_talking_avatar_shot(
            self.ws.dir(project),
            avatar_image=portrait_ref,
            audio_ref=audio_ref,
            script=speech_text or "",
            voice=voice,
            lang=lang,
            shot_id=shot_id,
            name=name,
            action_prompt=prompt,
            director=director,
            switch_to_infinitetalk=switch_model,
        )

    def extend_video_shot(
        self,
        project: str,
        shot_id: str,
        prompt: Optional[str] = None,
        duration_s: Optional[float] = None,
        new_shot_id: Optional[str] = None,
        name: Optional[str] = None,
        inherit_director: bool = True,
    ) -> dict:
        return clip_chain.extend_shot_from_clip(
            self.ws.dir(project),
            shot_id,
            continuation_prompt=prompt or "",
            duration_s=float(duration_s) if duration_s is not None else 5.0,
            new_shot_id=new_shot_id,
        )

    def stitch_video_chain(
        self,
        project: str,
        shot_ids: list[str],
        output_name: Optional[str] = None,
        crossfade_s: float = 0.0,
    ) -> dict:
        return clip_chain.stitch_chained_shots(
            self.ws.dir(project),
            shot_ids,
            output_name=output_name or "chained_master.mp4",
        )

    def preview_ad_campaign(
        self,
        product_name: str = "",
        description: str = "",
        url: Optional[str] = None,
        goal: str = "etsy_listing_15s",
        aspect: Optional[str] = None,
        lang: str = "tr",
        product_image: Optional[str] = None,
        avatar_image: Optional[str] = None,
        brand_name: str = "",
        price_tag: str = "",
    ) -> dict:
        return click_to_ad.preview_campaign(
            product_name=product_name,
            description=description,
            url=url,
            goal=goal,
            aspect=aspect,
            lang=lang,
            product_image=product_image,
            avatar_image=avatar_image,
            brand_name=brand_name,
            price_tag=price_tag,
        )

    def apply_ad_campaign(
        self,
        project: str,
        campaign: dict,
        selected_hook: str = "hook_a",
        product_image: Optional[str] = None,
        avatar_image: Optional[str] = None,
        synthesize_vo: bool = False,
        voice: Optional[str] = None,
        create_overlay: bool = True,
        enable_auto_edit: bool = True,
        seedvr2_4k: bool = False,
        replace_existing: bool = False,
    ) -> dict:
        return click_to_ad.apply_campaign(
            self.ws.dir(project),
            campaign,
            selected_hook=selected_hook,
            product_image=product_image,
            avatar_image=avatar_image,
            synthesize_vo=synthesize_vo,
            voice=voice,
            create_overlay=create_overlay,
            enable_auto_edit=enable_auto_edit,
            seedvr2_4k=seedvr2_4k,
            replace_existing=replace_existing,
        )

    def list_cloud_engines(self) -> dict:
        return cloud_api.CloudVault().catalog()

    def assign_cloud_engine(
        self,
        project: str,
        kind: str,
        target_id: str,
        engine: Optional[str] = None,
    ) -> dict:
        return cloud_api.assign_cloud_engine(
            self.ws.dir(project),
            kind=kind,
            target_id=target_id,
            engine=engine,
        )

    def get_optimization_profile(self) -> dict:
        opt = optimizer.normalize_optimization(settings_mod.load().get("optimization"))
        return {
            "optimization": opt,
            "modes": optimizer.MODE_META,
            "engines": optimizer.engine_matrix(opt),
            "gpu_tiers": optimizer.GPU_TIERS,
        }

    def advise_hardware(
        self,
        kind: str,
        model: Optional[str] = None,
        item_count: int = 1,
    ) -> dict:
        opt = optimizer.normalize_optimization(settings_mod.load().get("optimization"))
        return optimizer.hardware_advisor(kind=kind, model=model, item_count=item_count, opt=opt)

    def audit_system(self) -> dict:
        return system_audit.run_system_audit()

    def estimate_plan(
        self,
        project: str,
        kind: str = "pipeline",
        shots: Optional[list[str]] = None,
        photos: Optional[list[str]] = None,
        gpu: Optional[str] = None,
    ) -> dict:
        from .server import App, build_run_plan

        body: dict[str, Any] = {"kind": kind}
        if shots:
            body["shots"] = list(shots)
        if photos:
            body["photos"] = list(photos)
        if gpu:
            body["gpu"] = gpu
        return build_run_plan(App(self.ws.root), [project], body)


def call_tool(tools: Tools, name: str, args: dict) -> tuple[bool, Any]:
    """(basarili mi, sonuc). Hatalar istisna degil, arac sonucu olarak doner (Claude duzeltebilsin)."""
    fn: Callable | None = getattr(tools, name, None) if any(t["name"] == name for t in TOOLS) else None
    if fn is None:
        return False, {"error": f"bilinmeyen araç: {name}"}
    try:
        return True, fn(**(args or {}))
    except ApiError as e:
        return False, {"error": e.message, "details": e.details}
    except (ProjectError, ColabError, LibraryError, ValueError) as e:
        return False, {"error": str(e)}
    except TypeError as e:
        return False, {"error": f"geçersiz argüman: {e}"}


def handle(tools: Tools, msg: dict) -> dict | None:
    """Tek JSON-RPC mesajini isler; bildirimlerde None doner."""
    mid, method, params = msg.get("id"), msg.get("method"), msg.get("params") or {}
    if method is None or mid is None:                # yanit ya da bildirim (notifications/initialized vb.)
        return None

    def ok(result: dict) -> dict:
        return {"jsonrpc": "2.0", "id": mid, "result": result}

    if method == "initialize":
        return ok({"protocolVersion": params.get("protocolVersion") or PROTOCOL, "capabilities": {"tools": {}},
                   "serverInfo": {"name": SERVER_NAME, "version": VERSION},
                   "instructions": "Colab Video Studio projelerine içerik hazırlama araçları. Önce get_rules çağır. Colab üretimi başlatılamaz; onu kullanıcı programdan başlatır."})
    if method == "ping":
        return ok({})
    if method == "tools/list":
        return ok({"tools": TOOLS})
    if method == "tools/call":
        success, result = call_tool(tools, params.get("name", ""), params.get("arguments") or {})
        return ok({"content": [{"type": "text", "text": json.dumps(result, ensure_ascii=False, indent=1)}], "isError": not success})
    if method in ("resources/list", "prompts/list"):
        return ok({"resources": []} if method == "resources/list" else {"prompts": []})
    return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"yöntem yok: {method}"}}


def run(workspace: str | Path, stdin=None, stdout=None) -> None:
    stdin = stdin or sys.stdin
    stdout = stdout or sys.stdout
    for stream in (stdin, stdout):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    tools = Tools(Workspace(workspace))
    for line in stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            reply: dict | None = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "geçersiz JSON"}}
        else:
            try:
                reply = handle(tools, msg) if isinstance(msg, dict) else None
            except Exception as e:  # noqa: BLE001 - sunucu dusmemeli
                reply = {"jsonrpc": "2.0", "id": msg.get("id") if isinstance(msg, dict) else None,
                         "error": {"code": -32603, "message": f"sunucu hatası: {e!r}"}}
        if reply is not None:
            stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
            stdout.flush()


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="studio-mcp")
    p.add_argument("--workspace", default="projects")
    a = p.parse_args(argv)
    run(a.workspace)
    return 0


if __name__ == "__main__":
    sys.exit(main())
