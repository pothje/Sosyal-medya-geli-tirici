"""Proje dogrulama, kalite denetimi (lint), hata siniflandirma ve rehber uretimi."""
from __future__ import annotations

import re
from pathlib import Path
from typing import Optional

from . import photo as photo_mod
from .catalog import ADAPTERS, PHOTO_ADAPTERS, get_adapter
from .orchestrator import NO_CAPACITY
from .project import Project

GUIDE_FILE = "PROJE_REHBERI.md"


class ApiError(Exception):
    def __init__(self, status: int, message: str, details: Optional[list[str]] = None):
        super().__init__(message)
        self.status, self.message, self.details = status, message, details or []


ERROR_PATTERNS = (
    ("cancelled", ("kullanici iptal",)),
    ("no_capacity", (NO_CAPACITY, "Service Unavailable")),
    ("gpu_mismatch", ("gpu_mismatch",)),
    ("ram_mismatch", ("ram_mismatch",)),
    ("disk_mismatch", ("disk_mismatch",)),
    ("hf_auth", ("hf_auth", "GatedRepo", "401 Client Error", "403 Client Error")),
    ("hf_error", ("hf_repo_error", "hf_file_missing", "agirlik indirilemedi", "429")),
    ("not_logged_in", ("authorization code", "Enter the authorization", "invalid_grant", "Reauthentication")),
    ("no_cli", ("Colab CLI bulunamadi",)),
    ("session_lost", ("beklenmedik sekilde kapandi",)),
    ("timeout", ("azami oturum suresi",)),
    ("budget", ("butce asildi",)),
    ("interrupted", ("Program kapandığında",)),
    ("start_failed", ("baslatilamadi",)),
    ("claude", ("Claude",)),
    ("out_of_memory", ("out of memory", "OutOfMemory", "CUDA error")),
)


def classify_error(text: Optional[str]) -> Optional[str]:
    """Hata metnini arayuzun anlamli bir uyari gosterebilecegi bir koda cevirir."""
    if not text:
        return None
    for code, needles in ERROR_PATTERNS:
        if any(n in text for n in needles):
            return code
    return "unknown"


def write_guide(project_dir: Path, model: str) -> None:
    """Projede hangi dosyanin nereye konacagini anlatan kisa rehber (kullanici ve Claude icin)."""
    m = get_adapter(model).MANIFEST
    c = m["constraints"]
    warn = m["license"].get("warning")
    if model in PHOTO_ADAPTERS:
        spec_line = (
            f"Model: **{m['display_name']}** (yalnız fotoğraf, en fazla {c.get('max_refs', 10)} referans, "
            f"boyutlar {c['dim_multiple']}'nin katı)."
        )
    else:
        spec_line = (
            f"Model: **{m['display_name']}** ({c['fps']} fps, {'sesli' if m.get('audio') else 'sessiz'}). "
            f"Kare sayısı {c['frame_step']}n+{c['frame_base']} ({c['min_frames']}..{c['max_frames']}); "
            f"genişlik ve yükseklik {c['dim_multiple']}'nin katı."
        )
    text = f"""# {project_dir.name} — proje rehberi

Bu klasör bir Colab Video Studio projesidir. {spec_line}
Aşağıdaki düzeni bozma; program ve Claude dosyaları burada arar.

| Ne | Nereye | Not |
|---|---|---|
| Shot listesi, prompt'lar, ayarlar | `project.json` | Elle düzenlemek yerine programı ya da Claude'u kullan |
| İlk / son kareler | `04_assets/keyframes/` | PNG/JPG/WEBP; shot'ta `first` / `last` olarak seçilir |
| Görünüm referansları | `04_assets/references/` | `mode: control` için `ref`, şeffaf PNG bindirmeler |
| Kontrol videoları (derinlik/graybox) | `04_assets/blender_graybox/` | MP4; shot'ta `control` |
| Blender sahneleri | `04_assets/blender_scenes/` | `.blend`, görseller dosyaya gömülü; "Colab'da render et" kareleri keyframes'e indirir |
| Üretilen klipler | `05_outputs/renders/` | Program yazar; silme, taşıma |
| Klip notları | `05_outputs/feedback_notes.json` | Programdaki "Notlar" bölümü yazar |
| Çalıştırma günlükleri | `05_outputs/logs/` | Sorun olursa buraya bakılır |

Lisans: {m['license']['name']}{' — ' + warn if warn else ''}
"""
    (project_dir / GUIDE_FILE).write_text(text, encoding="utf-8")


def is_photo_only(model: str) -> bool:
    """Proje modeli bir fotograf modeliyse proje yalniz Sahne + Fotograf asamalarindan olusur (video yok)."""
    return model in PHOTO_ADAPTERS


def project_errors(project: Project) -> list[str]:
    """Model kisitlari: video projesinde video adaptoru + (varsa) fotograf kayitlari; fotograf projesinde yalniz kayitlar."""
    if is_photo_only(project.model):
        errs = ["fotoğraf projesinde shot olmaz (video için ayrı bir video projesi aç)"] if project.shots else []
    elif project.model in ADAPTERS:
        errs = list(get_adapter(project.model).validate(project))
    else:
        return [f"bilinmeyen model: {project.model}"]
    if project.photos:
        errs += photo_mod.photo_adapter(project).validate(project)
    return errs


_LOCK_PRODUCT_RE = re.compile(r"\b(puzzle|jigsaw|artwork|printed|print|pieces|box lid)\b", re.I)
_NEG_PHRASE_RE = re.compile(r"\b(no hands|without hands|no people|never|don't|do not|no text|no watermark|no logos|no clutter)\b", re.I)
_FLUX_NEG_RE = re.compile(r"\b(no text|no logos|no watermark|no clutter|no hands|without hands|no people)\b", re.I)
_FLUX_BUZZ_RE = re.compile(r"\b(8k|masterpiece|photorealistic|ultra[\s-]?realistic|stunning|hyperrealistic)\b", re.I)
_WOOD_HONESTY_RE = re.compile(r"\b(carved\s+into\s+wood|engraved\s+into\s+wood|wood[\s-]?carved)\b", re.I)
_MACRO_REF_RE = re.compile(r"(macro|makro|piece_3d|single_piece)", re.I)
_STATIC_NEG_RE = re.compile(r"(静态|静止|\bstatic\b|\bstill frame\b|\bstill image\b)", re.I)
_GRAYBOX_RE = re.compile(r"\b(graybox|greybox|clay render|3d render|blender|untextured)\b", re.I)
_REF_TAG_RE = re.compile(r"<ref_image_\d+>")
_NEG_AUDIO_RE = re.compile(r"\b(no sound|no audio|no music|mute audio|without sound)\b", re.I)


def lint_project(project: Project) -> list[str]:
    """Kaliteyi dusuren bilinen istem/ayar tuzaklarini uretimden once yakalar (engellemez, uyarir)."""
    warns: list[str] = []
    if project.model == "minimax_h3":
        warns.append("model:minimax_h3: Ticari lisans ABD, AB, BK ve Güney Kore'de yasaktır (Madde V.4); Etsy için ltx25 veya wan22 önerilir")
    for ph in project.photos:
        if ph.lock and _LOCK_PRODUCT_RE.search(ph.prompt):
            warns.append(f"photo:{ph.id}: ürün kilidi açıkken prompt ürünü tarif ediyor (ikinci ürün çizilebilir)")
        if len(ph.prompt.strip()) < 45:
            warns.append(f"photo:{ph.id}: fotoğraf promptu çok kısa (<45 karakter)")
        # Higgsfield ACTIVE REFERENCES kurali: ayni <ref_image_k> etiketi promptta en fazla 1 kez gecmeli
        seen_tags: dict[str, int] = {}
        for tg in _REF_TAG_RE.findall(ph.prompt):
            seen_tags[tg] = seen_tags.get(tg, 0) + 1
        dups = [tg for tg, cnt in seen_tags.items() if cnt > 1]
        if dups:
            warns.append(f"photo:{ph.id}: aynı referans etiketi birden fazla kez tekrarlandı ({', '.join(dups)}); her referansı promptta yalnızca 1 kez anın")
        if not ph.retouch:
            if _FLUX_NEG_RE.search(ph.prompt):
                warns.append(f"photo:{ph.id}: FLUX 3'te negatif ifade yerine olumlu 'yerine koyma' dili kullanın (ör. 'clear open tabletop')")
            if _FLUX_BUZZ_RE.search(ph.prompt):
                warns.append(f"photo:{ph.id}: '8k/masterpiece/photorealistic/stunning' yerine lens, diyafram, pencere ışığı ve yüzey dokusu yazın")
            if _WOOD_HONESTY_RE.search(ph.prompt) and "wooden" not in str(getattr(project, "notes", None) or "").lower():
                warns.append(f"photo:{ph.id}: Etsy dürüstlük kapısı — karton yapboz için 'carved/engraved into wood' yerine 'printed onto' kullanın")
        else:
            if any(_MACRO_REF_RE.search(str(r)) for r in (ph.retouch.refs or [])):
                warns.append(f"photo:{ph.id}: cerrahi rötuşta makro parça referansı vermek geniş sahnede parçaları aşırı büyütebilir; düz baskı görseli verin")
    for s in project.shots:
        r = project.resolved(s)
        if _NEG_AUDIO_RE.search(s.prompt):
            warns.append(f"shot:{s.id}: sessiz/müziksiz çekim için 'no sound/no music' yerine yalnızca diegetik ortam sesleri yazın veya ses kanalını kapatın")
        if project.model == "wan22":
            preset = r.get("preset") or "full"
            if preset == "fast" and _NEG_PHRASE_RE.search(s.prompt) and not (r.get("nag") or 0):
                warns.append(f"shot:{s.id}: Wan hızlı modda olumsuz istek için 'nag: 5.0' önerilir")
            if r.get("negative") and _STATIC_NEG_RE.search(str(r["negative"])):
                warns.append(f"shot:{s.id}: negatif promptta durağanlık yasağı (static/静态) kamerayı bozabilir")
        elif project.model == "ltx25" and s.mode == "control" and _GRAYBOX_RE.search(s.prompt):
            warns.append(f"shot:{s.id}: LTX kontrol modunda 'graybox/clay/3D' sözcükleri sahneyi gri bırakabilir")
        elif project.model == "kandinsky6":
            if s.prompt.count("<S>") != s.prompt.count("<E>"):
                warns.append(f"shot:{s.id}: Kandinsky 6.0 konuşma etiketleri (<S>...<E>) dengesiz")
            if max(project.width, project.height) > 960 and not (s.upscale_2k or "vsr2_fullhd" in (project.components or [])):
                warns.append(f"shot:{s.id}: Kandinsky 6.0 taban 480×864 / 864×480 çözünürlükte en hızlıdır; 1080p için 'vsr2_fullhd' (VSR 2.0) açın")
    return warns


def profile_repos(profile: dict) -> set[str]:
    """Bir agirlik profilinin dokundugu butun Hugging Face depolari (ana depo + dosyaya ozel depolar)."""
    repos = {profile["repo"]}
    for value in profile.values():
        groups = value.values() if isinstance(value, dict) else [value]
        for group in groups:
            stack = [group]
            while stack:
                item = stack.pop()
                if isinstance(item, dict):
                    if isinstance(item.get("repo"), str):
                        repos.add(item["repo"])
                    stack.extend(item.values())
                elif isinstance(item, list):
                    stack.extend(item)
    return repos
