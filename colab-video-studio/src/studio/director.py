"""Sinema Yönetmeni Kontrol Merkezi (Director Controls): optik profiller, 20 görsel kamera hareketi,
16 deterministik Blender 3D kamera rig'i ve tek-tık sinema stil paketleri.

Higgsfield Cinema Studio benzeri kamera gövdesi / lens / diyafram / ışık / tempo / hareket kartlarını
yapılandırılmış veri olarak tutar; hem prompt derler, hem Blender 4-pass 3D kamera ön-ayarına hem de
Wan 2.2 / LTX-2.5 Camera Control LoRA katmanına bağlanır.
"""
from __future__ import annotations

import re
from typing import Any

# Blender 3D prosedürel kamera rig'leri (blender_setup.py ile birebir senkron)
BLENDER_CAMERA_PRESETS: tuple[str, ...] = (
    "scene",
    "dolly_in",
    "dolly_out",
    "table_orbit",
    "orbit_360",
    "hero_reveal",
    "macro_sweep",
    "crane_up",
    "crane_down",
    "topdown_spiral",
    "whip_pan",
    "crash_zoom",
    "arc_low_angle",
    "pedestal_rise",
    "slider_lateral",
    "handheld_breathe",
    "bullet_freeze",
)

CAMERA_BODIES: list[dict[str, str]] = [
    {
        "id": "modern_cinema",
        "label": "Modern Digital Cinema",
        "short": "ARRI / RED temiz dinamik aralık",
        "prompt": "shot on modern digital cinema camera, wide dynamic range, natural filmic highlight roll-off, crisp optical clarity",
    },
    {
        "id": "film_35mm",
        "label": "35mm Kodak Film",
        "short": "Organik gren, sıcak orta tonlar",
        "prompt": "shot on 35mm Kodak Vision3 motion picture film, fine organic film grain, rich tonal depth, subtle warm halation",
    },
    {
        "id": "film_8mm",
        "label": "8mm Super-8 Vintage",
        "short": "Nostaljik doku, yumuşak kenar",
        "prompt": "shot on vintage Super-8 8mm film, warm nostalgic color palette, tactile film grain, gentle corner vignette",
    },
    {
        "id": "medium_format",
        "label": "Medium Format Editorial",
        "short": "Hasselblad reklam stüdyo netliği",
        "prompt": "shot on medium format editorial camera, ultra-clean commercial detail, smooth tonal transitions, crisp micro-contrast",
    },
    {
        "id": "macro_studio",
        "label": "Macro Commercial Rig",
        "short": "Mikro doku & keskin kenarlar",
        "prompt": "captured on precision studio macro cinema rig, razor-sharp material fiber and bevel texture, true-to-life surface realism",
    },
    {
        "id": "handheld_doc",
        "label": "Handheld Documentary",
        "short": "Doğal, samimi, gerçek çekim hissi",
        "prompt": "authentic handheld documentary cinematography, natural unretouched colors, candid lived-in atmosphere",
    },
]

LENSES: list[dict[str, str]] = [
    {
        "id": "24mm_wide",
        "label": "24mm Geniş Açı",
        "short": "Geniş ortam & derin mekân hissi",
        "prompt": "24mm wide-angle prime lens, expansive environmental framing, strong spatial depth",
    },
    {
        "id": "35mm_editorial",
        "label": "35mm Editoryal",
        "short": "Dengeli hikâye anlatımı",
        "prompt": "35mm cinema prime lens, balanced natural editorial perspective",
    },
    {
        "id": "50mm_natural",
        "label": "50mm Doğal Göz",
        "short": "Sıfır bozulma, gerçek oran",
        "prompt": "50mm prime lens, true-to-life perspective with zero geometric distortion",
    },
    {
        "id": "85mm_portrait",
        "label": "85mm Portre / Ürün",
        "short": "Kremamsı arka plan ayrımı",
        "prompt": "85mm telephoto prime lens, flattering optical compression, creamy smooth background separation",
    },
    {
        "id": "100mm_macro",
        "label": "100mm Makro",
        "short": "Baskı, ahşap ve yüzey dokusu",
        "prompt": "100mm macro lens, intimate close-up focus revealing fine surface grain, print texture, and subtle edges",
    },
    {
        "id": "anamorphic",
        "label": "Anamorfik Sinema",
        "short": "Oval bokeh & sinematik parlama",
        "prompt": "anamorphic cinema lens, signature oval bokeh, delicate horizontal highlight flare, widescreen theatrical character",
    },
    {
        "id": "vintage_halation",
        "label": "Vintage Halation",
        "short": "Yumuşak ışık halesi & sıcak parıltı",
        "prompt": "vintage coated prime lens, soft warm highlight bloom and delicate optical halation",
    },
]

APERTURES: list[dict[str, str]] = [
    {"id": "f1_4", "label": "f/1.4", "short": "Çok sığ alan derinliği (güçlü bokeh)", "prompt": "wide open at f/1.4, ultra-shallow depth of field with dreamy soft bokeh"},
    {"id": "f2_8", "label": "f/2.8", "short": "Sinematik arka plan yumuşaklığı", "prompt": "at f/2.8, shallow cinematic depth of field keeping subject sharp against gently blurred background"},
    {"id": "f4", "label": "f/4", "short": "Ürün çekimi dengeli netlik", "prompt": "at f/4, crisp edge-to-edge subject sharpness with soft natural falloff"},
    {"id": "f8", "label": "f/8", "short": "Stüdyo katalog tam netlik", "prompt": "at f/8, deep sharp focus across the entire subject and immediate props"},
    {"id": "f11", "label": "f/11", "short": "Mimari / tepeden tam keskinlik", "prompt": "at f/11, deep architectural sharpness from foreground to background"},
]

LIGHTING_MOODS: list[dict[str, str]] = [
    {
        "id": "window_diffused",
        "label": "Pencere Gün Işığı",
        "short": "Yumuşak doğal yan ışık (Etsy favori)",
        "prompt": "soft directional morning daylight filtering through a side window, gentle natural fill and crisp grounded contact shadows",
    },
    {
        "id": "golden_hour",
        "label": "Altın Saat (Golden Hour)",
        "short": "Sıcak uzun gölgeler & güneş hüzmesi",
        "prompt": "warm late-afternoon golden hour sunlight casting long soft diagonal shadows and gentle amber rim highlights",
    },
    {
        "id": "studio_softbox",
        "label": "Temiz Stüdyo Softbox",
        "short": "Dengeli ticari katalog ışığı",
        "prompt": "balanced commercial studio softbox lighting, clean neutral white balance, subtle controlled speculars",
    },
    {
        "id": "chiaroscuro",
        "label": "Lüks Chiaroscuro",
        "short": "Dramatik kontrast & karanlık lüks",
        "prompt": "dramatic chiaroscuro key light sculpting the subject against rich moody shadows, luxury editorial contrast",
    },
    {
        "id": "overcast_matte",
        "label": "Bulutlu Mat Doğal",
        "short": "Parlamasız saf renk doğruluğu",
        "prompt": "even diffused overcast daylight, zero harsh glare, faithful muted true-to-life colors",
    },
    {
        "id": "warm_lamp",
        "label": "Sıcak Akşam Lambası",
        "short": "Samimi ev ortamı, tungsten parıltı",
        "prompt": "cozy warm tungsten table lamp glow with soft ambient evening twilight in the background",
    },
    {
        "id": "neon_editorial",
        "label": "Modern Editorial Rim",
        "short": "Kontrollü kenar ışığı & yüksek enerji",
        "prompt": "sleek modern commercial lighting with sculpted rim light and crisp color separation",
    },
]

PACING_MODES: list[dict[str, str]] = [
    {"id": "single_shot", "label": "Tek Plan (Continuous)", "short": "Kesintisiz akıcı tek kamera hareketi", "prompt": "continuous unbroken single-take camera motion with silky steady stabilization"},
    {"id": "calm", "label": "Sakin / Meditatif", "short": "Yavaş, hipnotik e-ticaret ritmi", "prompt": "calm unhurried pacing, whisper-smooth slow motion energy"},
    {"id": "dynamic", "label": "Dinamik Reklam", "short": "Enerjik sosyal medya / Reels temposu", "prompt": "confident dynamic commercial pacing with crisp purposeful camera momentum"},
    {"id": "chaotic", "label": "Yüksek Enerji / Hook", "short": "İlk 2 saniye dikkat çeken keskin aksiyon", "prompt": "high-energy attention-grabbing opening momentum with punchy cinematic acceleration"},
]

MOTION_CATEGORIES: list[dict[str, str]] = [
    {"id": "all", "label": "Tümü"},
    {"id": "dolly", "label": "Yaklaş / Uzaklaş"},
    {"id": "orbit", "label": "Yörünge / 360°"},
    {"id": "vertical", "label": "Vinç / Dikey"},
    {"id": "macro", "label": "Makro / Kaydırma"},
    {"id": "dynamic", "label": "Dinamik / VFX"},
]

# 20 görsel kamera hareket kartı (16'sı doğrudan Blender 3D rig ile 4-pass senkron çalışır)
CAMERA_MOTIONS: list[dict[str, Any]] = [
    {
        "id": "dolly_in",
        "label": "Dolly-In (Yaklaşma)",
        "category": "dolly",
        "short": "Ürüne doğru yavaş, hipnotik ileri sürüş",
        "blender_preset": "dolly_in",
        "recommended_mode": "i2v",
        "camera_lora_key": "dolly_in",
        "prompt": "the camera pushes forward smoothly in a controlled cinematic dolly-in toward the subject",
    },
    {
        "id": "dolly_out",
        "label": "Dolly-Out (Geri Çekilme)",
        "category": "dolly",
        "short": "Yakından başlayıp ortamı ortaya çıkarır",
        "blender_preset": "dolly_out",
        "recommended_mode": "i2v",
        "camera_lora_key": "dolly_out",
        "prompt": "the camera pulls back smoothly in a steady dolly-out, gradually revealing the full surrounding environment",
    },
    {
        "id": "hero_reveal",
        "label": "Hero Reveal (Kahraman Açılışı)",
        "category": "dolly",
        "short": "Alçak yakın plandan tam vitrin açılışı",
        "blender_preset": "hero_reveal",
        "recommended_mode": "control",
        "camera_lora_key": "dolly_out",
        "prompt": "the camera starts intimate and low then glides smoothly backward into a commanding hero reveal framing",
    },
    {
        "id": "crash_zoom",
        "label": "Crash-Zoom (Reels Hook)",
        "category": "dynamic",
        "short": "İlk 1.5 saniyede sert sinematik yakınlaşma",
        "blender_preset": "crash_zoom",
        "recommended_mode": "i2v",
        "camera_lora_key": "zoom_in",
        "prompt": "punchy rapid cinematic crash-zoom surging into the hero subject then locking cleanly into crisp detail",
    },
    {
        "id": "table_orbit",
        "label": "Masa Yörüngesi (18°)",
        "category": "orbit",
        "short": "Ürünü merkezde tutarak zarif yay dönüşü",
        "blender_preset": "table_orbit",
        "recommended_mode": "control",
        "camera_lora_key": "orbit_right",
        "prompt": "the camera orbits gently in a smooth 18-degree horizontal arc around the centered product",
    },
    {
        "id": "orbit_360",
        "label": "360° Tam Yörünge",
        "category": "orbit",
        "short": "Ürün etrafında tam dairesel vitrin turu",
        "blender_preset": "orbit_360",
        "recommended_mode": "control",
        "camera_lora_key": "orbit_360",
        "prompt": "the camera performs a fluid continuous 360-degree orbital showcase around the centered subject",
    },
    {
        "id": "bullet_freeze",
        "label": "Bullet-Time Dondurma",
        "category": "orbit",
        "short": "Zaman donmuşken hızlı kavisli sinema dönüşü",
        "blender_preset": "bullet_freeze",
        "recommended_mode": "control",
        "camera_lora_key": "orbit_right",
        "prompt": "dramatic bullet-time frozen-moment camera sweep curving swiftly around the completely motionless subject",
    },
    {
        "id": "arc_low_angle",
        "label": "Alçak Açı Kahraman Yayı",
        "category": "orbit",
        "short": "Masa hizasından görkemli yukarı bakış yayı",
        "blender_preset": "arc_low_angle",
        "recommended_mode": "control",
        "camera_lora_key": "orbit_left",
        "prompt": "low-angle heroic sweeping arc gliding close to the tabletop surface while looking subtly upward at the product",
    },
    {
        "id": "crane_up",
        "label": "Vinç Yükselişi (Crane Up)",
        "category": "vertical",
        "short": "Yukarı yükselip tepeden genel plana çıkış",
        "blender_preset": "crane_up",
        "recommended_mode": "control",
        "camera_lora_key": "crane_up",
        "prompt": "smooth cinematic crane-up movement rising steadily above the scene while keeping the subject centered",
    },
    {
        "id": "crane_down",
        "label": "Vinç İnişi (Crane Down)",
        "category": "vertical",
        "short": "Tepeden süzülerek ürün hizasına iniş",
        "blender_preset": "crane_down",
        "recommended_mode": "control",
        "camera_lora_key": "crane_down",
        "prompt": "graceful crane-down descent lowering smoothly from high overhead down to intimate tabletop eye level",
    },
    {
        "id": "pedestal_rise",
        "label": "Dikey Yükseliş (Pedestal)",
        "category": "vertical",
        "short": "Sabit uzaklıkta dikey sinematik yükselme",
        "blender_preset": "pedestal_rise",
        "recommended_mode": "i2v",
        "camera_lora_key": "crane_up",
        "prompt": "clean vertical pedestal rise elevating straight upward with steady horizon alignment",
    },
    {
        "id": "topdown_spiral",
        "label": "Tepeden Spiral (Flat-Lay)",
        "category": "vertical",
        "short": "Kuş bakışı dönerken zarifçe yaklaşma",
        "blender_preset": "topdown_spiral",
        "recommended_mode": "control",
        "camera_lora_key": "orbit_right",
        "prompt": "hypnotic overhead top-down spiral rotating gently while descending closer to the flat-lay composition",
    },
    {
        "id": "macro_sweep",
        "label": "Makro Doku Süzülüşü",
        "category": "macro",
        "short": "Yüzeyde soldan sağa çok yakın kayış",
        "blender_preset": "macro_sweep",
        "recommended_mode": "control",
        "camera_lora_key": "pan_right",
        "prompt": "intimate close-up macro tracking sweep gliding left to right across the fine surface texture and bevels",
    },
    {
        "id": "slider_lateral",
        "label": "Yatay Slider Kaydırma",
        "category": "macro",
        "short": "Ön planda paralaks veren stüdyo rayı",
        "blender_preset": "slider_lateral",
        "recommended_mode": "i2v",
        "camera_lora_key": "pan_right",
        "prompt": "silky lateral camera slider tracking shot creating rich foreground-to-background parallax across the tabletop",
    },
    {
        "id": "whip_pan",
        "label": "Hızlı Kamçı Pan (Whip Pan)",
        "category": "dynamic",
        "short": "Keskin geçişli dinamik reklam kaydırması",
        "blender_preset": "whip_pan",
        "recommended_mode": "i2v",
        "camera_lora_key": "pan_right",
        "prompt": "energetic whip-pan sweep with brief natural motion blur landing decisively centered on the hero product",
    },
    {
        "id": "handheld_breathe",
        "label": "Doğal Elde Nefes (Organic)",
        "category": "macro",
        "short": "Gerçek operatör mikro salınımı — sıfır AI hissi",
        "blender_preset": "handheld_breathe",
        "recommended_mode": "i2v",
        "camera_lora_key": None,
        "prompt": "subtle organic handheld breathing micro-motion as if filmed by a steady human camera operator",
    },
    {
        "id": "fpv_swoop",
        "label": "FPV Dinamik Dalış",
        "category": "dynamic",
        "short": "Hızlı eğimli sinema dronu yaklaşması",
        "blender_preset": None,
        "recommended_mode": "i2v",
        "camera_lora_key": "dolly_in",
        "prompt": "fluid sweeping FPV cinema swoop banking gracefully into the hero product with silky stabilization",
    },
    {
        "id": "tilt_reveal",
        "label": "Dikey Tilt Açılış",
        "category": "vertical",
        "short": "Masadan yukarıya doğru yavaş tarama",
        "blender_preset": None,
        "recommended_mode": "i2v",
        "camera_lora_key": "tilt_up",
        "prompt": "slow intentional vertical camera tilt starting from the tactile foreground surface and rising to reveal the full product",
    },
    {
        "id": "rack_focus",
        "label": "Odak Kaydırma (Rack Focus)",
        "category": "macro",
        "short": "Ön plandan ürüne sinematik netlik geçişi",
        "blender_preset": None,
        "recommended_mode": "i2v",
        "camera_lora_key": None,
        "prompt": "static tripod camera executing a silky optical rack-focus pull from soft foreground elements onto the sharp hero subject",
    },
    {
        "id": "locked_timelapse",
        "label": "Sabit Kamera Işık Geçişi",
        "category": "dynamic",
        "short": "Kamera sabit; gün ışığı ve gölgeler akar",
        "blender_preset": None,
        "recommended_mode": "i2v",
        "camera_lora_key": None,
        "prompt": "tripod-locked static camera while warm window sunlight and crisp shadows sweep gradually across the still scene",
    },
]

# Tek-tık Sinema Stil Paketleri (Higgsfield preset kombinasyonları)
DIRECTOR_BUNDLES: list[dict[str, Any]] = [
    {
        "id": "etsy_warm_editorial",
        "label": "Etsy Sıcak Editoryal",
        "short": "Doğal pencere ışığı + 50mm + f/4 + yavaş dolly",
        "config": {
            "camera_body": "medium_format",
            "lens": "50mm_natural",
            "aperture": "f4",
            "lighting": "window_diffused",
            "pacing": "calm",
            "motion": "dolly_in",
        },
    },
    {
        "id": "luxury_35mm",
        "label": "Lüks 35mm Reklam",
        "short": "35mm Kodak + 85mm + chiaroscuro + masa yörüngesi",
        "config": {
            "camera_body": "film_35mm",
            "lens": "85mm_portrait",
            "aperture": "f2_8",
            "lighting": "chiaroscuro",
            "pacing": "single_shot",
            "motion": "table_orbit",
        },
    },
    {
        "id": "anamorphic_cinema",
        "label": "Anamorfik Sinema",
        "short": "ARRI Digital + Anamorfik + f/1.4 + altın saat",
        "config": {
            "camera_body": "modern_cinema",
            "lens": "anamorphic",
            "aperture": "f1_4",
            "lighting": "golden_hour",
            "pacing": "single_shot",
            "motion": "hero_reveal",
        },
    },
    {
        "id": "reels_viral_hook",
        "label": "Reels / TikTok Hook",
        "short": "Dinamik tempo + crash-zoom + modern kenar ışığı",
        "config": {
            "camera_body": "modern_cinema",
            "lens": "35mm_editorial",
            "aperture": "f2_8",
            "lighting": "neon_editorial",
            "pacing": "chaotic",
            "motion": "crash_zoom",
        },
    },
    {
        "id": "apple_macro_studio",
        "label": "Stüdyo Makro Netlik",
        "short": "Macro Rig + 100mm + f/8 + temiz softbox + süzülme",
        "config": {
            "camera_body": "macro_studio",
            "lens": "100mm_macro",
            "aperture": "f8",
            "lighting": "studio_softbox",
            "pacing": "calm",
            "motion": "macro_sweep",
        },
    },
    {
        "id": "cozy_evening",
        "label": "Samimi Akşam Işığı",
        "short": "Vintage halation + sıcak lamba + elde doğal nefes",
        "config": {
            "camera_body": "handheld_doc",
            "lens": "vintage_halation",
            "aperture": "f2_8",
            "lighting": "warm_lamp",
            "pacing": "calm",
            "motion": "handheld_breathe",
        },
    },
]

_BY_ID = {
    "camera_body": {x["id"]: x for x in CAMERA_BODIES},
    "lens": {x["id"]: x for x in LENSES},
    "aperture": {x["id"]: x for x in APERTURES},
    "lighting": {x["id"]: x for x in LIGHTING_MOODS},
    "pacing": {x["id"]: x for x in PACING_MODES},
    "motion": {x["id"]: x for x in CAMERA_MOTIONS},
    "bundle": {x["id"]: x for x in DIRECTOR_BUNDLES},
}

_MARKER_RE = re.compile(r"\s*\n?\[Director:[^\]]*\]\s*$", re.IGNORECASE)


def director_catalog() -> dict[str, Any]:
    """UI ve MCP için tam Yönetmen Kontrol Merkezi kataloğu."""
    return {
        "camera_bodies": CAMERA_BODIES,
        "lenses": LENSES,
        "apertures": APERTURES,
        "lighting_moods": LIGHTING_MOODS,
        "pacing_modes": PACING_MODES,
        "motion_categories": MOTION_CATEGORIES,
        "camera_motions": CAMERA_MOTIONS,
        "blender_presets": [
            {
                "id": m["blender_preset"],
                "label": m["label"],
                "category": m["category"],
                "short": m["short"],
            }
            for m in CAMERA_MOTIONS
            if m.get("blender_preset")
        ],
        "bundles": DIRECTOR_BUNDLES,
    }


def normalize_director(raw: dict[str, Any] | None) -> dict[str, str]:
    """Yönetmen ayarlarını doğrular ve geçerli alanları temiz sözlük olarak döndürür."""
    if not isinstance(raw, dict):
        return {}
    # Eğer bundle verildiyse önce paketi aç, ardından açıkça verilen alanlarla ez
    merged: dict[str, Any] = {}
    bundle_id = raw.get("bundle")
    if isinstance(bundle_id, str) and bundle_id in _BY_ID["bundle"]:
        merged.update(_BY_ID["bundle"][bundle_id]["config"])
    merged.update(raw)
    out: dict[str, str] = {}
    for key in ("camera_body", "lens", "aperture", "lighting", "pacing", "motion"):
        val = merged.get(key)
        if isinstance(val, str) and val in _BY_ID[key]:
            out[key] = val
    return out


def compose_director_clause(director: dict[str, Any] | None, *, kind: str = "video") -> str:
    """Yapılandırılmış yönetmen ayarlarından temiz, sinematik İngilizce yönerge cümlesi üretir."""
    cfg = normalize_director(director)
    if not cfg:
        return ""
    parts: list[str] = []
    if kind == "video" and "motion" in cfg:
        parts.append(_BY_ID["motion"][cfg["motion"]]["prompt"])
    if "camera_body" in cfg:
        parts.append(_BY_ID["camera_body"][cfg["camera_body"]]["prompt"])
    if "lens" in cfg:
        lens_p = _BY_ID["lens"][cfg["lens"]]["prompt"]
        if "aperture" in cfg:
            lens_p = f"{lens_p}, {_BY_ID['aperture'][cfg['aperture']]['prompt']}"
        parts.append(lens_p)
    elif "aperture" in cfg:
        parts.append(_BY_ID["aperture"][cfg["aperture"]]["prompt"])
    if "lighting" in cfg:
        parts.append(_BY_ID["lighting"][cfg["lighting"]]["prompt"])
    if kind == "video" and "pacing" in cfg:
        parts.append(_BY_ID["pacing"][cfg["pacing"]]["prompt"])
    if not parts:
        return ""
    sentence = "; ".join(parts)
    return sentence[0].upper() + sentence[1:] + "."


def apply_director_prompt(base_prompt: str, director: dict[str, Any] | None, *, kind: str = "video") -> str:
    """Mevcut promptun sonundaki eski [Director: ...] bloğunu güncelleyerek sinema yönergesi uygular.

    Kullanıcının ana sahne tarifini bozmaz; tekrar tekrar uygulandığında metni çoğaltmaz (idempotent).
    """
    clean = _MARKER_RE.sub("", (base_prompt or "").strip()).rstrip()
    clause = compose_director_clause(director, kind=kind)
    if not clause:
        return clean
    if not clean:
        return f"[Director: {clause}]"
    return f"{clean}\n[Director: {clause}]"


def blender_preset_for_motion(motion_id: str | None) -> str | None:
    if not motion_id:
        return None
    m = _BY_ID["motion"].get(motion_id)
    return m.get("blender_preset") if m else None


def motion_meta(motion_id: str | None) -> dict[str, Any] | None:
    if not motion_id:
        return None
    return _BY_ID["motion"].get(motion_id)


def compose_h3_director_prompt(
    *,
    subject_definitions: str,
    summary: str,
    detailed_description: str,
    retention_analysis: str = "Smooth visual continuity, natural daylight response, and authentic surface fidelity.",
    soundscape: str = "Quiet indoor room ambience with soft natural contact sounds.",
    music: str = "N/A",
) -> str:
    """MiniMax H3 #4/#15 doğrulanan 6 bloklu yönetmen prompt şablonunu üretir."""
    blocks = [
        f"subject_definitions: {subject_definitions.strip()}",
        f"summary: {summary.strip()}",
        f"retention_analysis: {retention_analysis.strip()}",
        f"integrated_multimodal_description: {detailed_description.strip()}",
        f"overall_soundscape: {soundscape.strip()}",
        f"non_diegetic_music: {music.strip() or 'N/A'}",
    ]
    return "\n\n".join(blocks)
