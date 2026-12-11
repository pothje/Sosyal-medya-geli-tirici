"""project.json semasi: bir projenin tek dogruluk kaynagi.

minimax-h3 reposundaki shots.json'un ust kumesi. Modele ozgu kisitlar (kare formulu,
cozunurluk boleni) burada degil, adaptorde denetlenir.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

PROJECT_FILE = "project.json"
KEYFRAME_DIR = "04_assets/keyframes"
RENDER_DIR = "05_outputs/renders"
DRAFT_DIR = "05_outputs/drafts"            # taslak klipler: <shot>__s<seed>.mp4 (tam klibin ustune yazmaz)
DRAFT_SEP = "__s"
LOG_DIR = "05_outputs/logs"
SCENE_DIR = "04_assets/blender_scenes"
CONTROL_DIR = "04_assets/blender_graybox"
BLENDER_OUT_DIR = "05_outputs/blender"
LAYOUT = (
    "04_assets/designs",
    "04_assets/keyframes",
    "04_assets/references",
    "04_assets/blender_graybox",
    "04_assets/blender_scenes",
    "04_assets/audio",
    "05_outputs/blender",
    "05_outputs/drafts",
    "05_outputs/renders",
    "05_outputs/logs",
)


class ProjectError(Exception):
    """Kullaniciya gosterilecek proje hatasi."""


# Modlar modelden bagimsiz adlandirilir. Eski H3/K6 adlari (sonu 'a' = sesli) takma ad olarak kabul edilir.
MODE_ALIASES = {"i2va": "i2v", "i2av": "i2v", "t2av": "t2v", "t2va": "t2v", "fl2va": "flf2v", "fl2v": "flf2v", "l2va": "l2v"}
Mode = Literal["i2v", "t2v", "flf2v", "l2v", "ref", "control"]

# Bir modun kullandigi girdiler: (zorunlu, istege bagli)
MODE_INPUTS = {
    "i2v": (("first",), ()),
    "t2v": ((), ()),                           # yalniz metinden sesli video (Kandinsky 6.0 T2VA)
    "flf2v": (("first", "last"), ()),
    "l2v": (("last",), ()),
    "ref": (("ref",), ()),                    # referans gorselden video (ilk kare yok; coklu refs desteklenir)
    "control": (("control",), ("ref",)),      # kontrol videosu (orn. graybox derinlik) + gorunum referansi
}
DELIVER_DIR = "05_outputs/gorseller"
# Girdi turune gore, proje kokunden sonra bakilacak klasorler
SEARCH_DIRS = {
    "first": (DELIVER_DIR, "04_assets/keyframes"),
    "last": (DELIVER_DIR, "04_assets/keyframes"),
    "ref": ("04_assets/designs", "04_assets/references", DELIVER_DIR, "04_assets/keyframes"),
    "control": ("04_assets/blender_graybox",),
    "mask": ("04_assets/blender_graybox", "04_assets/keyframes", "04_assets/references"),
    "audio": ("04_assets/audio",),
}

# Ornekleme ayarlari: projede verilmeyenler adaptorun model varsayilanindan gelir.
SETTING_KEYS = ("steps", "seed", "sampler", "scheduler", "cfg", "shift", "split_step", "preset", "negative", "nag")

_TR_LOWER_MAP = str.maketrans({"İ": "i", "I": "ı", "Ç": "ç", "Ğ": "ğ", "Ö": "ö", "Ş": "ş", "Ü": "ü", "Â": "â", "Î": "î", "Û": "û"})
_HANDLE_BODY_KEEP_RE = re.compile(r"[^0-9a-zçğıöşüâîû_]+")
_LEADING_INDEX_RE = re.compile(r"^\d+[_\-\s.]+")


def _tr_lower(text: str) -> str:
    return text.translate(_TR_LOWER_MAP).lower()


def slugify_ref_handle(raw: str, taken: set[str] | None = None) -> str:
    """Referans dosya yolu ya da adından insansı Türkçe `@etiket` üretir (örn. 'Şömine 1' -> '@şömine1')."""
    s = str(raw or "").strip().lstrip("@")
    if "/" in s or "\\" in s:
        s = Path(s).stem
    elif "." in s:
        stem, ext = s.rsplit(".", 1)
        if ext.lower() in ("png", "jpg", "jpeg", "webp", "bmp", "tiff", "mp4", "mov", "webm"):
            s = stem
    s = _tr_lower(s)
    s = _LEADING_INDEX_RE.sub("", s)
    s = s.replace("-", "_")
    s = _HANDLE_BODY_KEEP_RE.sub("", s).strip("_")
    s = re.sub(r"_{2,}", "_", s)
    if not s:
        s = "gorsel"
    base = f"@{s}"
    if not taken or base not in taken:
        return base
    n = 2
    while f"{base}{n}" in taken:
        n += 1
    return f"{base}{n}"


def _handle_boundary_pattern(handle: str) -> re.Pattern[str]:
    clean = handle if handle.startswith("@") else f"@{handle}"
    return re.compile(
        rf"(?<![0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû_]){re.escape(clean)}(?![0-9A-Za-zÇĞIÖŞÜçğıöşüÂÎÛâîû_])",
        re.IGNORECASE,
    )


def prompt_mentions_handle(prompt: str, handle: str) -> bool:
    return bool(prompt and handle and _handle_boundary_pattern(handle).search(prompt))


class Settings(BaseModel):
    model_config = ConfigDict(extra="allow")
    steps: Optional[int] = Field(None, ge=1, le=200)
    seed: Optional[int] = None
    sampler: Optional[str] = None
    scheduler: Optional[str] = None
    cfg: Optional[float] = Field(None, ge=0)
    shift: Optional[float] = Field(None, ge=0)
    split_step: Optional[int] = Field(None, ge=1)
    preset: Optional[str] = None       # ornegin 'full' | 'fast' (anlami adaptore gore)
    negative: Optional[str] = None
    nag: Optional[float] = Field(None, ge=0, le=50)     # Normalized Attention Guidance (cfg=1'de negatif istem)


class Defaults(Settings):
    pass


class ShotComposite(BaseModel):
    """Kategori B otomatik video urun kilidi (Blender beauty + mask + opsiyonel shadow + SAM2 occluder)."""
    model_config = ConfigDict(extra="forbid")
    beauty: str = Field(min_length=1)
    mask: str = Field(min_length=1)
    shadow: Optional[str] = None
    occluder_mask: Optional[str] = None
    shadow_strength: float = Field(0.65, ge=0.0, le=1.0)
    grain: float = Field(0.35, ge=0.0, le=1.0)
    temporal_smooth: float = Field(0.72, ge=0.0, le=0.95)
    relight: bool = True


class ShotPost(BaseModel):
    """Otomatik Colab video post-produksiyon ayarlari (Lanczos veya SeedVR2 4K difuzyon buyutme)."""
    model_config = ConfigDict(extra="forbid")
    deflicker: bool = False
    upscale: float = Field(1.0, ge=1.0, le=4.0)
    upscaler: Literal["lanczos", "seedvr2"] = "lanczos"
    seedvr2_model: Literal["3b_fp8", "7b_fp8"] = "3b_fp8"
    seedvr2_batch: int = Field(5, ge=1, le=21)
    target_fps: Optional[int] = Field(None, ge=12, le=60)
    color_grade: Literal["none", "warm_etsy", "clean_studio", "cinematic_film", "crisp_editorial"] = "none"
    sharpen: float = Field(0.0, ge=0.0, le=1.5)

    def active(self) -> bool:
        return bool(self.deflicker or self.upscale > 1.01 or self.target_fps or self.color_grade != "none" or self.sharpen > 0.01)


class VoiceLine(BaseModel):
    """Tek seslendirme satırı (yerel VoiceStudio/TTS veya içe aktarılan dosya)."""
    model_config = ConfigDict(extra="forbid")
    id: str = Field(default="line_1", max_length=64)
    text: str = ""
    voice: Optional[str] = None
    file: Optional[str] = None
    start_s: Optional[float] = Field(None, ge=0.0)


class VoiceTrack(BaseModel):
    """Dış ses kanalı ayarları (C13a)."""
    model_config = ConfigDict(extra="forbid")
    lines: list[VoiceLine] = Field(default_factory=list)
    file: Optional[str] = None
    engine: Literal["auto", "file", "voicestudio", "breeze_tts", "macos_say", "edge_tts"] = "auto"
    voice: Optional[str] = None
    lang: Literal["tr", "en"] = "tr"


class CaptionsConfig(BaseModel):
    """Sosyal medya altyazı yakma ayarları (ASS, 0 CU)."""
    model_config = ConfigDict(extra="forbid")
    enabled: bool = False
    timing: Literal["lines", "transcribe"] = "lines"
    burn_in: bool = True


class AutoEdit(BaseModel):
    """Otomatik final kurgu ayarlari (yerel 0 CU veya tek tikla coklu-oran Etsy + Sosyal cikti)."""
    model_config = ConfigDict(extra="forbid")
    enabled: bool = True
    transition: Literal["cut", "fade"] = "fade"
    transition_s: float = Field(0.4, ge=0.1, le=1.5)
    keep_audio: bool = True
    music: Optional[str] = None
    music_volume: float = Field(0.25, ge=0.0, le=1.0)
    music_duck_db: float = Field(-12.0, ge=-30.0, le=0.0)
    clip_audio_volume: Optional[float] = Field(None, ge=0.0, le=1.0)
    voiceover: Optional[VoiceTrack] = None
    captions: Optional[CaptionsConfig] = None
    targets: Optional[list[Literal["etsy", "social"]]] = None
    beat_sync: bool = False
    end_card: bool = False
    end_card_s: float = Field(2.5, ge=1.0, le=8.0)
    aspects: list[str] = Field(default_factory=lambda: ["source"])
    fit: Literal["crop", "blur"] = "crop"


class Shot(Settings):
    id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,63}$")
    name: Optional[str] = None
    mode: Mode = "i2v"
    length: Optional[int] = Field(None, ge=1)
    first: Optional[str] = None
    last: Optional[str] = None
    control: Optional[str] = None      # kontrol videosu (mode='control')
    ref: Optional[str] = None          # birincil referans gorseli (mode='ref' zorunlu; mode='control' istege bagli)
    refs: list[str] = Field(default_factory=list, max_length=9)         # coklu referans gorselleri (<Picture 1..9>)
    ref_tags: dict[str, str] = Field(default_factory=dict)              # yapiskan etiket haritasi: {dosya_yolu: "<Picture N>"}
    ref_handles: dict[str, str] = Field(default_factory=dict)           # insansi @etiket haritasi: {dosya_yolu: "@somine1"}
    ref_videos: list[str] = Field(default_factory=list, max_length=3)   # referans videolari (<Video 1..3>)
    ref_audios: list[str] = Field(default_factory=list, max_length=3)   # referans sesleri (<Audio 1..3>)
    mask: Optional[str] = None                                          # istege bagli kontrol/inpainting maskesi (VACE / kompozit)
    audio: Optional[str] = None                                         # konusma / dudak senkronu ses dosyasi (InfiniteTalk / seslendirme)
    audio_caption: Optional[str] = None                                 # Kandinsky 6.0 ses/ortam tarifi (<AUDCAP>...<ENDAUDCAP>)
    audio_lock: bool = False                                            # MiniMax-H3 Native Exact-Audio Lock: kullanici sesini AV latente kilitler
    realism_people: Optional[bool] = None                               # Shot bazli insan/yuz gercekcilik LoRA (None=otomatik: 4-adim AnyFlow2'de kapali, full'da proje ayarini izler)
    upscale_2k: Optional[bool] = None                                   # Shot bazli 2-Asama Latent x2 + Regenerate-2K refiner (None=proje ayarini izler)
    chained_from: Optional[str] = None                                  # kesintisiz klip zincirleme: onceki shot kimligi
    ref_image_size: Optional[Literal["match", "max"]] = None            # MiniMax H3 ref2va referans cozunurluk modu
    scene_id: Optional[str] = None                                      # Scene Builder kayit bagi
    director: Optional[dict] = None                                     # Sinema Yonetmeni optik/kamera profili
    camera_lora: Optional[str] = None                                   # Opsiyonel Camera Control LoRA dosya/anahtar adi (Wan 2.2 / LTX-2.5)
    camera_lora_strength: Optional[float] = Field(None, ge=0.0, le=2.0) # Camera LoRA etki gucu (varsayilan 0.85)
    ic_lora: Optional[str] = None                                       # LTX-2.5 IC-LoRA modu (ic_layout, ic_ingredients, ic_ripple, ic_union_control, ic_in_outpaint, ic_clean_plate, ic_day_to_night, ic_sdr_to_hdr)
    control_lora_strength: Optional[float] = Field(None, ge=0.0, le=2.0)
    control_guide_strength: Optional[float] = Field(None, ge=0.0, le=2.0)
    end_guide_strength: Optional[float] = Field(None, ge=0.0, le=2.0)   # FLF2V son kare gucu (urun icin 0.9 onerilir)
    keyframes: list[dict] = Field(default_factory=list, max_length=8)   # LTX-2.5 coklu anahtar kare: [{"frame_idx": 64, "image": "kf64.png"}]
    live_preview: bool = False                                          # taeltx2_3 canli adim onizlemesi
    cloud_engine: Optional[str] = None                                  # Opsiyonel BYOK Frontier API motoru (orn. fal_kling_v4, gemini_veo_3_1)
    composite: Optional[ShotComposite] = None                           # otomatik Kategori B urun kilidi
    post: Optional[ShotPost] = None                                     # shot bazli otomatik post-produksiyon
    prompt: str = Field(min_length=1)

    @model_validator(mode="before")
    @classmethod
    def _normalize_mode(cls, data):
        if isinstance(data, dict) and data.get("mode") in MODE_ALIASES:
            data = {**data, "mode": MODE_ALIASES[data["mode"]]}
        return data

    def all_refs(self) -> list[str]:
        """Birincil `ref` + coklu `refs` listesini sira koruyarak tekillestirir (en fazla 9)."""
        out: list[str] = []
        for r in ([self.ref] if self.ref else []) + list(self.refs or []):
            if r and r not in out:
                out.append(r)
        return out[:9]

    def resolved_ref_tags(self) -> list[tuple[str, str]]:
        """Her referans gorseli icin yapiskan <Picture N> etiketini doner (tanimsizsa 1-tabanli konum)."""
        refs = self.all_refs()
        explicit = self.ref_tags or {}
        taken = {
            v.strip()
            for k, v in explicit.items()
            if k in refs and isinstance(v, str) and re.fullmatch(r"<Picture [1-9]\d*>", v.strip())
        }
        used: set[str] = set()
        out: list[tuple[str, str]] = []
        for idx, r in enumerate(refs, 1):
            raw = explicit.get(r)
            if isinstance(raw, str) and re.fullmatch(r"<Picture [1-9]\d*>", raw.strip()):
                tag = raw.strip()
            else:
                n = idx
                while f"<Picture {n}>" in used or f"<Picture {n}>" in taken:
                    n += 1
                tag = f"<Picture {n}>"
            used.add(tag)
            out.append((r, tag))
        return out

    def resolved_ref_handles(self) -> list[tuple[str, str]]:
        """Her referans gorseli icin benzersiz insansi `@etiket` doner (tanimsizsa dosya adindan)."""
        refs = self.all_refs()
        explicit = self.ref_handles or {}
        used: set[str] = set()
        out: list[tuple[str, str]] = []
        for r in refs:
            raw = explicit.get(r)
            handle = slugify_ref_handle(raw if (isinstance(raw, str) and raw.strip()) else r, used)
            used.add(handle)
            out.append((r, handle))
        return out

    @model_validator(mode="after")
    def _inputs_match_mode(self):
        required, _ = MODE_INPUTS[self.mode]
        missing = []
        for k in required:
            if k == "ref":
                if not self.all_refs():
                    missing.append(k)
            elif not getattr(self, k):
                missing.append(k)
        if missing:
            raise ValueError(f"{self.id}: {self.mode} icin {', '.join(repr(k) for k in missing)} gerekli")
        return self

    def frames(self) -> dict[str, Optional[str]]:
        """Bu modda gercekten kullanilan girdiler (kare, kontrol videosu, coklu referans, maske)."""
        required, optional = MODE_INPUTS[self.mode]
        out: dict[str, Optional[str]] = {}
        for k in required + optional:
            if k == "ref":
                all_r = self.all_refs()
                out["ref"] = all_r[0] if all_r else None
                for i, extra in enumerate(all_r[1:], 1):
                    out[f"ref_{i}"] = extra
            else:
                out[k] = getattr(self, k)
        if self.mode in ("ref", "control"):
            for i, rv in enumerate(self.ref_videos or []):
                if rv:
                    out[f"ref_video_{i}"] = rv
            for i, ra in enumerate(self.ref_audios or []):
                if ra:
                    out[f"ref_audio_{i}"] = ra
            if self.mask:
                out["mask"] = self.mask
        if self.audio:
            out["audio"] = self.audio
        for ki, kf in enumerate(self.keyframes or []):
            if isinstance(kf, dict) and kf.get("image"):
                out[f"kf_{ki}"] = str(kf["image"])
        return out


ID_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,63}$"


class Render(BaseModel):
    """Bir Blender sahnesinden alinacak tek cikti: kare (PNG) ya da video (MP4).

    Hedef klasor ture gore belirlenir (render_target): kareler keyframes'e, graybox/derinlik videolari
    kontrol videolarina, sahnenin kendi videosu 05_outputs/blender'a.
    """
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    id: str = Field(pattern=ID_PATTERN)
    scene: str = Field(pattern=ID_PATTERN)                     # 04_assets/blender_scenes/<scene>.blend
    type: Literal["still", "animation"] = "still"
    render_pass: Literal["beauty", "graybox", "depth", "mask", "shadow"] = Field("beauty", alias="pass")
    frame: Optional[int] = Field(None, ge=0, le=100000)        # still: hangi kare (varsayilan 1)
    start: Optional[int] = Field(None, ge=0, le=100000)        # animation: verilmezse sahnenin araligi
    end: Optional[int] = Field(None, ge=0, le=100000)
    fps: Optional[int] = Field(None, gt=0, le=120)             # animation: verilmezse projenin/modelin fps'i
    samples: Optional[int] = Field(None, ge=1, le=4096)
    engine: Literal["cycles", "scene"] = "cycles"              # scene = .blend'deki motor (EEVEE Colab'da calismiyor)
    resolution: Literal["project", "scene"] = "project"
    width: Optional[int] = Field(None, ge=64, le=8192)         # ikisi birlikte: cozunurlugu ezer (orn. teslim boyutu)
    height: Optional[int] = Field(None, ge=64, le=8192)
    # pass="mask": bu adli nesneler beyaz, geri kalan her sey siyah (urunu geri oturtmak icin)
    protect: list[str] = Field(default_factory=list, max_length=16)
    # Sablon sahne: ayni .blend bircok urun / varyant / kamera icin kullanilir.
    camera: Optional[str] = Field(None, min_length=1, max_length=63)     # bu adli kamera aktif yapilir
    # Hazir 3D kamera hareket on-ayari (animation modunda sabit .blend sahnelerine 16 prosedurel rig uygular)
    camera_preset: Optional[Literal[
        "scene", "dolly_in", "dolly_out", "table_orbit", "orbit_360", "hero_reveal",
        "macro_sweep", "crane_up", "crane_down", "topdown_spiral", "whip_pan",
        "crash_zoom", "arc_low_angle", "pedestal_rise", "slider_lateral",
        "handheld_breathe", "bullet_freeze",
    ]] = None
    images: dict[str, str] = Field(default_factory=dict)                 # Blender gorsel (ya da malzeme) adi -> proje dosyasi
    show: list[str] = Field(default_factory=list, max_length=32)         # render'da gorunecek koleksiyon / nesne adlari
    hide: list[str] = Field(default_factory=list, max_length=32)         # render'da gizlenecek koleksiyon / nesne adlari

    @model_validator(mode="after")
    def _range(self):
        if self.type == "animation":
            if (self.start is None) != (self.end is None):
                raise ValueError(f"{self.id}: 'start' ve 'end' birlikte verilmeli (ya da ikisi de bos: sahnenin araligi)")
            if self.start is not None and self.end < self.start:
                raise ValueError(f"{self.id}: 'end' 'start'tan kucuk olamaz")
            if self.start is not None and self.end - self.start + 1 > 2000:
                raise ValueError(f"{self.id}: en fazla 2000 kare")
        if len(self.images) > 16:
            raise ValueError(f"{self.id}: en fazla 16 gorsel degisimi")
        if (self.width is None) != (self.height is None):
            raise ValueError(f"{self.id}: 'width' ve 'height' birlikte verilmeli")
        if self.render_pass in ("mask", "shadow") and not self.protect:
            raise ValueError(f"{self.id}: {self.render_pass} gecisi 'protect' (korunacak nesne adlari) ister")
        both = sorted(set(self.show) & set(self.hide))
        if both:
            raise ValueError(f"{self.id}: ayni ad hem 'show' hem 'hide' icinde: {', '.join(both)}")
        return self


class Box(BaseModel):
    """Yerlesim kutusu: hem klasik [ust, sol, alt, sag] hem BFL native `table` (from/src_bbox/tgt_bbox) destekler."""
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    id: Optional[str] = Field(None, max_length=64)
    source_ref: Optional[str] = Field(None, alias="from", max_length=64)
    bbox: Optional[list[int]] = Field(None, min_length=4, max_length=4)
    src_bbox: Optional[list[int]] = Field(None, min_length=4, max_length=4)
    tgt_bbox: Optional[list[int]] = Field(None, min_length=4, max_length=4)
    desc: str = Field(min_length=1, max_length=400)

    @model_validator(mode="after")
    def _box(self):
        coords = [(k, getattr(self, k)) for k in ("bbox", "src_bbox", "tgt_bbox") if getattr(self, k) is not None]
        if not coords:
            raise ValueError("bbox (veya src_bbox / tgt_bbox) verilmeli")
        for key, box in coords:
            top, left, bottom, right = box
            if not (0 <= top < bottom <= 1000 and 0 <= left < right <= 1000):
                raise ValueError(f"{key} [ust, sol, alt, sag] olmali; 0-1000 araliginda, ust < alt ve sol < sag")
        return self


class Restore(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source: str = Field(min_length=1)                           # gercek urunun oldugu kare (genellikle yerlesim karesi)
    masks: list[str] = Field(min_length=1, max_length=8)        # her biri bir bolge (yapboz, kutu etiketi...): beyaz = urun
    shadow: Optional[str] = None                                # istege bagli: Blender temas golgesi (pass='shadow' RGBA PNG)
    shadow_strength: float = Field(0.65, ge=0.0, le=1.0)        # temas golgesi yogunlugu
    grain: float = Field(0.35, ge=0.0, le=1.0)                  # AI fotografina eslenen sensor greni orani


class Retouch(BaseModel):
    """Gorsel uzerinde fircayla isaretlenen bolgenin bir sonraki oturumda inpaint ile duzenlenmesi."""
    model_config = ConfigDict(extra="forbid")
    base: str = Field(min_length=1)                             # rotus oncesi dondurulmus kare kopyasi
    mask: str = Field(min_length=1)                             # beyaz = degisecek bolge, siyah = aynen kalacak
    instruction: str = Field(min_length=1, max_length=2000)     # kullanicinin yazdigi degisiklik tarifi (TR veya EN)
    grow: float = Field(0.018, ge=0.0, le=0.15)                 # maske disina yumusatma genislemesi
    denoise: float = Field(1.0, ge=0.1, le=1.0)                 # isaretli bolgede degisim gucu
    refs: list[str] = Field(default_factory=list, max_length=9) # istege bagli ek referans gorseller


class Photo(BaseModel):
    """Fotograf modeliyle uretilecek tek kare: saf metinden-gorsele (0 ref) veya 1..10 referans + sahne tarifi.

    Cikti 04_assets/keyframes/<id>.png olur; shot'lar onu `first` / `last` / `ref` olarak kullanir.
    """
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=ID_PATTERN)
    name: Optional[str] = None
    layout: Optional[str] = None                                # istemde <ref_image_0>; None = saf metinden gorsele (T2I)
    refs: list[str] = Field(default_factory=list, max_length=9)  # istemde <ref_image_1>, <ref_image_2>, ... (layout yoksa 0'dan baslar)
    ref_tags: dict[str, str] = Field(default_factory=dict)       # yapiskan etiket haritasi: {dosya_yolu: "<ref_image_N>"}
    ref_handles: dict[str, str] = Field(default_factory=dict)    # insansi @etiket haritasi: {dosya_yolu: "@aliku"}
    prompt: str = Field(min_length=1)
    boxes: list[Box] = Field(default_factory=list, max_length=24)   # istemde <obj_1>, <obj_2>, ...
    seed: Optional[int] = Field(None, ge=0, lt=2**31)
    megapixels: Optional[float] = Field(None, gt=0, le=16)
    upscale: Optional[float] = Field(None, ge=1, le=4)          # uretilen kare bu kat buyutulur (1 = buyutme yok)
    denoise: Optional[float] = Field(None, ge=0.1, le=1.0)      # <1.0: yerlesim karesindeki oda/masa geometrisini korur (orn. 0.85)
    variant: Optional[Literal["distilled", "base"]] = None      # FLUX 3 Klein: distilled (16 adim) / base (50 adim, CFG 3.5)
    upsample_prompt: bool = False                               # FLUX 3 Klein resmi Qwen3.5-9B W4A8 prompt upsampler
    edit_mode: Optional[Literal["standard", "multi_angle", "relight", "next_scene", "any_angle", "pano_360"]] = None
    lightning: bool = False                                     # Qwen-Image-Edit 4-adim Lightning (5x hiz) / Qwen 2.1 Turbo
    keep_resolution: Optional[bool] = None                      # FLUX 3 Klein ReferenceMultiLatent "keep resolution"
    paste_locked: bool = True                                   # Mod A: VAEDecode sonrasi ImageCompositeMasked piksel kilidi
    relight_in_place: bool = False                              # Mod B: urunu latent'ta kilitlemeden AI ile aydinlat + CPU VFX geri oturt
    two_pass: bool = False                                      # FLUX 3 Klein 2 asamali keskin edit (768px -> full 0.35)
    light_plan: Optional[str] = None                            # FLUX 3 Klein notr gri isik/golge plani referansi
    outpaint: Optional[dict] = None                             # 5-dugumlu bulanik tuval outpaint ({left, top, right, bottom, feathering})
    upscaler: Optional[Literal["realesrgan", "seedvr2"]] = None # Buyutucu secimi (varsayilan realesrgan; opsiyonel SeedVR2 3B)
    lora: Optional[str] = None                                  # Opsiyonel Soul ID / stil LoRA (.safetensors)
    lora_strength: Optional[float] = Field(None, ge=0.0, le=2.0) # LoRA etki gucu (varsayilan 0.85)
    cloud_engine: Optional[str] = None                          # Opsiyonel BYOK Frontier API fotograf motoru (orn. gemini_nano_banana_pro)
    # Urunu geri oturtma: model urunu (baski, etiket) birebir korumaz. Blender'in ayni kameradan verdigi gercek urun,
    # maskelerin icine geri konur; rengi modelin urettigi isiga uydurulur. -> 05_outputs/gorseller/<id>.jpg
    restore: Optional["Restore"] = None
    # Kilit: bu maskelerin (beyaz = urun) icindeki pikseller uretim SIRASINDA yerlesim karesinden sabit tutulur. Model
    # urunu buyutemez, kaydiramaz, ikinci kez cizemez: sahneyi o urunun cevresine kurmak zorunda kalir.
    lock: list[str] = Field(default_factory=list, max_length=8)
    # Ayni oda: `base` baska bir gorsel (genellikle baska bir fotografin ciktisi). Yalniz `area` maskeleri (orada duran
    # eski urun) ile `lock` cevresi yeniden uretilir; karenin geri kalani `base` ile ayni kalir.
    base: Optional[str] = None
    area: list[str] = Field(default_factory=list, max_length=8)

    @model_validator(mode="before")
    @classmethod
    def _clean_layout(cls, data):
        if isinstance(data, dict) and isinstance(data.get("layout"), str) and not data["layout"].strip():
            data = {**data, "layout": None}
        return data

    @model_validator(mode="after")
    def _area_needs_base(self) -> "Photo":
        if self.area and not self.base:
            raise ValueError("area yalniz base ile birlikte verilir")
        if self.base and not (self.area or self.lock):
            raise ValueError("base verildiyse area ya da lock da verilmeli (yeniden uretilecek bolge)")
        if self.lock and not (self.layout or self.base or (self.restore and self.restore.source)):
            raise ValueError("lock icin yerlesim karesi (layout) veya base gerekli")
        return self

    def all_refs(self) -> list[str]:
        """layout (varsa) + refs listesi, ComfyUI girdi sirasiyla."""
        return ([self.layout] if self.layout else []) + list(self.refs or [])

    def resolved_ref_tags(self) -> list[tuple[str, str]]:
        """Her fotograf girdisi (layout + refs) icin yapiskan <ref_image_N> etiketini doner."""
        refs = self.all_refs()
        explicit = self.ref_tags or {}
        taken = {
            v.strip()
            for k, v in explicit.items()
            if k in refs and isinstance(v, str) and re.fullmatch(r"<ref_image_\d+>", v.strip())
        }
        used: set[str] = set()
        out: list[tuple[str, str]] = []
        for idx, r in enumerate(refs):
            raw = explicit.get(r)
            if isinstance(raw, str) and re.fullmatch(r"<ref_image_\d+>", raw.strip()):
                tag = raw.strip()
            else:
                n = idx
                while f"<ref_image_{n}>" in used or f"<ref_image_{n}>" in taken:
                    n += 1
                tag = f"<ref_image_{n}>"
            used.add(tag)
            out.append((r, tag))
        return out

    def resolved_ref_handles(self) -> list[tuple[str, str]]:
        """Her fotograf girdisi (layout + refs) icin benzersiz insansi `@etiket` doner."""
        refs = self.all_refs()
        explicit = self.ref_handles or {}
        used: set[str] = set()
        out: list[tuple[str, str]] = []
        for r in refs:
            raw = explicit.get(r)
            handle = slugify_ref_handle(raw if (isinstance(raw, str) and raw.strip()) else r, used)
            used.add(handle)
            out.append((r, handle))
        return out
    # Seffaf PNG katmanlari (orn. infografik): uretilen karenin ustune sirayla bindirilir -> 05_outputs/gorseller/<id>.jpg
    overlays: list[str] = Field(default_factory=list, max_length=4)
    # Sinema Yonetmeni optik/isik profili (kamera govdesi, lens, diyafram, isik)
    director: Optional[dict] = None
    # Bolgesel rotus (isaretli inpaint): ayarlandiginda orijinal prompt/layout korunur, bir sonraki oturum yalniz maskeyi yeniler.
    retouch: Optional["Retouch"] = None


def photo_final(p: "Photo") -> str:
    """Bindirmeli (teslimlik) gorselin yolu; bindirme yoksa uretilen karenin kendisi teslimliktir."""
    return f"{DELIVER_DIR}/{p.id}.jpg"


def photo_target(p: "Photo") -> str:
    return f"{KEYFRAME_DIR}/{p.id}.png"


def render_target(r: "Render") -> str:
    """Ciktinin proje icindeki yolu."""
    if r.type == "still":
        return f"{KEYFRAME_DIR}/{r.id}.png"
    if r.render_pass in ("graybox", "depth", "mask"):
        return f"{CONTROL_DIR}/{r.id}.mp4"
    return f"{BLENDER_OUT_DIR}/{r.id}.mp4"


class Project(BaseModel):
    model_config = ConfigDict(extra="allow")
    project: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,63}$")
    model: str = "minimax_h3"
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    fps: Optional[int] = Field(None, gt=0)     # verilmezse modelin sabit fps'i
    defaults: Defaults = Defaults()
    shots: list[Shot] = Field(default_factory=list)   # bos olabilir (yeni proje); uretimde 'yapilacak is yok'
    renders: list[Render] = Field(default_factory=list)   # Blender ciktilari; bossa her .blend'den 1. kare alinir
    photos: list[Photo] = Field(default_factory=list)     # fotograf modeliyle uretilecek kareler
    scenes: list[dict] = Field(default_factory=list)      # Scene Builder kayitli sahne tarifleri
    # Tek tikla tam otomatik Colab son-islem ayarlari (pipeline icinde tek T4 oturumunda calisir)
    auto_qc: bool = False
    post: Optional[ShotPost] = None
    edit: Optional[AutoEdit] = None
    # Kullanilacak yan modeller (adaptor manifestindeki 'components' kimlikleri). None = secim yapilmamis:
    # hazir olan hepsi kullanilabilir (eski projeler boyle calismaya devam eder).
    components: Optional[list[str]] = None

    @model_validator(mode="after")
    def _unique_ids(self):
        ids = [s.id for s in self.shots]
        dup = sorted({i for i in ids if ids.count(i) > 1})
        if dup:
            raise ValueError(f"tekrarlanan shot id: {', '.join(dup)}")
        rids = [r.id for r in self.renders]
        dup = sorted({i for i in rids if rids.count(i) > 1})
        if dup:
            raise ValueError(f"tekrarlanan render id: {', '.join(dup)}")
        pids = [p.id for p in self.photos]
        dup = sorted({i for i in pids if pids.count(i) > 1})
        if dup:
            raise ValueError(f"tekrarlanan fotograf id: {', '.join(dup)}")
        clash = sorted(set(pids) & {r.id for r in self.renders if r.type == "still"})
        if clash:                         # ikisi de 04_assets/keyframes/<id>.png yazar
            raise ValueError(f"fotograf ve kare render'i ayni kimlikte olamaz: {', '.join(clash)}")
        for p in self.photos:
            own = {photo_target(p), f"{p.id}.png"}
            if p.layout in own or own & set(p.refs):
                raise ValueError(f"{p.id}: fotograf kendi ciktisini girdi olarak kullanamaz")
        return self

    def resolved(self, shot: Shot) -> dict:
        """Shot'in proje varsayilanlariyla birlestirilmis ayarlari (yalniz verilmis olanlar).

        Eksik kalanlari adaptor kendi model varsayilanlariyla doldurur.
        """
        out = {}
        for key in SETTING_KEYS:
            val = getattr(shot, key)
            if val is None:
                val = getattr(self.defaults, key)
            if val is not None:
                out[key] = val
        return out


def load_project(project_dir: str | Path) -> Project:
    path = Path(project_dir) / PROJECT_FILE
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise ProjectError(f"{path} bulunamadi") from None
    except json.JSONDecodeError as e:
        raise ProjectError(f"{path} gecerli JSON degil: {e}") from None
    try:
        return Project.model_validate(data)
    except ValidationError as e:
        lines = [f"  - {'.'.join(str(p) for p in err['loc']) or '(kok)'}: {err['msg']}" for err in e.errors()]
        raise ProjectError(f"{path} gecersiz:\n" + "\n".join(lines)) from None


def search_kind_for(key: str) -> str:
    """`ref_1`, `ref_video_0`, `ref_audio_0` gibi coklu anahtarlari SEARCH_DIRS turune esler."""
    if key == "ref" or key.startswith("ref_") and not key.startswith(("ref_video_", "ref_audio_")):
        return "ref"
    if key.startswith("ref_video_"):
        return "control"
    if key.startswith("ref_audio_"):
        return "audio"
    return key if key in SEARCH_DIRS else "ref"


def resolve_frame(project_dir: str | Path, ref: str, kind: str = "first") -> Path:
    """Girdi referansini dosyaya cevirir: once proje kokune gore, sonra turune ozgu klasorlerde."""
    root = Path(project_dir)
    sk = search_kind_for(kind)
    cands = [root / ref] + [root / d / ref for d in SEARCH_DIRS[sk]]
    for cand in cands:
        if cand.is_file():
            return cand
    label = "kontrol videosu" if sk == "control" else "ses dosyasi" if sk == "audio" else "maske" if sk == "mask" else "kare"
    raise ProjectError(f"{label} bulunamadi: '{ref}' (aranan: {', '.join(str(c) for c in cands)})")


def shot_inputs(project_dir: str | Path, shot: Shot) -> dict[str, Path]:
    """Shot'in kullandigi dosyalar: {'first': Path, 'control': Path, 'ref': Path, 'ref_1': Path, ...}."""
    return {k: resolve_frame(project_dir, v, k) for k, v in shot.frames().items() if v}


def photo_inputs(project_dir: str | Path, photo: Photo) -> dict[str, Path]:
    """Fotografin girdileri, istemdeki sirayla: {'layout': Path, 'ref1': Path, ...}."""
    out = {"layout": resolve_frame(project_dir, photo.layout, "first")}
    for i, ref in enumerate(photo.refs, 1):
        out[f"ref{i}"] = resolve_frame(project_dir, ref, "ref")
    return out


def ensure_layout(project_dir: str | Path) -> None:
    for rel in LAYOUT:
        (Path(project_dir) / rel).mkdir(parents=True, exist_ok=True)
