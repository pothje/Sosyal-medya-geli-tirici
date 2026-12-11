"""Gorsel Sahne Olusturucu (Scene Builder) ve Model-Farkindalikli Prompt Derleyici.

Kalici AssetLibrary'den secilen 8 rol yuvasini (Ana Karakter, Ek Karakterler, Ana Urun,
Ikincil Nesneler, Ortam, Gorsel Stil, Isik, Kamera) alir ve hem:
  - Cok-motorlu hibrit hat (`multi_engine`: FLUX 3 Klein Stage-1 + secili video motoru Stage-2)
  - Dogrudan tek-motor referans (`direct_ref`: MiniMax H3 coklu <Picture 1..9> veya Wan VACE Apache-2.0)
  - Blender kontrol + referans (`direct_control`: ControlNet / VACE / Fun Control / IC-LoRA)
icin deterministik, yeniden uretilebilir proje tanimlarina derler.
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

from .adapters import base as adapter_base
from .adapters.minimax_h3 import DEFAULT_SOUND
from .catalog import ADAPTERS, get_adapter
from .library import AssetLibrary, LibraryError, slugify_text
from .project import PROJECT_FILE, Project, ProjectError, load_project, photo_target

PipelineMode = Literal["photo_only", "multi_engine", "direct_ref", "direct_control"]
MotionIntensity = Literal["subtle", "medium", "dynamic"]

ROLE_META: dict[str, dict] = {
    "main_character": {
        "label": "Ana Karakter",
        "category": "characters",
        "directive": "Main character. Preserve facial identity, hairstyle, clothing, and body proportions.",
    },
    "extra_character": {
        "label": "Ek Karakter",
        "category": "characters",
        "directive": "Supporting character. Preserve facial identity, outfit, and natural interaction.",
    },
    "main_product": {
        "label": "Ana Ürün",
        "category": "products",
        "directive": "Main puzzle product. Preserve the original artwork, exact colors, printed details, box design, and physical proportions.",
    },
    "secondary_object": {
        "label": "İkincil Nesne / Prop",
        "category": "props",
        "directive": "Secondary tabletop object/prop. Preserve shape, material, and realistic scale.",
    },
    "environment": {
        "label": "Ortam / Mekân",
        "category": "environments",
        "directive": "Environment reference. Recreate the room layout, table surface, furniture, and decorative atmosphere.",
    },
    "visual_style": {
        "label": "Görsel Stil",
        "category": "visual_styles",
        "directive": "Visual style reference. Match the color grading, cinematic lens look, and natural film texture.",
    },
    "lighting": {
        "label": "Işık Referansı",
        "category": "lighting",
        "directive": "Lighting reference. Reproduce the light direction, color temperature, shadow softness, and mood.",
    },
    "camera": {
        "label": "Kamera & Kompozisyon",
        "category": "camera",
        "directive": "Camera composition reference. Match framing, angle, and depth of field.",
    },
}

CAMERA_PRESETS: dict[str, dict] = {
    "static": {"label": "Sabit Tripod", "prompt": "Locked-off stationary tripod camera keeping the framing rock-steady from first frame to last."},
    "slow_push_in": {"label": "Yavaş Yaklaşma (Dolly-In)", "prompt": "Slow, smooth cinematic dolly push-in toward the puzzle on the table."},
    "slow_pull_out": {"label": "Yavaş Uzaklaşma (Reveal)", "prompt": "Gentle cinematic pull-back revealing the puzzle, box, and warm room around it."},
    "orbit_left": {"label": "Sola Yumuşak Yörünge", "prompt": "Slow subtle arc camera orbit to the left around the tabletop puzzle."},
    "orbit_right": {"label": "Sağa Yumuşak Yörünge", "prompt": "Slow subtle arc camera orbit to the right around the tabletop puzzle."},
    "top_down_glide": {"label": "Üstten Süzülme (Macro)", "prompt": "Smooth overhead floating glide across the interlocking puzzle pieces."},
    "handheld_gentle": {"label": "Hafif Doğal El Kamerası", "prompt": "Organic, ultra-gentle handheld lifestyle camera breathing, natural documentary feel."},
}

TEXT_FIRST_ROLES: frozenset[str] = frozenset({"camera", "lighting", "visual_style"})
MACRO_ONLY_SLOTS: frozenset[str] = frozenset({"macro_only", "pieces", "surface_closeup"})
GRID_SHEET_SLOTS: frozenset[str] = frozenset({
    "turnaround_sheet", "ortho_sheet", "character_sheet", "product_sheet", "location_sheet", "object_sheet",
})
_MACRO_SCENE_RE = re.compile(r"(macro|makro|close[\-\s]?up|yak[ıi]n|2(?:\.0)?\s*mm|kal[ıi]nl[ıi]k|thickness|kenar|edge\s+detail)", re.IGNORECASE)

MOTION_PRESETS: dict[str, dict] = {
    "subtle": {"label": "Sakin (Ürün Dostu)", "prompt": "Subtle, controlled realistic motion keeping printed product details crisp and stable."},
    "medium": {"label": "Doğal Orta Hareket", "prompt": "Natural, fluid everyday motion with realistic hand and ambient movement."},
    "dynamic": {"label": "Dinamik Sinematik", "prompt": "Expressive cinematic motion with lively gesture and atmospheric depth."},
}

MODEL_BUDGETS: dict[str, dict] = {
    "minimax_h3": {"max_refs": 9, "ideal_max": 5, "native_ref": True, "audio": True},
    "kandinsky6": {"max_refs": 1, "ideal_max": 1, "native_ref": False, "audio": True},
    "wan_vace": {"max_refs": 4, "ideal_max": 3, "native_ref": True, "audio": False},
    "wan22": {"max_refs": 1, "ideal_max": 1, "native_ref": False, "audio": False},
    "ltx25": {"max_refs": 4, "ideal_max": 4, "native_ref": True, "audio": True, "ic_lora": "ic_ingredients"},
}

# Cinema Studio 4.0 Dogrulanmis Optik Sozlugu (`freefield/apps/cinema-video/app.json`, MIT):
# Kamera marka/govde adi ("ARRI Alexa 35" vb.) YERINE optik gorunum tarifleri kullanilir -> kadraja kamera cizilmez!
CINEMA_STUDIO_OPTICS: dict[str, list[dict[str, str]]] = {
    "camera_looks": [
        {"id": "8k_digital", "label": "8K Dijital Sinema", "prompt": "the crisp, clean detail of 8K digital cinema"},
        {"id": "full_frame", "label": "Full-Frame Doğal", "prompt": "the full-frame digital cinema look, natural and smooth"},
        {"id": "70mm_film", "label": "70mm Geniş Format Film", "prompt": "the rich detail and fine grain of large-format 70mm film"},
        {"id": "super35", "label": "Super 35 Stüdyo", "prompt": "the polished Super 35 digital studio look"},
        {"id": "16mm_film", "label": "16mm Sıcak Grenli Film", "prompt": "the soft, grainy texture of 16mm film"},
        {"id": "large_format_digital", "label": "Geniş Dinamik Aralık", "prompt": "the smooth, wide-latitude large-format digital look"},
    ],
    "lens_optics": [
        {"id": "modern_sharp", "label": "Modern Keskin", "prompt": "clean, sharp modern rendering"},
        {"id": "extreme_macro", "label": "Ekstrem Makro", "prompt": "extreme macro detail"},
        {"id": "warm_cinematic", "label": "Sıcak Sinematik", "prompt": "warm-toned cinematic rendering"},
        {"id": "anamorphic", "label": "Anamorfik Oval Bokeh", "prompt": "subtle anamorphic oval bokeh and horizontal flares"},
        {"id": "vintage_70s", "label": "1970'ler Vintage Cam", "prompt": "the warm, slightly soft rendering of 1970s cinema glass"},
        {"id": "halation", "label": "Parlama Halesi (Halation)", "prompt": "a halation glow around the highlights"},
        {"id": "tilt_shift", "label": "Tilt-Shift Seçici Odak", "prompt": "tilt-shift selective focus"},
        {"id": "clinical_sharp", "label": "Ultra Keskin Katalog", "prompt": "ultra-sharp clinical detail"},
    ],
    "apertures": [
        {"id": "f1_4", "label": "f/1.4 Sığ Alan Derinliği", "prompt": "aperture f/1.4, shallow depth of field, creamy bokeh"},
        {"id": "f4", "label": "f/4 Dengeli Odak", "prompt": "aperture f/4, balanced depth of field"},
        {"id": "f11", "label": "f/11 Derin Netlik", "prompt": "aperture f/11, deep focus clarity, sharp foreground to background"},
    ],
    "lighting_setups": [
        {"id": "side_window", "label": "Yandan Tek Pencere Gün Işığı", "prompt": "soft daylight from a single window at the side"},
        {"id": "practical_lamps", "label": "Yalnız Sahnedeki Lambalar", "prompt": "lit only by practical lamps visible in the scene"},
        {"id": "cross_soft", "label": "Çift Karşılıklı Yumuşak Işık", "prompt": "two soft lights crossing from opposite sides"},
        {"id": "rim_backlight", "label": "Arkadan Rim Işığı & Hare", "prompt": "a strong light behind the subject, a glowing rim and flare"},
        {"id": "low_key", "label": "Low-Key Dramatik Gölge", "prompt": "low-key lighting, mostly shadow, one small key light"},
        {"id": "overhead_hard", "label": "Tepeden Sert Işık", "prompt": "a hard light falling from straight above"},
        {"id": "silhouette", "label": "Parlak Fonda Siluet", "prompt": "the subject in silhouette against a bright background"},
    ],
}

# Resmi Higgsfield 13 Etsy / Marketplace Kart & A+ Sablonu (`higgsfield-ai/skills`, MIT)
MARKETPLACE_CARD_PRESETS: list[dict[str, str]] = [
    {"id": "main_image", "group": "core", "label": "Ana Kapak Görseli", "prompt": "Hero commercial studio product photograph centered with generous clean margin, razor-sharp print and edges, grounded soft contact shadow."},
    {"id": "infographic", "group": "core", "label": "Özellik İnfografiği", "prompt": "Clean editorial product composition with open negative space on left/top for typography callouts, crisp commercial lighting."},
    {"id": "multi_angle", "group": "core", "label": "Çoklu Açı / 3/4", "prompt": "Three-quarter angled tabletop photograph highlighting physical thickness, interlocking laser-cut edges, and packaging box."},
    {"id": "detail_shot", "group": "core", "label": "Makro Doku Detayı", "prompt": "Extreme macro close-up revealing natural wood grain, laser-cut bevel edges, and crisp printed color texture."},
    {"id": "lifestyle", "group": "core", "label": "Yaşam Alanı (Lifestyle)", "prompt": "Warm lived-in tabletop lifestyle photograph bathed in natural side window sunlight with authentic everyday props."},
    {"id": "whats_in_box", "group": "core", "label": "Kutu İçeriği (Flat-Lay)", "prompt": "90-degree top-down flat-lay displaying the open wooden gift box, neatly arranged puzzle pieces, and printed guide sheet."},
    {"id": "aplus_hero_banner", "group": "aplus", "label": "A+ Hero Banner", "prompt": "Wide cinematic 16:9 brand banner with warm atmospheric lighting and clean copy space on one third of the frame."},
    {"id": "aplus_features", "group": "aplus", "label": "A+ Özellik Vurgusu", "prompt": "Structured editorial tabletop layout showcasing precision craftsmanship and vibrant artwork clarity."},
    {"id": "aplus_how_to_use", "group": "aplus", "label": "A+ Nasıl Kullanılır", "prompt": "Natural hands gently placing a shaped wooden puzzle piece into the half-assembled puzzle on a warm walnut table."},
    {"id": "aplus_gift", "group": "aplus", "label": "A+ Hediye Sunumu", "prompt": "Cozy gift-ready presentation beside soft linen cloth and warm morning tea in gentle window light."},
]


class AssetSlotPick(BaseModel):
    model_config = ConfigDict(extra="ignore")
    asset_id: str = Field(min_length=1)
    ref_id: Optional[str] = None      # bos ise varligin varsayilan/ilk gorsel referansi secilir
    extra_ref_ids: list[str] = Field(default_factory=list, max_length=4)  # ayni varliktan ek yuvalar (orn. kutu + baski)
    note: str = Field(default="", max_length=300)


class SceneSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default="sahne_1", pattern=r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,48}$")
    name: str = Field(default="Yeni Sahne", min_length=1, max_length=120)
    pipeline_mode: PipelineMode = "multi_engine"
    target_model: str = "ltx25"
    main_character: Optional[AssetSlotPick] = None
    extra_characters: list[AssetSlotPick] = Field(default_factory=list, max_length=2)
    main_product: Optional[AssetSlotPick] = None
    secondary_objects: list[AssetSlotPick] = Field(default_factory=list, max_length=3)
    environment: Optional[AssetSlotPick] = None
    visual_style: Optional[AssetSlotPick] = None
    lighting: Optional[AssetSlotPick] = None
    camera: Optional[AssetSlotPick] = None
    action_prompt: str = Field(default="", max_length=2500)
    soundscape: str = Field(default="", max_length=500)
    music: str = Field(default="", max_length=300)
    camera_movement: str = "slow_push_in"
    motion_intensity: MotionIntensity = "subtle"
    duration_s: float = Field(default=5.0, ge=1.0, le=15.0)
    preset: Optional[str] = None
    seed: Optional[int] = Field(default=42, ge=0, lt=2**31)
    ref_image_size: Literal["match", "max"] = "match"
    control_video: Optional[str] = None
    mask_video: Optional[str] = None
    layout_image: Optional[str] = None
    layout_asset_id: Optional[str] = None
    layout_ref_id: Optional[str] = None
    photo_variant: Literal["distilled", "base"] = "distilled"
    upsample_prompt: bool = False
    megapixels: Optional[float] = Field(default=None, ge=0.25, le=4.0)
    upscale: Optional[float] = Field(default=None, ge=1.0, le=2.0)
    boxes: list[dict] = Field(default_factory=list, max_length=24)


def builder_meta() -> dict:
    return {
        "roles": ROLE_META,
        "camera_presets": [{"id": k, **v} for k, v in CAMERA_PRESETS.items()],
        "motion_presets": [{"id": k, **v} for k, v in MOTION_PRESETS.items()],
        "model_budgets": MODEL_BUDGETS,
        "cinema_optics": CINEMA_STUDIO_OPTICS,
        "marketplace_cards": MARKETPLACE_CARD_PRESETS,
        "pipeline_modes": [
            {
                "id": "photo_only",
                "label": "Fotoğraf Üret (FLUX 3)",
                "hint": "Kütüphaneden seçtiğin ürün, karakter ve ortamdan (veya sıfır referansla metinden) stüdyo fotoğrafı oluşturur.",
            },
            {
                "id": "multi_engine",
                "label": "Fotoğraf + Video (Önerilen)",
                "hint": "Önce net bir başlangıç fotoğrafı üretir, ardından seçili video motoruyla canlandırır. En tutarlı ve ticari açıdan güvenli yol.",
            },
            {
                "id": "direct_ref",
                "label": "Doğrudan Referans Video",
                "hint": "Görselleri doğrudan video motoruna verir (MiniMax-H3 veya Wan VACE). Farklı modelleri birebir kıyaslamak için.",
            },
            {
                "id": "direct_control",
                "label": "3D Blender Kilitli Video",
                "hint": "Blender 3D kamera hareketini referans görsellerle birleştirerek kilitli ürün videosu üretir.",
            },
        ],
    }


def _ordered_picks(scene: SceneSpec) -> list[tuple[str, AssetSlotPick]]:
    picks: list[tuple[str, AssetSlotPick]] = []
    if scene.main_character:
        picks.append(("main_character", scene.main_character))
    for p in scene.extra_characters:
        picks.append(("extra_character", p))
    if scene.main_product:
        picks.append(("main_product", scene.main_product))
    for p in scene.secondary_objects:
        picks.append(("secondary_object", p))
    if scene.environment:
        picks.append(("environment", scene.environment))
    if scene.visual_style:
        picks.append(("visual_style", scene.visual_style))
    if scene.lighting:
        picks.append(("lighting", scene.lighting))
    if scene.camera:
        picks.append(("camera", scene.camera))
    return picks


_SHEET_SLOTS = GRID_SHEET_SLOTS
_FACE_SLOTS = frozenset({"front", "face_closeup", "three_quarter", "side"})
_SINGLE_VIEW_PRIORITY: dict[str, tuple[str, ...]] = {
    "characters": ("face_closeup", "front", "three_quarter", "full_body", "side", "clothing"),
    "products": ("scale_pair", "hero_view", "artwork", "box", "box_open", "other"),
    "environments": ("wide_establishing", "table_surface", "topdown_surface", "reverse_wall", "schematic_map", "alternate_angle", "other"),
    "props": ("hero_view", "knolling_kit", "top_view", "scale_reference", "material_closeup", "other"),
}


def _lookup_asset(library: AssetLibrary, ref_key: str) -> dict:
    """Varligi kimlik (`chr_001_...`) veya Higgsfield tarzi `@handle` (`@clara`) ile cozer."""
    key = str(ref_key or "").strip()
    if key.startswith("@"):
        target = key.lower()
        for a in library.list_assets()["assets"]:
            extra = (a.get("visual_characteristics") or {}).get("extra") or {}
            handle = str(extra.get("handle") or "").strip().lower()
            if handle and (handle == target or f"@{handle.lstrip('@')}" == target):
                return a
        raise LibraryError(f"@handle ile eşleşen varlık bulunamadı: {key}", 404)
    return library.get_asset(key)


def _build_resolved_item(
    asset: dict,
    role: str,
    chosen: Optional[dict],
    pick_note: str,
    is_extra: bool = False,
) -> dict:
    vc = asset.get("visual_characteristics") or {}
    extra = vc.get("extra") or {}
    handle = str(extra.get("handle") or "").strip()
    soul = asset.get("soul_identity") or {}
    trigger = (soul.get("trigger_word") or "").strip()
    anchor = (vc.get("identity_anchor") or asset.get("description") or "").strip()
    materials = (vc.get("materials") or "").strip()
    palette = [str(c).strip() for c in (vc.get("palette") or []) if str(c).strip()][:6]
    role_info = ROLE_META[role]
    parts = [role_info["directive"]]
    if trigger and trigger.lower() not in anchor.lower():
        parts.append(f"Soul ID trigger: {trigger}.")
    if anchor:
        parts.append(anchor)
    if materials:
        parts.append(f"Materials: {materials}.")
    if chosen and (chosen.get("caption") or "").strip():
        parts.append(f"View: {chosen['caption'].strip()}.")
    if pick_note.strip():
        parts.append(pick_note.strip())

    return {
        "role": role,
        "role_label": role_info["label"],
        "asset_id": asset["id"],
        "asset_name": asset["name"],
        "handle": handle,
        "category": asset["category"],
        "deterministic_protection": asset.get("deterministic_protection") or {"enabled": False},
        "soul_identity": soul,
        "ref_id": chosen["id"] if chosen else None,
        "ref_kind": chosen["kind"] if chosen else None,
        "ref_slot": chosen["slot"] if chosen else None,
        "ref_sha256": (chosen.get("sha256") or "") if chosen else "",
        "ref_caption": (chosen.get("caption") or "").strip() if chosen else "",
        "ref_url": chosen["url"] if chosen else None,
        "ref_file": chosen["file"] if chosen else None,
        "is_extra_ref": is_extra,
        "instruction": " ".join(parts),
        "anchor": anchor,
        "materials": materials,
        "palette": palette,
        "trigger_word": trigger,
        "pick_note": pick_note.strip(),
    }


def _resolve_pick_items(
    library: AssetLibrary,
    role: str,
    pick: AssetSlotPick,
    *,
    prefer_single_view: bool = False,
) -> list[dict]:
    asset = _lookup_asset(library, pick.asset_id)
    refs = [r for r in asset["references"] if r["exists"]]
    img_refs = [r for r in refs if r["kind"] == "image"]
    chosen = None
    if pick.ref_id:
        chosen = next((r for r in refs if r["id"] == pick.ref_id), None)
    if chosen is None and prefer_single_view:
        # FLUX 3 fotograf sahnesinde 3-panel kolaj sizmasini onlemek icin once tekil temiz aciyi sec
        single_imgs = [r for r in img_refs if r.get("slot") not in _SHEET_SLOTS]
        if single_imgs:
            # Varsayilan ref zaten tekil ise onu koru, degilse kategori onceligine gore sec
            def_single = next((r for r in single_imgs if r["id"] == asset.get("default_ref_id")), None)
            if def_single is not None:
                chosen = def_single
            else:
                for slot_pref in _SINGLE_VIEW_PRIORITY.get(asset["category"], ()):
                    chosen = next((r for r in single_imgs if r.get("slot") == slot_pref), None)
                    if chosen is not None:
                        break
                if chosen is None:
                    chosen = single_imgs[0]
    if chosen is None and asset.get("default_ref_id"):
        chosen = next((r for r in img_refs if r["id"] == asset["default_ref_id"]), None)
    if chosen is None and img_refs:
        chosen = img_refs[0]
    if chosen is None and refs:
        chosen = refs[0]

    out = [_build_resolved_item(asset, role, chosen, pick.note, is_extra=False)]
    seen_ids = {chosen["id"]} if chosen else set()
    for extra_rid in pick.extra_ref_ids or []:
        if not extra_rid or extra_rid in seen_ids:
            continue
        extra_ref = next((r for r in refs if r["id"] == extra_rid), None)
        if extra_ref is not None:
            seen_ids.add(extra_ref["id"])
            out.append(_build_resolved_item(asset, role, extra_ref, pick.note, is_extra=True))
    return out


def _photo_clause_for_ref(rm: dict, f_tag: str) -> str:
    """FLUX 3 Klein icin tek-blok dogal fotografik dilde (madde imi / negatif ifade olmadan) referans cumlesi."""
    role = rm["role"]
    handle = (rm.get("handle") or "").strip()
    name = f"{handle} ({rm['asset_name']})" if handle else rm["asset_name"]
    caption = rm.get("ref_caption") or ""
    trigger = rm.get("trigger_word") or ""
    anchor = rm.get("anchor") or ""
    materials = rm.get("materials") or ""
    note = rm.get("pick_note") or ""
    details_bits: list[str] = []
    if trigger and trigger.lower() not in anchor.lower():
        details_bits.append(trigger)
    if caption and caption.lower() not in name.lower():
        details_bits.append(caption)
    if not rm.get("is_extra_ref"):
        if anchor:
            details_bits.append(anchor)
        if materials:
            details_bits.append(materials)
        if note:
            details_bits.append(note)
    details = "; ".join(b.rstrip(".") for b in details_bits if b.strip())
    tail = f" ({details})" if details else ""

    if role == "main_product":
        if rm.get("is_extra_ref"):
            slot_hint = "packaging box detail" if rm.get("ref_slot") == "box" else "product angle detail"
            return f"Match the exact {slot_hint} from {f_tag}{tail}, keeping label typography, proportions, and finish completely faithful."
        return f"Render the exact jigsaw puzzle product from {f_tag} matching {name}{tail}, preserving every printed color, fine die-cut seam, satin surface sheen, and real physical proportion."
    if role in ("main_character", "extra_character"):
        if rm.get("ref_slot") == "full_body":
            return f"Match the headless body proportions, wardrobe cut, sleeves, and footwear of {name} from {f_tag}{tail}."
        if rm.get("ref_slot") == "clothing":
            return f"Match the natural hands, sleeves, and signature jewelry detail of {name} from {f_tag}{tail}."
        return f"Feature {name} from {f_tag}{tail}, maintaining natural facial identity, skin texture, hairstyle, clothing, and authentic relaxed posture."
    if role == "environment":
        if rm.get("ref_slot") == "schematic_map":
            return f"Follow the spatial anchor map and relative object distances defined in {f_tag} for {name}{tail}."
        return f"Place the scene inside the room and tabletop setting of {f_tag} matching {name}{tail}, keeping the surface grain, architectural depth, and warm natural ambiance."
    if role == "secondary_object":
        return f"Style the tabletop with the prop from {f_tag} matching {name}{tail} in true everyday scale and natural surface texture."
    if role == "lighting":
        return f"Follow the light direction, color temperature, and soft shadow falloff of {f_tag} matching {name}{tail}."
    if role == "visual_style":
        return f"Carry the color grading, tonal balance, and subtle film texture of {f_tag} matching {name}{tail}."
    return f"Match the framing, camera elevation, and natural depth of field of {f_tag} matching {name}{tail}."


def _is_macro_ref(item: dict) -> bool:
    if (item.get("ref_slot") or "") in MACRO_ONLY_SLOTS:
        return True
    blob = f"{item.get('ref_file') or ''} {item.get('ref_caption') or ''}".lower()
    return ("macro" in blob) or ("makro" in blob)


def _is_macro_scene(scene: SceneSpec) -> bool:
    if scene.camera_movement == "top_down_glide":
        return True
    return bool(_MACRO_SCENE_RE.search(f"{scene.name} {scene.action_prompt}"))


def _snap_duration_frames(model_id: str, duration_s: float) -> tuple[int, int]:
    if model_id not in ADAPTERS:
        return 121, 24
    m = get_adapter(model_id).MANIFEST
    fps = int(m["constraints"]["fps"])
    raw = max(1, round(duration_s * fps))
    return adapter_base.snap_frames(m, raw), fps


def compile_scene(scene: SceneSpec, library: AssetLibrary) -> dict:
    """Sahne secimlerini hedef modelin gercek mekanizmasina gore onizleme olarak derler (diske yazmaz)."""
    is_photo_mode = scene.pipeline_mode == "photo_only"
    model_id = "flux3_klein" if is_photo_mode else (scene.target_model if scene.target_model in ADAPTERS else "ltx25")
    adapter = get_adapter(model_id)
    manifest = adapter.MANIFEST
    budget = (
        {"max_refs": 10, "ideal_max": 8, "native_ref": True, "audio": False}
        if is_photo_mode
        else MODEL_BUDGETS.get(model_id, {"max_refs": 1, "ideal_max": 1, "native_ref": False, "audio": False})
    )

    resolved: list[dict] = []
    warnings: list[str] = []
    used_asset_ids: set[str] = set()

    # Kutuphaneden duzen (layout) gorseli secildiyse coz
    resolved_layout: Optional[dict] = None
    if not scene.layout_image and scene.layout_asset_id:
        try:
            la = _lookup_asset(library, scene.layout_asset_id)
            used_asset_ids.add(la["id"])
            lrefs = [r for r in la["references"] if r["exists"] and r["kind"] == "image"]
            lchosen = next((r for r in lrefs if r["id"] == scene.layout_ref_id), None) if scene.layout_ref_id else None
            if lchosen is None and la.get("default_ref_id"):
                lchosen = next((r for r in lrefs if r["id"] == la["default_ref_id"]), None)
            if lchosen is None and lrefs:
                lchosen = lrefs[0]
            if lchosen:
                resolved_layout = {
                    "asset_id": la["id"],
                    "asset_name": la["name"],
                    "ref_id": lchosen["id"],
                    "ref_slot": lchosen["slot"],
                    "ref_caption": (lchosen.get("caption") or "").strip(),
                    "ref_url": lchosen["url"],
                }
            else:
                warnings.append(f"Düzen varlığında ({la['name']}) henüz görsel referans yok.")
        except LibraryError as e:
            warnings.append(f"Düzen varlığı bulunamadı ({scene.layout_asset_id}): {e}")

    has_layout = bool(scene.layout_image or resolved_layout)
    prefer_single = scene.pipeline_mode in ("photo_only", "multi_engine") or (
        scene.pipeline_mode == "direct_ref" and model_id == "ltx25"
    )

    for role, pick in _ordered_picks(scene):
        try:
            items = _resolve_pick_items(library, role, pick, prefer_single_view=prefer_single)
            for item in items:
                resolved.append(item)
                used_asset_ids.add(item["asset_id"])
                if not item["ref_id"]:
                    if role in TEXT_FIRST_ROLES and item["anchor"]:
                        pass  # Metin-oncelikli isik/stil/kamera varligi: slot yakmadan metin capasi kullanilir
                    else:
                        warnings.append(f"'{item['asset_name']}' varlığında henüz yüklenmiş referans görsel yok.")
        except LibraryError as e:
            warnings.append(f"Kütüphane varlığı bulunamadı ({pick.asset_id}): {e}")

    # SHA-256 tekillestirme: ayni gorsel birden fazla rolde secildiyse tek gorsel slotu kullan, metin yonu korunsun
    raw_img_items = [it for it in resolved if it["ref_kind"] == "image"]
    img_items: list[dict] = []
    text_directives: list[dict] = [
        it for it in resolved if it["ref_kind"] is None and it["anchor"]
    ]
    seen_sha: dict[str, dict] = {}
    for it in raw_img_items:
        sha = it.get("ref_sha256") or ""
        if sha and sha in seen_sha:
            prev = seen_sha[sha]
            warnings.append(
                f"Tekrarlı görsel tekilleştirildi: '{it['role_label']} ({it['asset_name']})' ile "
                f"'{prev['role_label']} ({prev['asset_name']})' aynı dosyayı paylaşıyor; "
                f"kavram sızıntısını önlemek için tek görsel slotu kullanıldı, metin yönlendirmesi korundu."
            )
            text_directives.append(it)
            continue
        if sha:
            seen_sha[sha] = it
        img_items.append(it)

    vid_items = [it for it in resolved if it["ref_kind"] == "video"]
    aud_items = [it for it in resolved if it["ref_kind"] == "audio"]
    text_only_items = [it for it in resolved if not it["ref_id"] and (it.get("anchor") or it.get("materials"))]

    # Tek Yuz Kurali: ayni karakter icin 2+ yuz iceren referans verilmisse tutarsizlik uyarisi ver
    char_face_counts: dict[str, tuple[str, int]] = {}
    for it in img_items:
        if it["category"] == "characters" and it.get("ref_slot") in _FACE_SLOTS:
            aid = it["asset_id"]
            prev_n = char_face_counts.get(aid, (it["asset_name"], 0))[1]
            char_face_counts[aid] = (it["asset_name"], prev_n + 1)
    for _, (cname, fcnt) in char_face_counts.items():
        if fcnt > 1:
            warnings.append(
                f"Tek Yüz Kuralı ({cname}): aynı karakter için {fcnt} farklı yüz görseli eklendi; yüz ikilemi yaratmamak için "
                "yalnızca 1 yakın yüz referansı + kafasız vücut/kıyafet (full_body) veya arka (back) görseli verin."
            )

    # Lisans ve uyumluluk uyarilari
    lic_warn = (manifest.get("license") or {}).get("warning")
    if lic_warn:
        warnings.append(f"Lisans uyarısı ({manifest['display_name']}): {lic_warn}")

    if scene.pipeline_mode == "direct_ref" and not budget["native_ref"]:
        warnings.append(
            f"{manifest['display_name']} doğrudan referans (mode='ref') desteklemiyor. "
            f"Bunun yerine 'Çok-Motorlu Hibrit (FLUX 3 + {manifest['display_name']})' modunu kullanın veya MiniMax-H3 / Wan VACE seçin."
        )
    if scene.pipeline_mode == "direct_control" and not scene.control_video:
        warnings.append("Blender kontrol modu için bir derinlik / graybox kontrol videosu seçilmelidir.")

    if scene.pipeline_mode in ("photo_only", "multi_engine"):
        max_slots = 9 if has_layout else 10
        ideal_max = 5
    else:
        max_slots, ideal_max = budget["max_refs"], budget["ideal_max"]

    if len(img_items) > max_slots:
        warnings.append(f"Seçilen {len(img_items)} görsel referansı {manifest['display_name']} sınırını ({max_slots}) aşıyor; ilk {max_slots} görsel kullanılacak.")
    elif scene.pipeline_mode in ("photo_only", "multi_engine") and len(img_items) > ideal_max:
        warnings.append(
            f"Dikkat dağılması riski: {len(img_items)} görsel referans seçildi (önerilen tatlı nokta: en fazla {ideal_max} ortogonal referans). "
            f"Işık, stil ve kamera için metin çapası kullanmak daha keskin sonuç verir."
        )
    elif model_id == "minimax_h3" and scene.pipeline_mode != "multi_engine" and len(img_items) > ideal_max:
        warnings.append(f"MiniMax-H3'te {len(img_items)} görsel referansı kimlik ortalamasına yol açabilir (önerilen: en fazla {ideal_max}).")
    elif model_id == "wan_vace" and scene.pipeline_mode != "multi_engine" and len(img_items) > 1:
        warnings.append("Wan VACE tek referans girişi alır: seçili görseller otomatik olarak temiz bir çoklu-referans panosunda (reference board) birleştirilecek.")
    elif model_id == "ltx25" and scene.pipeline_mode == "direct_ref":
        warnings.append("LTX-2.5 IC-LoRA-Ingredients aktif: seçili temiz tekil görseller otomatik olarak saf siyah (#000000), yazısız birleşik referans sayfasında derlenecek (≥121 kare).")

    # Olcek zehirlenmesi & Grid Bleed koruyuculari
    macro_scene = _is_macro_scene(scene)
    for it in img_items[:max_slots]:
        if _is_macro_ref(it) and not macro_scene:
            warnings.append(
                f"Ölçek Zehirlenmesi Riski: '{it['asset_name']}' makro/parça yakın plan referansı geniş sahnede kullanılıyor — "
                f"bu referans masadaki parçaları 3× büyütebilir. Geniş sahnelerde 'scale_pair', 'hero_view' veya 'artwork' slotunu seçin."
            )
        if (it.get("ref_slot") or "") in GRID_SHEET_SLOTS:
            warnings.append(
                f"Grid Bleed Riski: '{it['asset_name']}' ham çok-panelli sheet olarak seçildi — "
                f"ekran bölünmesini önlemek için slice_asset_sheets.py ile kırpılmış tekil açı slotunu ('front', 'three_quarter' vb.) seçin."
            )

    policy_blocks: list[str] = []
    has_protected_product = any(
        it["role"] == "main_product" and (it["deterministic_protection"] or {}).get("enabled")
        for it in resolved
    )
    if has_protected_product and scene.pipeline_mode == "direct_ref":
        r2_msg = (
            "Kategori B (Ürün Koruması · R2): Korumalı ürünlerde doğrudan referans video baskı/yazıyı kaydırabilir. "
            "Etsy uyumluluğu için 'Çok-Motorlu Hibrit (control)' veya Blender + Kategori B kompozitlemesini kullanın."
        )
        warnings.append(r2_msg)
        policy_blocks.append(r2_msg)
    if scene.main_character or scene.extra_characters:
        warnings.append(
            "Kaliforniya SB 1050 (1 Ocak 2027+ · R11): Gerçekçi sentetik insan figürü ABD ilanlarında AI açıklama etiketi gerektirebilir."
        )

    cam_prompt = CAMERA_PRESETS.get(scene.camera_movement, CAMERA_PRESETS["slow_push_in"])["prompt"]
    mot_prompt = MOTION_PRESETS.get(scene.motion_intensity, MOTION_PRESETS["subtle"])["prompt"]
    action = scene.action_prompt.strip() or "Natural editorial daylight photograph of the jigsaw puzzle tabletop scene."

    # 1) Referans haritasini olustur
    ref_map: list[dict] = []
    used_imgs = img_items[:max_slots]
    for idx, it in enumerate(used_imgs, 1):
        if scene.pipeline_mode in ("photo_only", "multi_engine"):
            # Stage-1 FLUX 3 Klein: layout yoksa 1. gorsel <ref_image_0>, layout varsa <ref_image_1..>
            flux_idx = idx if has_layout else (idx - 1)
            tag = f"<ref_image_{flux_idx}>"
        elif model_id == "minimax_h3":
            tag = f"<Picture {idx}>"
        else:
            tag = f"Ref {idx}"
        ref_map.append({**it, "index": idx, "tag": tag})

    # 2) Stage-1 FLUX 3 Klein fotograf istemi (tek-blok dogal fotografik dil; her <ref_image_k> yalniz 1 kez!)
    photo_sentences: list[str] = []
    if has_layout and "<ref_image_0>" not in action:
        photo_sentences.append("Follow the exact spatial layout, camera angle, and relative object scale shown in <ref_image_0>.")
    photo_sentences.append(action if action.endswith((".", "!", "?")) else f"{action}.")
    for rm in ref_map:
        f_tag = rm["tag"] if scene.pipeline_mode in ("photo_only", "multi_engine") else f"<ref_image_{rm['index'] - 1}>"
        if f_tag in action:
            continue
        photo_sentences.append(_photo_clause_for_ref(rm, f_tag))
    # Gorseli olmayan stil/isik/kamera varliklari ile SHA-256 tekillestirilmis metin yonergelerini dogal cumle olarak koru
    seen_td_ids: set[tuple[str, str]] = set()
    for ti in text_directives + text_only_items:
        td_key = (ti.get("asset_id") or "", ti.get("role") or "")
        if td_key in seen_td_ids:
            continue
        seen_td_ids.add(td_key)
        anchor = (ti.get("anchor") or "").strip()
        if anchor:
            clean_a = anchor[0].upper() + anchor[1:] if len(anchor) > 1 else anchor.upper()
            photo_sentences.append(clean_a if clean_a.endswith((".", "!", "?")) else f"{clean_a}.")
    # Soul HEX renk imzasi (visual_style / environment palette doluysa uyumlu renk dengesi ekle)
    hex_palette: list[str] = []
    for it in resolved:
        if it["role"] in ("visual_style", "environment"):
            for hx in it.get("palette") or []:
                if hx not in hex_palette:
                    hex_palette.append(hx)
    if hex_palette:
        photo_sentences.append(f"Harmonize scene color grading gently around the brand color signature ({', '.join(hex_palette[:6])}).")
    if scene.boxes:
        box_tags = ", ".join(f"<obj_{i + 1}> ({b.get('desc', '')})" for i, b in enumerate(scene.boxes))
        photo_sentences.append(f"Anchor spatial placement cleanly within {box_tags}.")
    photo_sentences.append("Captured on a 50mm f/2.8 full-frame camera lens with soft natural window light, grounded contact shadows, subtle film grain, and sharp micro-detail across printed cardboard surfaces.")
    compiled_photo_prompt = " ".join(s.strip() for s in photo_sentences if s.strip())

    # 3) Video istemi (hedef modele gore uyarlanmis; photo_only modunda bos)
    if is_photo_mode:
        frames, fps = 1, 24
        compiled_video_prompt = ""
    else:
        frames, fps = _snap_duration_frames(model_id, scene.duration_s)
        if model_id == "ltx25" and scene.pipeline_mode == "direct_ref":
            # Lightricks LTX-2.5 IC-LoRA-Ingredients resmi egitim kovasi >= 121 kare ve iki bolumlu istem formati
            frames = max(121, frames)
            ref_desc = "; ".join(
                f"{rm['role_label']} ({rm['asset_name']}): {rm['anchor'] or rm['instruction']}"
                for rm in ref_map
            ) or "Clean isolated character, product, prop, and location panels on solid black background."
            gen_parts = [action, cam_prompt, mot_prompt]
            if text_directives:
                td_bits = [td["anchor"] for td in text_directives if td.get("anchor")]
                if td_bits:
                    gen_parts.append(" ".join(td_bits))
            if scene.soundscape.strip():
                gen_parts.append(f"Natural soundscape: {scene.soundscape.strip()}.")
            if scene.music.strip():
                gen_parts.append(f"Music: {scene.music.strip()}.")
            compiled_video_prompt = (
                f"Reference sheet: {ref_desc} / "
                f"Generated video: {' '.join(p.strip() for p in gen_parts if p.strip())}"
            )
        elif model_id == "minimax_h3" and scene.pipeline_mode in ("direct_ref", "direct_control"):
            ref_clauses = []
            for rm in ref_map:
                ref_clauses.append(f"{rm['tag']} ({rm['role_label']}: {rm['asset_name']} — {rm['instruction']})")
            for i, vi in enumerate(vid_items[:3], 1):
                ref_clauses.append(f"<Video {i}> (Motion/visual reference: {vi['asset_name']})")
            for i, ai in enumerate(aud_items[:3], 1):
                ref_clauses.append(f"<Audio {i}> (Audio reference: {ai['asset_name']})")
            body_parts = [f"[Shot 1] {action}", cam_prompt, mot_prompt]
            if ref_clauses:
                body_parts.append("Visual references: " + " | ".join(ref_clauses))
            if text_directives:
                td_bits = [f"{td['role_label']} ({td['asset_name']}): {td['anchor'] or td['instruction']}" for td in text_directives]
                body_parts.append("Style & framing: " + "; ".join(td_bits))
            sound = scene.soundscape.strip() or DEFAULT_SOUND
            music = scene.music.strip() or "N/A"
            compiled_video_prompt = (
                f"integrated_multimodal_description: {' '.join(body_parts)}\n\n"
                f"overall_soundscape: {sound}\n\n"
                f"non_diegetic_music: {music}"
            )
        else:
            # Multi-engine i2v (ilk kare zaten kilitli) veya Wan/LTX/VACE dogal dil istemi
            parts = [action, cam_prompt, mot_prompt]
            if scene.pipeline_mode != "multi_engine" and ref_map:
                desc_bits = [f"{rm['role_label']} ({rm['asset_name']}): {rm['anchor'] or rm['instruction']}" for rm in ref_map]
                parts.append("Scene elements: " + "; ".join(desc_bits))
            elif scene.pipeline_mode == "multi_engine":
                # Kilitli ilk kareden hareket ederken urunun bozulmamasini vurgula
                if has_protected_product:
                    parts.append("Keep the jigsaw puzzle artwork, printed colors, box text, and physical geometry completely locked, flat, and steady throughout the shot.")
            if text_directives:
                td_bits = [td["anchor"] for td in text_directives if td.get("anchor")]
                if td_bits:
                    parts.append(" ".join(td_bits))
            if budget["audio"]:
                if scene.soundscape.strip():
                    parts.append(f"Natural soundscape: {scene.soundscape.strip()}.")
                if scene.music.strip():
                    parts.append(f"Music: {scene.music.strip()}.")
            compiled_video_prompt = " ".join(p.strip() for p in parts if p.strip())

    return {
        "scene": scene.model_dump(mode="json"),
        "target_model": model_id,
        "target_model_name": manifest["display_name"],
        "pipeline_mode": scene.pipeline_mode,
        "frames": frames,
        "fps": fps,
        "actual_seconds": round(frames / fps, 2),
        "slot_budget": {"used": len(used_imgs), "selected": len(img_items), "max": max_slots, "ideal_max": ideal_max},
        "has_protected_product": has_protected_product,
        "resolved_layout": resolved_layout,
        "used_asset_ids": sorted(used_asset_ids),
        "reference_map": ref_map,
        "text_directives": text_directives,
        "video_refs": vid_items[:3],
        "audio_refs": aud_items[:3],
        "soul_lora": next(
            (
                {"lora": (it.get("soul_identity") or {}).get("lora_file"),
                 "strength": float((it.get("soul_identity") or {}).get("lora_strength") or 0.85),
                 "trigger_word": (it.get("soul_identity") or {}).get("trigger_word") or ""}
                for it in resolved
                if (it.get("soul_identity") or {}).get("lora_file")
            ),
            None,
        ),
        "compiled_photo_prompt": compiled_photo_prompt,
        "compiled_video_prompt": compiled_video_prompt,
        "policy_blocks": policy_blocks,
        "warnings": warnings,
    }


def _make_ref_board(image_paths: list[Path], dest: Path, cell_size: int = 768) -> Path:
    """Wan VACE tek-referans kisiti icin coklu gorselleri temiz bir izgarada birlestirir."""
    from PIL import Image, ImageOps

    n = len(image_paths)
    cols = min(2, n) if n <= 4 else math.ceil(math.sqrt(n))
    rows = math.ceil(n / cols)
    pad = 16
    board_w = cols * cell_size + (cols + 1) * pad
    board_h = rows * cell_size + (rows + 1) * pad
    canvas = Image.new("RGB", (board_w, board_h), color=(24, 26, 32))
    for i, p in enumerate(image_paths):
        r, c = divmod(i, cols)
        with Image.open(p) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((cell_size, cell_size), Image.Resampling.LANCZOS)
            ox = pad + c * (cell_size + pad) + (cell_size - im.width) // 2
            oy = pad + r * (cell_size + pad) + (cell_size - im.height) // 2
            canvas.paste(im, (ox, oy))
    dest.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(dest, format="PNG")
    return dest


def apply_scene_to_project(
    scene: SceneSpec,
    library: AssetLibrary,
    project_dir: Path,
    project_name: str,
    switch_project_model: bool = True,
    enforce_protection: bool = False,
) -> dict:
    """Derlenen sahneyi projeye uygular: referanslari kopyalar, Photo ve/veya Shot ekler, project.json'i kaydeder."""
    compiled = compile_scene(scene, library)
    if enforce_protection and compiled.get("policy_blocks"):
        raise ProjectError(compiled["policy_blocks"][0])
    model_id = compiled["target_model"]
    pdir = Path(project_dir)
    proj_path = pdir / PROJECT_FILE
    if not proj_path.is_file():
        raise ProjectError(f"project.json bulunamadi: {project_name}")
    raw = json.loads(proj_path.read_text(encoding="utf-8"))

    # 1) Secili kutuphane referanslarini (ve varsa layout varligini) proje icine kopyala (Colab paketi icin self-contained)
    copied_layout_rel: Optional[str] = scene.layout_image
    rl = compiled.get("resolved_layout")
    if not copied_layout_rel and rl and rl.get("ref_id"):
        lres = library.copy_ref_to_project(rl["asset_id"], rl["ref_id"], pdir, project_name, "04_assets/references")
        copied_layout_rel = lres["path"]

    copied_imgs: list[str] = []
    copied_img_paths: list[Path] = []
    for rm in compiled["reference_map"]:
        if rm["ref_id"]:
            res = library.copy_ref_to_project(rm["asset_id"], rm["ref_id"], pdir, project_name, "04_assets/references")
            copied_imgs.append(res["path"])
            copied_img_paths.append(pdir / res["path"])

    copied_vids: list[str] = []
    for vi in compiled["video_refs"]:
        if vi["ref_id"]:
            res = library.copy_ref_to_project(vi["asset_id"], vi["ref_id"], pdir, project_name, "04_assets/blender_graybox")
            copied_vids.append(res["path"])

    copied_auds: list[str] = []
    for ai in compiled["audio_refs"]:
        if ai["ref_id"]:
            res = library.copy_ref_to_project(ai["asset_id"], ai["ref_id"], pdir, project_name, "04_assets/audio")
            copied_auds.append(res["path"])

    # Sahneye giren tum varliklari (gorselsiz isik/stil kayitlari dahil) projeye otomatik bagla
    for aid in compiled.get("used_asset_ids") or []:
        try:
            library.assign_project(aid, project_name, assign=True)
        except LibraryError:
            pass

    if not copied_imgs and not copied_layout_rel and scene.pipeline_mode in ("multi_engine", "direct_ref"):
        raise ProjectError("Sahneyi uygulamak için en az bir görsel referansı içeren bir varlık seçmelisin.")

    # 2) Model degisimi istenmisse ve mevcut proje modeli farkliysa guncelle (photo_only projeyi video modeline cevirmez)
    is_photo_mode = scene.pipeline_mode == "photo_only"
    if not is_photo_mode and switch_project_model and raw.get("model") != model_id:
        raw["model"] = model_id
        # Model boyut/fps kisitlarina uyum: fps modelin varsayilanina birakilir
        raw.pop("fps", None)
        if model_id == "ltx25" and isinstance(raw.get("defaults"), dict):
            # LTX-2.5 damıtılmış model sabit 8 adım / CFG 1 kullanır; eski modelin defaults kalıntılarını temizle
            for bad_k in ("steps", "sampler", "scheduler", "cfg"):
                raw["defaults"].pop(bad_k, None)
        m_c = get_adapter(model_id).MANIFEST["constraints"]
        mult = int(m_c["dim_multiple"])
        raw["width"] = max(mult, (int(raw.get("width", 768)) // mult) * mult)
        raw["height"] = max(mult, (int(raw.get("height", 1344)) // mult) * mult)
        # Bilesen listesini yeni modelde acik birak (None = hazir olanlar kullanilabilir)
        raw["components"] = None

    effective_model = raw.get("model", model_id)
    if not is_photo_mode and effective_model not in ADAPTERS:
        effective_model = model_id
        raw["model"] = model_id
    frames, _ = _snap_duration_frames(effective_model, scene.duration_s) if not is_photo_mode else (1, 24)

    sid_slug = slugify_text(scene.id, 36)
    shot_id: Optional[str] = None if is_photo_mode else f"sb_{sid_slug}"[:60]
    photo_id = f"foto_{sid_slug}"[:60] if is_photo_mode else f"kf_{sid_slug}"[:60]

    # 3) Pipeline moduna gore Photo, Photo + Shot veya dogrudan Shot olustur
    photos: list[dict] = list(raw.get("photos") or [])
    shots: list[dict] = list(raw.get("shots") or [])
    created_photo_id: Optional[str] = None
    shot_entry: Optional[dict] = None

    def _build_photo_entry(label_name: str) -> dict:
        if copied_layout_rel:
            layout_ref: Optional[str] = copied_layout_rel
            extra_refs = copied_imgs[:9]
        elif copied_imgs:
            layout_ref = copied_imgs[0]
            extra_refs = copied_imgs[1:10]
        else:
            layout_ref = None
            extra_refs = []
        entry: dict = {
            "id": photo_id,
            "name": label_name,
            "layout": layout_ref,
            "refs": extra_refs,
            "prompt": compiled["compiled_photo_prompt"],
            "seed": scene.seed if scene.seed is not None else 42,
        }
        if scene.photo_variant == "base":
            entry["variant"] = "base"
        if scene.upsample_prompt:
            entry["upsample_prompt"] = True
        if scene.megapixels is not None:
            entry["megapixels"] = scene.megapixels
        if scene.upscale is not None:
            entry["upscale"] = scene.upscale
        if scene.boxes:
            entry["boxes"] = list(scene.boxes)
        soul_lora = compiled.get("soul_lora")
        if soul_lora and soul_lora.get("lora"):
            entry["lora"] = soul_lora["lora"]
            entry["lora_strength"] = soul_lora["strength"]
        return entry

    if is_photo_mode:
        photo_entry = _build_photo_entry(scene.name)
        photos = [p for p in photos if p.get("id") != photo_id] + [photo_entry]
        created_photo_id = photo_id
    elif scene.pipeline_mode == "multi_engine":
        photo_entry = _build_photo_entry(f"{scene.name} (Başlangıç Karesi)")
        photos = [p for p in photos if p.get("id") != photo_id] + [photo_entry]
        created_photo_id = photo_id
        keyframe_rel = photo_target(type("_P", (), {"id": photo_id})())
        if effective_model == "wan_vace":
            shot_entry = {
                "id": shot_id,
                "name": scene.name,
                "mode": "ref",
                "ref": keyframe_rel,
                "length": frames,
                "prompt": compiled["compiled_video_prompt"],
                "scene_id": scene.id,
            }
        else:
            shot_entry = {
                "id": shot_id,
                "name": scene.name,
                "mode": "i2v",
                "first": keyframe_rel,
                "length": frames,
                "prompt": compiled["compiled_video_prompt"],
                "scene_id": scene.id,
            }
    elif scene.pipeline_mode == "direct_ref":
        if effective_model == "ltx25":
            from .compositing import build_ingredients_sheet

            board_rel = f"04_assets/references/sb_{sid_slug}_ingredients.png"
            build_ingredients_sheet(copied_img_paths, pdir / board_rel, width=1280, height=720, bg=(0, 0, 0), pad=16)
            shot_entry = {
                "id": shot_id,
                "name": scene.name,
                "mode": "ref",
                "ref": board_rel,
                "ic_lora": "ic_ingredients",
                "length": max(121, frames),
                "prompt": compiled["compiled_video_prompt"],
                "scene_id": scene.id,
            }
        elif effective_model == "wan_vace" and len(copied_img_paths) > 1:
            board_rel = f"04_assets/references/sb_{sid_slug}_refboard.png"
            _make_ref_board(copied_img_paths, pdir / board_rel)
            shot_entry = {
                "id": shot_id,
                "name": scene.name,
                "mode": "ref",
                "ref": board_rel,
                "length": frames,
                "prompt": compiled["compiled_video_prompt"],
                "scene_id": scene.id,
            }
        else:
            shot_entry = {
                "id": shot_id,
                "name": scene.name,
                "mode": "ref",
                "ref": copied_imgs[0],
                "length": frames,
                "prompt": compiled["compiled_video_prompt"],
                "scene_id": scene.id,
            }
            if len(copied_imgs) > 1 and effective_model == "minimax_h3":
                shot_entry["refs"] = copied_imgs[1:9]
            if copied_vids and effective_model == "minimax_h3":
                shot_entry["ref_videos"] = copied_vids[:3]
            if copied_auds and effective_model == "minimax_h3":
                shot_entry["ref_audios"] = copied_auds[:3]
            if effective_model == "minimax_h3" and scene.ref_image_size == "max":
                shot_entry["ref_image_size"] = "max"
    else:  # direct_control
        if not scene.control_video:
            raise ProjectError("Kontrol modu için bir kontrol videosu (Blender derinlik/graybox) seçmelisin.")
        shot_entry = {
            "id": shot_id,
            "name": scene.name,
            "mode": "control",
            "control": scene.control_video,
            "length": frames,
            "prompt": compiled["compiled_video_prompt"],
            "scene_id": scene.id,
        }
        if copied_imgs:
            if effective_model == "wan_vace" and len(copied_img_paths) > 1:
                board_rel = f"04_assets/references/sb_{sid_slug}_refboard.png"
                _make_ref_board(copied_img_paths, pdir / board_rel)
                shot_entry["ref"] = board_rel
            else:
                shot_entry["ref"] = copied_imgs[0]
                if len(copied_imgs) > 1 and effective_model == "minimax_h3":
                    shot_entry["refs"] = copied_imgs[1:9]
        if scene.mask_video and effective_model == "wan_vace":
            shot_entry["mask"] = scene.mask_video
        if effective_model == "minimax_h3" and scene.ref_image_size == "max":
            shot_entry["ref_image_size"] = "max"

    if shot_entry is not None:
        if scene.preset:
            shot_entry["preset"] = scene.preset
        if scene.seed is not None:
            shot_entry["seed"] = scene.seed
        shots = [s for s in shots if s.get("id") != shot_id] + [shot_entry]

    # 4) Scene Builder kaydini project.json['scenes'] altina kaydet (yeniden duzenlenebilir)
    saved_scenes = [sc for sc in (raw.get("scenes") or []) if isinstance(sc, dict) and sc.get("id") != scene.id]
    saved_scenes.append(scene.model_dump(mode="json"))

    raw["photos"] = photos
    raw["shots"] = shots
    raw["scenes"] = saved_scenes

    # Once bellek uzerinde dogrula; gecersizse project.json bozulmasin
    try:
        Project.model_validate(raw)
    except Exception as e:
        raise ProjectError(f"sahne proje semasiyla uyusmadi: {e}") from None

    tmp = proj_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(proj_path)
    load_project(pdir)

    return {
        "scene_id": scene.id,
        "shot_id": shot_id,
        "photo_id": created_photo_id,
        "compiled": compiled,
    }
