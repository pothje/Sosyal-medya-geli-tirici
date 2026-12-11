"""Click-to-Ad & Script-to-Storyboard Reklam Sihirbazı (0 CU yerel planlama).

Tek bir ürün adı, kısa açıklama veya Etsy/Shopify URL'sinden:
  1. 3 farklı A/B açılış kancası (Hook A: Merak/Sorun, Hook B: Görsel Şok, Hook C: El İşçiliği/Sosyal Kanıt)
  2. 4 sahnelik eksiksiz yönetmen + kamera optikli Storyboard (Shot listesi)
  3. Tam dış ses (voiceover) metni + isteğe bağlı 0 CU yerel TTS ses üretimi (`04_assets/audio/...`)
  4. Etsy / Sosyal medya şeffaf infografik rozet katmanı (`overlay_gen`)
  5. Çoklu oran (`9:16`, `4:5`, `1:1`) otomatik kurgu (`AutoEdit`) ayarlarını tek seferde kurar.

Kredi güvenliği: Bu modül YALNIZ yerel hazırlık yapar (0 CU); Colab GPU başlatmaz.
"""
from __future__ import annotations

import html
import json
import re
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Optional

from . import director as director_mod
from . import overlay_gen
from . import voiceover as vo_mod
from .catalog import ADAPTERS, get_adapter
from .project import (
    PROJECT_FILE,
    Project,
    ProjectError,
    ensure_layout,
    load_project,
)

CAMPAIGN_PRESETS: dict[str, dict[str, Any]] = {
    "etsy_listing_15s": {
        "id": "etsy_listing_15s",
        "name": "Etsy 15 sn Vitrin Filmi",
        "subtitle": "El yapımı / e-ticaret ürününü 4:5 vitrin formatında 4 net planda parlatır.",
        "default_aspect": "4:5",
        "export_aspects": ["4:5", "9:16", "1:1"],
        "recommended_model": "ltx25",
        "total_duration_s": 16,
        "est_cu": 2.4,
        "badge": "Etsy 4:5",
    },
    "reels_viral_hook_15s": {
        "id": "reels_viral_hook_15s",
        "name": "Reels / TikTok Viral 15 sn",
        "subtitle": "İlk 2 saniyede kaydırmayı durduran dinamik kamera geçişli dikey reklam.",
        "default_aspect": "9:16",
        "export_aspects": ["9:16", "4:5"],
        "recommended_model": "ltx25",
        "total_duration_s": 15,
        "est_cu": 2.3,
        "badge": "Reels 9:16",
    },
    "ugc_talking_ad_20s": {
        "id": "ugc_talking_ad_20s",
        "name": "UGC Konuşan Reklam (20 sn)",
        "subtitle": "Sunucu açılış kancası + ürün yakın plan + kullanım + çağrı (0 CU dış ses destekli).",
        "default_aspect": "9:16",
        "export_aspects": ["9:16", "4:5"],
        "recommended_model": "ltx25",
        "total_duration_s": 20,
        "est_cu": 3.0,
        "badge": "UGC + Ses",
    },
    "luxury_brand_20s": {
        "id": "luxury_brand_20s",
        "name": "Sinema Marka Filmi (20 sn · 4K)",
        "subtitle": "ARRI/Anamorphic 35mm optik + SeedVR2 4K büyütme ön ayarlı prestij reklam.",
        "default_aspect": "16:9",
        "export_aspects": ["16:9", "9:16", "4:5"],
        "recommended_model": "ltx25",
        "total_duration_s": 20,
        "est_cu": 3.8,
        "badge": "Sinema 4K",
        "default_seedvr2": True,
    },
}

ASPECT_DIMENSIONS: dict[str, tuple[int, int]] = {
    "9:16": (768, 1344),
    "4:5": (896, 1120),
    "1:1": (1024, 1024),
    "16:9": (1344, 768),
}

_META_RE = re.compile(
    r'<meta\s+[^>]*?(?:property|name)=["\']([^"\']+)["\'][^>]*?content=["\']([^"\']*)["\'][^>]*?>',
    re.IGNORECASE | re.DOTALL,
)
_META_REV_RE = re.compile(
    r'<meta\s+[^>]*?content=["\']([^"\']*)["\'][^>]*?(?:property|name)=["\']([^"\']+)["\'][^>]*?>',
    re.IGNORECASE | re.DOTALL,
)
_TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
_PRICE_RE = re.compile(r"(?:[\$€£₺]\s?\d{1,5}(?:[.,]\d{2})?|\d{1,5}(?:[.,]\d{2})?\s?(?:USD|EUR|TRY|TL))")


def list_campaign_presets() -> list[dict[str, Any]]:
    return list(CAMPAIGN_PRESETS.values())


def fetch_url_product_info(url: str, *, timeout: float = 8.0) -> dict[str, Any]:
    """Etsy/Shopify/web ürün bağlantısından kibarca başlık, açıklama ve fiyat ipucu çeker.

    Anti-bot veya CAPTCHA duvarı varsa asla atlatmaya çalışmaz; temiz uyarı ile döner.
    """
    raw = (url or "").strip()
    if not raw:
        return {"fetched": False, "url": "", "warning": "URL boş"}
    parsed = urllib.parse.urlparse(raw)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return {"fetched": False, "url": raw, "warning": "Yalnızca http:// veya https:// adresleri desteklenir"}
    host_low = parsed.hostname.lower() if parsed.hostname else ""
    if host_low in ("localhost", "127.0.0.1", "0.0.0.0", "::1") or host_low.endswith(".local"):
        return {"fetched": False, "url": raw, "warning": "Yerel ağ adresleri güvenlik nedeniyle taranmaz"}

    req = urllib.request.Request(
        raw,
        headers={
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
            "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read(262144).decode("utf-8", errors="replace")
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, OSError) as exc:
        return {
            "fetched": False,
            "url": raw,
            "warning": f"Sayfa doğrudan okunamadı ({exc.__class__.__name__}); ürün bilgilerini elle girebilirsiniz.",
        }

    low = body.lower()
    if any(tok in low for tok in ("captcha", "verify you are human", "cf-turnstile", "datadome", "perimeterx")):
        return {
            "fetched": False,
            "url": raw,
            "warning": "Site bot koruması kullanıyor; lütfen ürün adını ve açıklamasını elle girin.",
        }

    metas: dict[str, str] = {}
    for k, v in _META_RE.findall(body):
        metas.setdefault(k.strip().lower(), html.unescape(v.strip()))
    for v, k in _META_REV_RE.findall(body):
        metas.setdefault(k.strip().lower(), html.unescape(v.strip()))

    title_m = _TITLE_RE.search(body)
    page_title = html.unescape(re.sub(r"\s+", " ", title_m.group(1)).strip()) if title_m else ""

    name = (metas.get("og:title") or metas.get("twitter:title") or page_title or "").strip()
    # Siteden gelen "- Etsy", "| Shopify" gibi ekleri sadeleştir
    name = re.split(r"\s+[\|\-–—]\s+(?:Etsy|Amazon|Shopify|Trendyol|Hepsiburada)", name, maxsplit=1)[0].strip()
    desc = (metas.get("og:description") or metas.get("description") or metas.get("twitter:description") or "").strip()
    image_url = (metas.get("og:image") or metas.get("twitter:image") or "").strip()
    price_m = _PRICE_RE.search(body[:80000])
    price = price_m.group(0).strip() if price_m else ""

    return {
        "fetched": bool(name or desc),
        "url": raw,
        "product_name": name[:120],
        "description": desc[:320],
        "price_tag": price[:32],
        "image_url": image_url,
        "warning": None if (name or desc) else "Sayfada ürün başlığı bulunamadı; elle girebilirsiniz.",
    }


def _snap_frames_for_model(model_id: str, duration_s: float) -> int:
    ad = get_adapter(model_id if model_id in ADAPTERS else "ltx25")
    c = ad.MANIFEST["constraints"]
    fps = int(c["fps"])
    raw = max(int(c["min_frames"]), min(int(c["max_frames"]), round(float(duration_s) * fps) + 1))
    step = int(c["frame_step"])
    base = int(c["frame_base"])
    snapped = base + round((raw - base) / step) * step
    return max(int(c["min_frames"]), min(int(c["max_frames"]), snapped))


def _unique_id(existing: set[str], base: str) -> str:
    clean = re.sub(r"[^A-Za-z0-9_\-]", "_", base).strip("_") or "ad"
    if not clean[0].isalnum():
        clean = "ad_" + clean
    clean = clean[:44]
    if clean not in existing:
        existing.add(clean)
        return clean
    n = 2
    while f"{clean}_{n}" in existing:
        n += 1
    out = f"{clean}_{n}"
    existing.add(out)
    return out


def _build_hooks(product_name: str, description: str, lang: str, price_tag: str = "") -> list[dict[str, str]]:
    p = product_name.strip()
    if lang == "en":
        return [
            {
                "id": "hook_a",
                "label": "Hook A · Curiosity / Stop-Scroll",
                "angle": "Problem -> Instant visual payoff",
                "text": f"Still settling for ordinary? Meet {p} — crafted to transform your space in seconds.",
                "visual_cue": "dramatic macro reveal emerging from soft shadow into warm key light",
            },
            {
                "id": "hook_b",
                "label": "Hook B · Pure Aesthetic Shock",
                "angle": "Visual magnetism & tactile detail",
                "text": f"Look closely at every detail of {p}. Built by hand, designed to steal every glance.",
                "visual_cue": "ultra-crisp crash-zoom to tactile surface texture with specular highlights",
            },
            {
                "id": "hook_c",
                "label": "Hook C · Craftsmanship & Gift",
                "angle": "Emotional warmth & social proof",
                "text": f"The gift everyone asks about: {p}" + (f" ({price_tag})" if price_tag else "") + ". Ready to elevate your everyday.",
                "visual_cue": "sunlit lifestyle table reveal with gentle parallax motion",
            },
        ]
    return [
        {
            "id": "hook_a",
            "label": "Kanca A · Merak & Kaydırma Durdurucu",
            "angle": "Sorun -> Anında görsel çözüm",
            "text": f"Sıradan detaylardan sıkıldın mı? {p} ile ortamın havası tek dokunuşta değişiyor.",
            "visual_cue": "dramatic macro reveal emerging from soft shadow into warm key light",
        },
        {
            "id": "hook_b",
            "label": "Kanca B · Saf Estetik & Doku",
            "angle": "İlk 2 saniyede yakın plan çekim gücü",
            "text": f"{p} tasarımının her çizgisine yakından bak — ışığı yakalayan kusursuz işçilik.",
            "visual_cue": "ultra-crisp crash-zoom to tactile surface texture with specular highlights",
        },
        {
            "id": "hook_c",
            "label": "Kanca C · Hediye & Sosyal Kanıt",
            "angle": "Duygusal bağ ve anında güven",
            "text": f"Herkesin nereden aldığını soracağı parça: {p}" + (f" ({price_tag})" if price_tag else "") + ".",
            "visual_cue": "sunlit lifestyle table reveal with gentle parallax motion",
        },
    ]


def _extract_badges(description: str, lang: str, price_tag: str = "") -> list[str]:
    badges: list[str] = []
    if price_tag:
        badges.append(price_tag)
    low = description.lower()
    if lang == "en":
        if any(w in low for w in ("wood", "oak", "walnut", "ahsap", "ahşap")):
            badges.append("Natural Wood")
        if any(w in low for w in ("handmade", "craft", "el yap", "artisan")):
            badges.append("Handcrafted")
        if any(w in low for w in ("gift", "hediye")):
            badges.append("Gift Ready")
        for fallback in ("Premium Finish", "Fast Shipping", "Limited Edition"):
            if len(badges) < 3 and fallback not in badges:
                badges.append(fallback)
    else:
        if any(w in low for w in ("wood", "oak", "walnut", "ahsap", "ahşap")):
            badges.append("Doğal Ahşap")
        if any(w in low for w in ("handmade", "craft", "el yap", "artisan")):
            badges.append("El İşçiliği")
        if any(w in low for w in ("gift", "hediye")):
            badges.append("Hediye Hazır")
        for fallback in ("Özel Tasarım", "Yüksek Kalite", "Hızlı Gönderim"):
            if len(badges) < 3 and fallback not in badges:
                badges.append(fallback)
    return badges[:3]


def preview_campaign(
    product_name: str = "",
    description: str = "",
    *,
    url: Optional[str] = None,
    goal: str = "etsy_listing_15s",
    aspect: Optional[str] = None,
    lang: str = "tr",
    product_image: Optional[str] = None,
    avatar_image: Optional[str] = None,
    brand_name: str = "",
    price_tag: str = "",
) -> dict[str, Any]:
    """Ürün bilgisi veya URL'den 3 A/B Hook + 4 sahnelik yönetmen storyboard'u üretir (0 CU)."""
    url_info: dict[str, Any] | None = None
    if url and (not product_name.strip() or not description.strip()):
        url_info = fetch_url_product_info(url)
        if not product_name.strip() and url_info.get("product_name"):
            product_name = url_info["product_name"]
        if not description.strip() and url_info.get("description"):
            description = url_info["description"]
        if not price_tag.strip() and url_info.get("price_tag"):
            price_tag = url_info["price_tag"]

    pname = (product_name or "").strip()
    if not pname:
        raise ProjectError("Reklam sihirbazı için ürün adı (veya geçerli bir ürün bağlantısı) gerekli")

    preset = CAMPAIGN_PRESETS.get(goal) or CAMPAIGN_PRESETS["etsy_listing_15s"]
    eff_lang = "en" if str(lang).lower().startswith("en") else "tr"
    eff_aspect = aspect if aspect in ASPECT_DIMENSIONS else preset["default_aspect"]
    desc_clean = (description or "").strip()
    desc_clause = f" ({desc_clean[:180]})" if desc_clean else ""
    brand_clean = (brand_name or "").strip()

    hooks = _build_hooks(pname, desc_clean, eff_lang, price_tag=price_tag)
    h0 = hooks[0]
    is_en = eff_lang == "en"

    # Kampanya hedefine göre 4 yüksek dönüşümlü çekim planı (yönetmen optiği + hareket + ses)
    if preset["id"] == "reels_viral_hook_15s":
        beats = [
            {
                "id": "ad_01_hook",
                "name": "01 · Scroll-Stopper Kanca",
                "role": "hook",
                "duration_s": 3.5,
                "mode": "i2v",
                "director": {"camera_body": "modern_cinema", "lens": "24mm_wide", "aperture": "f2_8", "lighting": "neon_editorial", "motion": "crash_zoom", "pacing": "chaotic"},
                "prompt": f"High-energy commercial scroll-stopper opening on {pname}{desc_clause}, {h0['visual_cue']}, crisp studio rim lighting, sharp product silhouette preserved cleanly.",
                "sound": "Crisp sub-bass whoosh impact followed by upbeat modern electronic percussion beat.",
                "vo_line": h0["text"],
                "use_avatar": False,
            },
            {
                "id": "ad_02_texture",
                "name": "02 · Doku & Detay Şovu",
                "role": "detail",
                "duration_s": 4.0,
                "mode": "i2v",
                "director": {"camera_body": "macro_studio", "lens": "100mm_macro", "aperture": "f1_4", "lighting": "golden_hour", "motion": "dolly_in", "pacing": "calm"},
                "prompt": f"Extreme tactile macro showcase of {pname}{desc_clause}, warm raking light sliding across authentic material grain and fine edges, razor sharp focus.",
                "sound": "Clean tactile ASMR click and warm acoustic swell.",
                "vo_line": (
                    f"Every millimeter of {pname} is engineered for real texture and lasting quality."
                    if is_en else
                    f"{pname} tasarımının her milimetresinde gerçek malzeme dokusu ve özenli işçilik hissedilir."
                ),
                "use_avatar": False,
            },
            {
                "id": "ad_03_lifestyle",
                "name": "03 · Yaşam Alanında Kullanım",
                "role": "lifestyle",
                "duration_s": 4.0,
                "mode": "i2v",
                "director": {"camera_body": "handheld_doc", "lens": "35mm_editorial", "aperture": "f2_8", "lighting": "window_diffused", "motion": "handheld_breathe", "pacing": "dynamic"},
                "prompt": f"Editorial lifestyle scene placing {pname} naturally in a modern curated interior, sunlit shadows dancing across the table, authentic lived-in atmosphere.",
                "sound": "Warm ambient room tone with crisp modern pop rhythm.",
                "vo_line": (
                    "Fits effortlessly into your daily routine and instantly upgrades the room."
                    if is_en else
                    "Günlük alanına zahmetsizce uyum sağlar ve bulunduğu köşeyi anında öne çıkarır."
                ),
                "use_avatar": False,
            },
            {
                "id": "ad_04_cta",
                "name": "04 · Hero Final & CTA",
                "role": "cta",
                "duration_s": 3.5,
                "mode": "i2v",
                "director": {"camera_body": "modern_cinema", "lens": "50mm_natural", "aperture": "f4", "lighting": "studio_softbox", "motion": "orbit_360", "pacing": "single_shot"},
                "prompt": f"Iconic centered hero showcase of {pname} on clean architectural pedestal, smooth orbital camera sweep, generous clean negative space for brand CTA.",
                "sound": "Uplifting resonant musical resolve and clean chime.",
                "vo_line": (
                    f"Tap now to make {pname} yours" + (f" from {brand_clean}." if brand_clean else ".")
                    if is_en else
                    f"Şimdi incele ve {pname} parçasını koleksiyonuna ekle" + (f" — {brand_clean}." if brand_clean else ".")
                ),
                "use_avatar": False,
            },
        ]
    elif preset["id"] == "ugc_talking_ad_20s":
        beats = [
            {
                "id": "ad_01_ugc_hook",
                "name": "01 · UGC Sunucu Kancası",
                "role": "hook",
                "duration_s": 5.0,
                "mode": "i2v",
                "director": {"camera_body": "handheld_doc", "lens": "24mm_wide", "aperture": "f2_8", "lighting": "window_diffused", "motion": "handheld_breathe", "pacing": "dynamic"},
                "prompt": f"Authentic UGC creator talking naturally to camera in a bright modern room introducing {pname}{desc_clause}, expressive genuine smile, natural eye contact and subtle hand gesture.",
                "sound": "Clear intimate close-mic human voice with subtle warm room acoustics.",
                "vo_line": h0["text"],
                "use_avatar": bool(avatar_image),
            },
            {
                "id": "ad_02_demo",
                "name": "02 · Ürün Yakın Plan Demo",
                "role": "detail",
                "duration_s": 5.0,
                "mode": "i2v",
                "director": {"camera_body": "modern_cinema", "lens": "50mm_natural", "aperture": "f1_4", "lighting": "window_diffused", "motion": "dolly_in", "pacing": "calm"},
                "prompt": f"Close-up hands-on commercial reveal of {pname}{desc_clause} in bright natural window light, crisp authentic materials, exact product geometry preserved.",
                "sound": "Natural crisp tactile product handling sound with soft upbeat acoustic guitar bed.",
                "vo_line": (
                    f"What surprised me most about {pname} is the craftsmanship and tactile finish right out of the box."
                    if is_en else
                    f"{pname} elime geçtiğinde beni en çok şaşırtan, dokusundaki kalite ve tertemiz işçiliği oldu."
                ),
                "use_avatar": False,
            },
            {
                "id": "ad_03_in_space",
                "name": "03 · Gerçek Mekânda Görünüm",
                "role": "lifestyle",
                "duration_s": 5.0,
                "mode": "i2v",
                "director": {"camera_body": "handheld_doc", "lens": "35mm_editorial", "aperture": "f2_8", "lighting": "golden_hour", "motion": "slider_lateral", "pacing": "calm"},
                "prompt": f"Warm sunlit apartment corner featuring {pname} as the centerpiece, soft afternoon shadows, inviting authentic creator-shot aesthetic.",
                "sound": "Warm cozy lifestyle ambience with subtle rhythmic finger snaps.",
                "vo_line": (
                    "It instantly makes the whole setup look curated without trying too hard."
                    if is_en else
                    "Koyduğunuz anda tüm masanın ve odanın havasını zahmetsizce bambaşka bir seviyeye taşıyor."
                ),
                "use_avatar": False,
            },
            {
                "id": "ad_04_ugc_cta",
                "name": "04 · Samimi Kapanış & CTA",
                "role": "cta",
                "duration_s": 5.0,
                "mode": "i2v",
                "director": {"camera_body": "handheld_doc", "lens": "35mm_editorial", "aperture": "f2_8", "lighting": "window_diffused", "motion": "locked_timelapse", "pacing": "single_shot"},
                "prompt": f"Confident warm closing shot showcasing {pname} alongside presenter smile, bright clean aesthetic, steady framing ready for end-card CTA.",
                "sound": "Warm friendly closing cadence with bright subtle chime.",
                "vo_line": (
                    f"Grab {pname} while stock lasts" + (f" — link on {brand_clean}." if brand_clean else " — tap the link below.")
                    if is_en else
                    f"Stoklar tükenmeden {pname} tasarımına göz atın" + (f" — {brand_clean}." if brand_clean else " — bağlantı hemen aşağıda.")
                ),
                "use_avatar": bool(avatar_image),
            },
        ]
    elif preset["id"] == "luxury_brand_20s":
        beats = [
            {
                "id": "ad_01_establish",
                "name": "01 · Sinematik Açılış",
                "role": "hook",
                "duration_s": 5.0,
                "mode": "i2v",
                "director": {"camera_body": "modern_cinema", "lens": "anamorphic", "aperture": "f2_8", "lighting": "chiaroscuro", "motion": "dolly_in", "pacing": "calm"},
                "prompt": f"Luxury cinema opening film frame revealing {pname}{desc_clause} sculpted by dramatic chiaroscuro rim light in a dark architectural gallery, subtle volumetric dust motes.",
                "sound": "Deep velvety orchestral cello swell with subtle atmospheric shimmer.",
                "vo_line": h0["text"],
                "use_avatar": False,
            },
            {
                "id": "ad_02_macro",
                "name": "02 · 100mm Makro Zanaat",
                "role": "detail",
                "duration_s": 5.0,
                "mode": "i2v",
                "director": {"camera_body": "macro_studio", "lens": "100mm_macro", "aperture": "f1_4", "lighting": "golden_hour", "motion": "macro_sweep", "pacing": "calm"},
                "prompt": f"Ultra-detailed macro glide across the silhouette and material grain of {pname}{desc_clause}, specular golden light kisses the bevels, shallow depth of field.",
                "sound": "Delicate crystalline harmonic resonance and soft breathy strings.",
                "vo_line": (
                    "True luxury lives in the quiet details you feel before you even speak."
                    if is_en else
                    "Gerçek zarafet, daha tek kelime etmeden hissedilen o kusursuz detaylarda gizlidir."
                ),
                "use_avatar": False,
            },
            {
                "id": "ad_03_orbit",
                "name": "03 · 360° Heykelsi Orbit",
                "role": "lifestyle",
                "duration_s": 5.0,
                "mode": "i2v",
                "director": {"camera_body": "modern_cinema", "lens": "50mm_natural", "aperture": "f4", "lighting": "studio_softbox", "motion": "orbit_360", "pacing": "single_shot"},
                "prompt": f"Seamless 360-degree studio turntable orbit around {pname} on travertine stone plinth, crisp museum-grade studio lighting, rock-solid geometric fidelity.",
                "sound": "Lush minimalist piano chord progression with warm low-end pulse.",
                "vo_line": (
                    f"Timeless form, unmistakable presence — {pname}."
                    if is_en else
                    f"Zamansız form, benzersiz duruş — {pname}."
                ),
                "use_avatar": False,
            },
            {
                "id": "ad_04_signature",
                "name": "04 · Marka İmza Finali",
                "role": "cta",
                "duration_s": 5.0,
                "mode": "i2v",
                "director": {"camera_body": "film_35mm", "lens": "anamorphic", "aperture": "f2_8", "lighting": "golden_hour", "motion": "crane_up", "pacing": "single_shot"},
                "prompt": f"Signature luxury closing frame pulling gracefully upward from {pname} bathed in warm amber sunset rays, organic 35mm film grain, poised space for brand emblem.",
                "sound": "Resonant cinematic final chord fading gently into silence.",
                "vo_line": (
                    f"Discover the collection" + (f" at {brand_clean}." if brand_clean else ".")
                    if is_en else
                    f"Koleksiyonu keşfedin" + (f" — {brand_clean}." if brand_clean else ".")
                ),
                "use_avatar": False,
            },
        ]
    else:  # etsy_listing_15s
        beats = [
            {
                "id": "ad_01_hero",
                "name": "01 · Vitrin İlk Bakış",
                "role": "hook",
                "duration_s": 4.0,
                "mode": "i2v",
                "director": {"camera_body": "modern_cinema", "lens": "50mm_natural", "aperture": "f2_8", "lighting": "window_diffused", "motion": "dolly_in", "pacing": "single_shot"},
                "prompt": f"Warm inviting Etsy editorial showcase opening on {pname}{desc_clause}, {h0['visual_cue']}, clean natural studio sunlight, authentic product proportions intact.",
                "sound": "Warm organic acoustic guitar pluck and gentle airy sparkle.",
                "vo_line": h0["text"],
                "use_avatar": False,
            },
            {
                "id": "ad_02_craft",
                "name": "02 · El İşçiliği Yakın Plan",
                "role": "detail",
                "duration_s": 4.0,
                "mode": "i2v",
                "director": {"camera_body": "macro_studio", "lens": "85mm_portrait", "aperture": "f1_4", "lighting": "golden_hour", "motion": "macro_sweep", "pacing": "calm"},
                "prompt": f"Intimate macro camera sweep across fine craftsmanship and surface texture of {pname}{desc_clause}, soft golden afternoon highlights, creamy bokeh background.",
                "sound": "Soft warm ambient woodcraft melody with gentle shimmer.",
                "vo_line": (
                    f"Thoughtfully crafted with attention to every curve and finish."
                    if is_en else
                    f"Her kıvrımı ve yüzeyi özenle işlenmiş, dokunduğunuzda kalitesini hissettiren tasarım."
                ),
                "use_avatar": False,
            },
            {
                "id": "ad_03_context",
                "name": "03 · Ölçek & Mekân Uyumu",
                "role": "lifestyle",
                "duration_s": 4.0,
                "mode": "i2v",
                "director": {"camera_body": "medium_format", "lens": "35mm_editorial", "aperture": "f4", "lighting": "window_diffused", "motion": "slider_lateral", "pacing": "calm"},
                "prompt": f"Lifestyle interior tabletop scene showing {pname} in true scale beside subtle linen and ceramic decor, soft window shadows, warm Scandinavian-artisan mood.",
                "sound": "Gentle uplifting lo-fi acoustic groove.",
                "vo_line": (
                    "Perfectly proportioned as a centerpiece or a meaningful gift."
                    if is_en else
                    "Hem kendi yaşam alanınız hem de unutulmaz bir hediye için kusursuz ölçü."
                ),
                "use_avatar": False,
            },
            {
                "id": "ad_04_outro",
                "name": "04 · Satın Alma Finali",
                "role": "cta",
                "duration_s": 4.0,
                "mode": "i2v",
                "director": {"camera_body": "modern_cinema", "lens": "50mm_natural", "aperture": "f4", "lighting": "studio_softbox", "motion": "orbit_360", "pacing": "single_shot"},
                "prompt": f"Balanced commercial hero shot of {pname} rotating gracefully in clean warm studio lighting, crisp silhouette with clear headroom for Etsy badge and title.",
                "sound": "Warm conclusive acoustic chord and subtle chime.",
                "vo_line": (
                    f"Order {pname} today" + (f" from {brand_clean}." if brand_clean else " — ready to ship.")
                    if is_en else
                    f"{pname} siparişinizi hemen oluşturun" + (f" — {brand_clean}." if brand_clean else " — özenli paketleme ile kapınızda.")
                ),
                "use_avatar": False,
            },
        ]

    # Yönetmen optiklerini normalize et
    for b in beats:
        b["director"] = director_mod.normalize_director(b.get("director")) or {}

    full_vo = " ".join(b["vo_line"].strip() for b in beats if b.get("vo_line"))
    badges = _extract_badges(desc_clean, eff_lang, price_tag=price_tag)

    return {
        "product_name": pname,
        "description": desc_clean,
        "brand_name": brand_clean,
        "price_tag": price_tag,
        "url": url or "",
        "url_info": url_info,
        "goal": preset["id"],
        "preset": preset,
        "aspect": eff_aspect,
        "dimensions": list(ASPECT_DIMENSIONS[eff_aspect]),
        "lang": eff_lang,
        "product_image": product_image or "",
        "avatar_image": avatar_image or "",
        "recommended_model": preset["recommended_model"],
        "default_seedvr2": bool(preset.get("default_seedvr2", False)),
        "est_cu": preset["est_cu"],
        "hooks": hooks,
        "selected_hook": "hook_a",
        "shots": beats,
        "full_vo_script": full_vo,
        "overlay_badges": badges,
    }


def apply_campaign(
    project_dir: str | Path,
    campaign: dict[str, Any],
    *,
    selected_hook: str = "hook_a",
    product_image: Optional[str] = None,
    avatar_image: Optional[str] = None,
    synthesize_vo: bool = False,
    voice: Optional[str] = None,
    create_overlay: bool = True,
    enable_auto_edit: bool = True,
    seedvr2_4k: bool = False,
    replace_existing: bool = False,
) -> dict[str, Any]:
    """Click-to-Ad önizlemesini doğrulanmış Shot + 0 CU Ses + Overlay + AutoEdit olarak projeye yazar."""
    root = Path(project_dir).resolve()
    ensure_layout(root)
    load_project(root)

    raw = json.loads((root / PROJECT_FILE).read_text(encoding="utf-8"))

    # Projeyi uygun video motoruna ve en/boy oranına ayarla
    aspect = str(campaign.get("aspect") or "")
    if aspect in ASPECT_DIMENSIONS:
        w, h = ASPECT_DIMENSIONS[aspect]
        raw["width"] = w
        raw["height"] = h

    rec_model = str(campaign.get("recommended_model") or "ltx25")
    if raw.get("model") not in ADAPTERS or (raw.get("model") == "infinitetalk" and rec_model != "infinitetalk"):
        raw["model"] = rec_model if rec_model in ADAPTERS else "ltx25"
    video_model = raw["model"]
    model_audio = bool(get_adapter(video_model).MANIFEST.get("audio"))

    hooks = list(campaign.get("hooks") or [])
    chosen_hook = next((hk for hk in hooks if hk.get("id") == selected_hook), hooks[0] if hooks else None)

    eff_prod = (product_image if product_image is not None else campaign.get("product_image") or "").strip()
    eff_avatar = (avatar_image if avatar_image is not None else campaign.get("avatar_image") or "").strip()

    # İlk kare seçilmediyse projedeki ilk görseli bul; o da yoksa 0 CU temiz stüdyo tuvali oluştur
    if not eff_prod:
        for folder in ("04_assets/keyframes", "04_assets/references"):
            cand_dir = root / folder
            if cand_dir.is_dir():
                imgs = sorted(p for p in cand_dir.iterdir() if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp"))
                if imgs:
                    eff_prod = f"{folder}/{imgs[0].name}"
                    break
    if not eff_prod:
        from PIL import Image
        canvas_rel = "04_assets/keyframes/ad_hero_canvas.png"
        canvas_abs = root / canvas_rel
        canvas_abs.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (int(raw.get("width") or 896), int(raw.get("height") or 1120)), (236, 232, 224)).save(canvas_abs, "PNG")
        eff_prod = canvas_rel

    # İsteğe bağlı 0 CU yerel dış ses sentezi
    vo_result: dict[str, Any] | None = None
    vo_rel: str | None = None
    beats = list(campaign.get("shots") or [])
    if not beats:
        raise ProjectError("Kampanyada en az bir sahne (shot) bulunmalıdır")

    # İlk sahnenin VO satırını seçilen kancaya göre güncelle
    if chosen_hook and beats:
        beats = [dict(b) for b in beats]
        if chosen_hook.get("text"):
            beats[0]["vo_line"] = chosen_hook["text"]

    full_vo_script = str(campaign.get("full_vo_script") or "").strip()
    if chosen_hook and beats:
        # Kullanıcı özel metin yazmadıysa seçili kancayla güncel VO derle
        composed_vo = " ".join(str(b.get("vo_line") or "").strip() for b in beats if str(b.get("vo_line") or "").strip())
        if composed_vo:
            full_vo_script = composed_vo

    if synthesize_vo and full_vo_script:
        lang = str(campaign.get("lang") or "tr")
        vo_result = vo_mod.synthesize_voiceover(
            root,
            full_vo_script,
            output_id="ad_voiceover",
            voice=voice,
            lang=lang,
        )
        vo_rel = vo_result["path"]

    shots = [] if replace_existing else list(raw.get("shots") or [])
    existing_ids = {s["id"] for s in shots if isinstance(s, dict) and s.get("id")}
    created_shots: list[str] = []

    use_seedvr2 = bool(seedvr2_4k or campaign.get("default_seedvr2"))

    for idx, beat in enumerate(beats):
        sid = _unique_id(existing_ids, str(beat.get("id") or f"ad_{idx + 1:02d}"))
        prompt = str(beat.get("prompt") or "").strip()
        if idx == 0 and chosen_hook and chosen_hook.get("visual_cue"):
            cue = str(chosen_hook["visual_cue"])
            if cue not in prompt:
                prompt = f"{prompt} {cue}."
        dir_cfg = director_mod.normalize_director(beat.get("director"))
        if dir_cfg:
            prompt = director_mod.apply_director_prompt(prompt, dir_cfg, kind="video")
        sound = str(beat.get("sound") or "").strip()
        if model_audio and sound:
            prompt = f"{prompt}\n{sound}"

        use_av = bool(beat.get("use_avatar")) and bool(eff_avatar)
        first_ref = eff_avatar if use_av else eff_prod
        mode = str(beat.get("mode") or "i2v")
        if mode not in ("i2v", "flf2v", "l2v", "ref", "control"):
            mode = "i2v"

        dur = float(beat.get("duration_s") or 4.0)
        s_rec: dict[str, Any] = {
            "id": sid,
            "name": str(beat.get("name") or f"Reklam Plan {idx + 1}")[:64],
            "mode": mode,
            "length": _snap_frames_for_model(video_model, dur),
            "prompt": prompt,
        }
        if first_ref and mode in ("i2v", "flf2v"):
            s_rec["first"] = first_ref
        if dir_cfg:
            s_rec["director"] = dir_cfg
        if (video_model == "infinitetalk" or use_av) and vo_rel:
            s_rec["audio"] = vo_rel
        if use_seedvr2:
            s_rec["post"] = {
                "upscaler": "seedvr2",
                "upscale": 2.0,
                "seedvr2_model": "3b_fp8",
                "seedvr2_batch": 5,
                "color_grade": "cinematic_film",
            }
        shots.append(s_rec)
        created_shots.append(sid)

    raw["shots"] = shots

    # İsteğe bağlı AutoEdit çoklu oran + dış ses kurulumu
    if enable_auto_edit:
        preset = CAMPAIGN_PRESETS.get(str(campaign.get("goal") or ""), CAMPAIGN_PRESETS["etsy_listing_15s"])
        edit_cfg = dict(raw.get("edit") or {})
        edit_cfg.update({
            "enabled": True,
            "aspects": list(preset.get("export_aspects") or ["9:16", "4:5"]),
            "transition": "fade",
            "transition_s": 0.35,
            "end_card": True,
        })
        if vo_rel:
            edit_cfg["voiceover"] = {"engine": "file", "file": vo_rel}
            edit_cfg["music_volume"] = 0.25
        raw["edit"] = edit_cfg

    Project.model_validate(raw)
    tmp = root / (PROJECT_FILE + ".tmp")
    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(root / PROJECT_FILE)

    # İsteğe bağlı 0 CU Etsy / Reklam rozet PNG katmanı
    overlay_res: dict[str, Any] | None = None
    if create_overlay:
        pname = str(campaign.get("product_name") or raw.get("project") or "Product")
        badges = [str(b) for b in (campaign.get("overlay_badges") or []) if str(b).strip()]
        ov_id = re.sub(r"[^A-Za-z0-9_\-]", "_", f"ad_{campaign.get('goal') or 'badge'}")[:40]
        try:
            overlay_res = overlay_gen.create_project_overlay(
                root,
                ov_id,
                style="etsy_badge",
                title=pname[:48],
                subtitle=str(campaign.get("brand_name") or (chosen_hook["label"] if chosen_hook else ""))[:64],
                ribbon=str(campaign.get("price_tag") or ("NEW" if campaign.get("lang") == "en" else "ÖZEL")),
                badges=badges[:3],
            )
        except ProjectError:
            overlay_res = None

    return {
        "project": raw.get("project"),
        "goal": campaign.get("goal"),
        "selected_hook": chosen_hook["id"] if chosen_hook else selected_hook,
        "created_shots": created_shots,
        "voiceover": vo_result,
        "overlay": overlay_res,
        "auto_edit_enabled": bool(enable_auto_edit),
        "seedvr2_4k": use_seedvr2,
        "model": video_model,
        "aspect": aspect or f"{raw['width']}x{raw['height']}",
    }
