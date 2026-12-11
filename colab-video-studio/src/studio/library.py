"""Kalici yerel varlik kutuphanesi (Asset Library).

Karakterler, urunler (puzzle, kutu, ambalaj), ortamlar, proplar, gorsel stiller, isik ve kamera
referanslarini projelerden bagimsiz olarak yerelde kalici saklar. Colab oturumu kopsa ya da
sifirlansa dahi tum referanslar ve ustveri yerel klasorde guvende kalir.

Depolama duzeni:
  <library_root>/
    <category>/<asset_id>/
      asset.json          tek gercek kaynak (atomik yazilir)
      thumb.webp          arayuz icin 512px onizleme (varsa)
      refs/<dosya>        referans gorselleri, ses/video ya da .blend sablonlari
    .index.sqlite         hizli arama / etiket filtreleme onbellegi (diskten yeniden kurulabilir)
"""
from __future__ import annotations

import contextlib
import hashlib
import json
import os
import re
import shutil
import sqlite3
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import BinaryIO, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, ValidationError

CategoryId = Literal[
    "characters",
    "products",
    "environments",
    "props",
    "visual_styles",
    "lighting",
    "camera",
]
ScopeId = Literal["global", "project"]

ASSET_ID_RE = re.compile(r"^[a-z]{3}_[a-z0-9][a-z0-9_\-]{0,60}$")
REF_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_\-]{0,40}$")
VAR_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_\-]{0,40}$")
FILE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-. ]{0,120}$")

IMAGE_EXTS = (".png", ".jpg", ".jpeg", ".webp")
VIDEO_EXTS = (".mp4", ".mov", ".webm")
AUDIO_EXTS = (".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg")
BLEND_EXTS = (".blend",)
ALLOWED_EXTS = IMAGE_EXTS + VIDEO_EXTS + AUDIO_EXTS + BLEND_EXTS

ASSET_FILE = "asset.json"
THUMB_FILE = "thumb.webp"
INDEX_DB = ".index.sqlite"
MAX_REF_BYTES = 500 * 1024 * 1024

CATEGORY_META: dict[CategoryId, dict] = {
    "characters": {
        "id": "characters",
        "prefix": "chr",
        "label": "Karakterler",
        "singular": "Karakter",
        "hint": "Yüz, saç, kıyafet ve vücut tutarlılığı için karakter referansları.",
        "slots": [
            {"id": "character_sheet", "label": "Master Sheet (3-Panel Tek-Yüz / Kafasız)", "prompt_hint": "3-panel single-face headless-body medium-neutral gray character reference sheet"},
            {"id": "front", "label": "Ön Görünüm", "prompt_hint": "front view portrait"},
            {"id": "three_quarter", "label": "3/4 Açı", "prompt_hint": "three-quarter angle portrait"},
            {"id": "side", "label": "Yan Profil", "prompt_hint": "side profile"},
            {"id": "back", "label": "Arka Görünüm", "prompt_hint": "back view"},
            {"id": "face_closeup", "label": "Yüz Yakın Plan", "prompt_hint": "facial close-up"},
            {"id": "clothing", "label": "Kıyafet / Eller Detayı", "prompt_hint": "clothing, hands and outfit details"},
            {"id": "distinctive_features", "label": "Ayırt Edici Özellikler", "prompt_hint": "distinctive facial, jewelry, or signature details"},
            {"id": "full_body", "label": "Vücut & Kıyafet (Kafasız / Tek Yüz)", "prompt_hint": "headless neck-to-shoes body and outfit proportions without duplicating the face"},
            {"id": "turnaround_sheet", "label": "Arşiv Turnaround Sheet", "prompt_hint": "archived character turnaround reference sheet"},
            {"id": "voice_ref", "label": "Ses Referansı", "prompt_hint": "voice reference audio"},
            {"id": "other", "label": "Diğer", "prompt_hint": "reference"},
        ],
    },
    "products": {
        "id": "products",
        "prefix": "prd",
        "label": "Ürünler",
        "singular": "Ürün",
        "hint": "Puzzle baskısı, kutu, parça dokusu, ambalaj ve 3D Blender şablonları.",
        "slots": [
            {"id": "hero_view", "label": "V3 Stüdyo Pano", "prompt_hint": "studio product hero render"},
            {"id": "scale_pair", "label": "1:1 Metrik Ölçek Çifti", "prompt_hint": "true-to-scale puzzle and box pair"},
            {"id": "product_sheet", "label": "Master Ürün Sheet (3-Panel)", "prompt_hint": "3-panel neutral studio product reference sheet"},
            {"id": "artwork", "label": "Puzzle Baskı Görseli", "prompt_hint": "original puzzle artwork"},
            {"id": "box", "label": "Kapalı Kutu", "prompt_hint": "puzzle box design"},
            {"id": "box_open", "label": "Açık Kutu + Parçalar", "prompt_hint": "open puzzle box filled with pieces"},
            {"id": "macro_only", "label": "Yalnız Makro (2 mm Kesit)", "prompt_hint": "macro 2mm greyboard cut-edge texture"},
            {"id": "surface_closeup", "label": "Baskı Yüzeyi Yakın Plan", "prompt_hint": "printed surface macro texture"},
            {"id": "pieces", "label": "Puzzle Parçaları", "prompt_hint": "interlocking cardboard puzzle pieces"},
            {"id": "packaging", "label": "Ambalaj Detayı", "prompt_hint": "packaging details"},
            {"id": "protect_mask", "label": "Ürün Koruma Maskesi", "prompt_hint": "binary white product protect mask for pixel-locked compositing"},
            {"id": "blender_scene", "label": "3D Blender Sahnesi", "prompt_hint": "3D Blender product rig"},
            {"id": "other", "label": "Diğer", "prompt_hint": "product reference"},
        ],
    },
    "environments": {
        "id": "environments",
        "prefix": "env",
        "label": "Ortamlar",
        "singular": "Ortam",
        "hint": "Oda yerleşimi, masa yüzeyi, mobilya ve arka plan mekânları.",
        "slots": [
            {"id": "location_sheet", "label": "Master Ortam Sheet (3-Panel)", "prompt_hint": "3-panel multi-angle architectural location reference sheet"},
            {"id": "schematic_map", "label": "Yerleşim Haritası (Schematic Map)", "prompt_hint": "top-down spatial schematic map with locked anchor points and object distances"},
            {"id": "layout_map", "label": "Kuşbakışı Yerleşim Haritası (Arşiv)", "prompt_hint": "archived top-down schematic layout map"},
            {"id": "wide_establishing", "label": "Geniş Boş Mekân", "prompt_hint": "empty room layout and environment"},
            {"id": "table_surface", "label": "45° Boş Masa Yüzeyi", "prompt_hint": "empty table surface texture"},
            {"id": "topdown_surface", "label": "90° Boş Masa Üstü", "prompt_hint": "overhead empty tabletop surface"},
            {"id": "reverse_wall", "label": "Duvar / Konsol Açısı", "prompt_hint": "reverse wall and console angle"},
            {"id": "background_detail", "label": "Arka Plan Detayı", "prompt_hint": "background decor elements"},
            {"id": "alternate_angle", "label": "Alternatif Açı", "prompt_hint": "alternate room angle"},
            {"id": "other", "label": "Diğer", "prompt_hint": "environment reference"},
        ],
    },
    "props": {
        "id": "props",
        "prefix": "prp",
        "label": "Proplar & Nesneler",
        "singular": "Prop",
        "hint": "Kahve kupası, mum, gözlük, bitki gibi ikincil dekoratif nesneler.",
        "slots": [
            {"id": "object_sheet", "label": "Master Obje Sheet (3-Panel)", "prompt_hint": "3-panel neutral dark gray isolated object reference sheet"},
            {"id": "hero_view", "label": "Ana Görünüm", "prompt_hint": "decorative prop object"},
            {"id": "knolling_kit", "label": "İzole Prop Kiti (Knolling)", "prompt_hint": "isolated neutral-backdrop prop kit"},
            {"id": "ortho_sheet", "label": "2×2 Ortografik Sheet", "prompt_hint": "orthographic multi-angle prop sheet"},
            {"id": "top_view", "label": "Üstten Görünüm", "prompt_hint": "top-down view"},
            {"id": "material_closeup", "label": "Malzeme & Doku Yakın Plan", "prompt_hint": "close-up surface material and texture"},
            {"id": "scale_reference", "label": "Ölçek Referansı", "prompt_hint": "size and scale reference"},
            {"id": "other", "label": "Diğer", "prompt_hint": "prop reference"},
        ],
    },
    "visual_styles": {
        "id": "visual_styles",
        "prefix": "sty",
        "label": "Görsel Stiller",
        "singular": "Görsel Stil",
        "hint": "Renk derecelendirme, film dokusu, editorial görünüm ve görsel dil.",
        "slots": [
            {"id": "style_frame", "label": "Stil Karesi", "prompt_hint": "cinematic visual style"},
            {"id": "color_palette", "label": "Renk Paleti", "prompt_hint": "color grading and palette"},
            {"id": "texture_ref", "label": "Film / Doku", "prompt_hint": "film grain and lens texture"},
            {"id": "other", "label": "Diğer", "prompt_hint": "style reference"},
        ],
    },
    "lighting": {
        "id": "lighting",
        "prefix": "lgt",
        "label": "Işık Referansları",
        "singular": "Işık",
        "hint": "Altın saat pencere ışığı, sıcak masa lambası ve gölge atmosferi.",
        "slots": [
            {"id": "key_light", "label": "Ana Işık Atmosferi", "prompt_hint": "lighting direction and mood"},
            {"id": "shadow_mood", "label": "Gölge & Kontrast", "prompt_hint": "shadow softness and contrast"},
            {"id": "atmosphere", "label": "Ortam Havası", "prompt_hint": "cinematic lighting atmosphere"},
            {"id": "other", "label": "Diğer", "prompt_hint": "lighting reference"},
        ],
    },
    "camera": {
        "id": "camera",
        "prefix": "cam",
        "label": "Kamera & Kompozisyon",
        "singular": "Kamera",
        "hint": "Kadraj açısı, alan derinliği, lens dili ve hareket referansları.",
        "slots": [
            {"id": "framing", "label": "Kadraj Referansı", "prompt_hint": "camera framing and angle"},
            {"id": "composition", "label": "Kompozisyon", "prompt_hint": "scene composition"},
            {"id": "motion_ref", "label": "Hareket Videosu", "prompt_hint": "camera motion reference"},
            {"id": "other", "label": "Diğer", "prompt_hint": "camera reference"},
        ],
    },
}

CATEGORY_ORDER: tuple[CategoryId, ...] = (
    "characters",
    "products",
    "environments",
    "props",
    "visual_styles",
    "lighting",
    "camera",
)

_TR_MAP = str.maketrans("çğıöşüÇĞİÖŞÜ", "cgiosuCGIOSU")


class LibraryError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def slugify_text(text: str, max_len: int = 40) -> str:
    s = (text or "").translate(_TR_MAP).lower().strip()
    s = re.sub(r"[^a-z0-9_\-]+", "_", s)
    s = re.sub(r"_+", "_", s).strip("_-")
    return (s[:max_len].strip("_-") or "varlik")


def safe_filename(name: str) -> str:
    raw = Path(name or "").name
    stem = Path(raw).stem.translate(_TR_MAP)
    ext = Path(raw).suffix.lower()
    stem = re.sub(r"[^A-Za-z0-9_\-]+", "_", stem).strip("_-") or "dosya"
    return f"{stem[:80]}{ext}"


def media_kind_for_ext(ext: str) -> Literal["image", "video", "audio", "blend"]:
    e = ext.lower()
    if e in IMAGE_EXTS:
        return "image"
    if e in VIDEO_EXTS:
        return "video"
    if e in AUDIO_EXTS:
        return "audio"
    if e in BLEND_EXTS:
        return "blend"
    raise LibraryError(f"desteklenmeyen dosya uzantisi: {ext!r} (izinli: {', '.join(ALLOWED_EXTS)})", 400)


class RefItem(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(pattern=REF_ID_RE.pattern)
    slot: str = "other"
    file: str
    kind: Literal["image", "video", "audio", "blend"] = "image"
    sha256: str = ""
    bytes: int = 0
    width: Optional[int] = None
    height: Optional[int] = None
    caption: str = ""
    variation: Optional[str] = None
    created_at: str = Field(default_factory=_now_iso)


class AssetVariation(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(pattern=VAR_ID_RE.pattern)
    name: str = Field(min_length=1, max_length=80)
    notes: str = Field(default="", max_length=500)


class VisualCharacteristics(BaseModel):
    model_config = ConfigDict(extra="ignore")
    identity_anchor: str = Field(default="", max_length=1000)
    palette: list[str] = Field(default_factory=list, max_length=12)
    materials: str = Field(default="", max_length=400)
    extra: dict[str, str] = Field(default_factory=dict)


class DeterministicProtection(BaseModel):
    model_config = ConfigDict(extra="ignore")
    enabled: bool = False
    protect_objects: list[str] = Field(default_factory=list, max_length=16)
    print_slot: str = Field(default="URUN_BASKI", max_length=80)
    blender_template: Optional[str] = None


class SoulIdentity(BaseModel):
    """Soul ID benzeri kalıcı karakter/marka kimlik kilidi (Turnaround Sheet + LoRA)."""
    model_config = ConfigDict(extra="ignore")
    trigger_word: str = Field(default="", max_length=64)
    lora_file: Optional[str] = Field(default=None, max_length=260)
    lora_strength: float = Field(default=0.85, ge=0.0, le=2.0)
    lora_target: Literal["flux3_klein", "flux2_dev", "qwen_edit", "qwen_image21", "wan22", "ltx25"] = "flux3_klein"
    turnaround_project: Optional[str] = Field(default=None, max_length=80)
    trained_at: Optional[str] = None


class LibraryAsset(BaseModel):
    model_config = ConfigDict(extra="ignore")
    schema_version: int = 1
    id: str = Field(pattern=ASSET_ID_RE.pattern)
    category: CategoryId
    scope: ScopeId = "global"
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    visual_characteristics: VisualCharacteristics = Field(default_factory=VisualCharacteristics)
    deterministic_protection: DeterministicProtection = Field(default_factory=DeterministicProtection)
    soul_identity: SoulIdentity = Field(default_factory=SoulIdentity)
    tags: list[str] = Field(default_factory=list, max_length=40)
    created_at: str = Field(default_factory=_now_iso)
    updated_at: str = Field(default_factory=_now_iso)
    associated_projects: list[str] = Field(default_factory=list, max_length=200)
    default_ref_id: Optional[str] = None
    references: list[RefItem] = Field(default_factory=list)
    variations: list[AssetVariation] = Field(default_factory=list)


def _clean_tags(tags: Optional[list[str]]) -> list[str]:
    if not tags:
        return []
    out: list[str] = []
    seen: set[str] = set()
    for t in tags:
        clean = " ".join(str(t or "").strip().lower().split())[:40]
        if clean and clean not in seen:
            seen.add(clean)
            out.append(clean)
    return out[:40]


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while chunk := fh.read(1 << 18):
            h.update(chunk)
    return h.hexdigest()


def _probe_image(path: Path) -> tuple[Optional[int], Optional[int]]:
    try:
        from PIL import Image
        with Image.open(path) as im:
            return int(im.width), int(im.height)
    except Exception:
        return None, None


def _make_thumbnail(src: Path, dst: Path, max_side: int = 512) -> bool:
    try:
        from PIL import Image, ImageOps
        with Image.open(src) as im:
            im = ImageOps.exif_transpose(im)
            if im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGB")
            im.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            tmp = dst.with_suffix(".tmp.webp")
            im.save(tmp, format="WEBP", quality=84, method=4)
            os.replace(tmp, dst)
        return True
    except Exception:
        return False


def _atomic_write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


class AssetLibrary:
    """Kalici yerel varlik kutuphanesi yoneticisi.

    Diskteki `<category>/<id>/asset.json` dosyalari tek gercek kaynaktir.
    `.index.sqlite` yerel hizli arama/filtreleme onbellegidir; bozulursa ya da disaridan
    dosya eklenirse kendiliginden esitlenir.
    """

    def __init__(self, root: str | Path):
        self.root = Path(root).expanduser().resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        for cat in CATEGORY_ORDER:
            (self.root / cat).mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._init_db()
        self.sync_index()

    @property
    def db_path(self) -> Path:
        return self.root / INDEX_DB

    @contextlib.contextmanager
    def _connect(self):
        con = sqlite3.connect(str(self.db_path), timeout=10.0)
        con.row_factory = sqlite3.Row
        try:
            yield con
            con.commit()
        except Exception:
            con.rollback()
            raise
        finally:
            con.close()

    def _init_db(self) -> None:
        with self._lock, self._connect() as con:
            con.execute(
                """
                CREATE TABLE IF NOT EXISTS assets (
                    id TEXT PRIMARY KEY,
                    category TEXT NOT NULL,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL,
                    tags_json TEXT NOT NULL,
                    projects_json TEXT NOT NULL,
                    search_text TEXT NOT NULL,
                    ref_count INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    mtime_ns INTEGER NOT NULL DEFAULT 0
                )
                """
            )
            con.execute("CREATE INDEX IF NOT EXISTS idx_assets_cat ON assets(category)")
            con.execute("CREATE INDEX IF NOT EXISTS idx_assets_updated ON assets(updated_at DESC)")

    def _asset_dir(self, category: CategoryId, asset_id: str) -> Path:
        return self.root / category / asset_id

    def _locate(self, asset_id: str) -> tuple[CategoryId, Path]:
        if not ASSET_ID_RE.fullmatch(asset_id or ""):
            raise LibraryError(f"gecersiz varlik kimligi: {asset_id!r}", 400)
        for cat in CATEGORY_ORDER:
            d = self.root / cat / asset_id
            if (d / ASSET_FILE).is_file():
                return cat, d
        raise LibraryError(f"varlik bulunamadi: {asset_id}", 404)

    def _read_asset(self, d: Path) -> LibraryAsset:
        p = d / ASSET_FILE
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            return LibraryAsset.model_validate(raw)
        except (OSError, json.JSONDecodeError, ValidationError) as e:
            raise LibraryError(f"varlik dosyasi okunamadi ({d.name}): {e}", 500) from None

    def _write_asset(self, d: Path, asset: LibraryAsset) -> LibraryAsset:
        asset.updated_at = _now_iso()
        p = d / ASSET_FILE
        _atomic_write_json(p, asset.model_dump(mode="json"))
        self._upsert_index(asset, p.stat().st_mtime_ns)
        return asset

    def _upsert_index(self, asset: LibraryAsset, mtime_ns: int) -> None:
        vc = asset.visual_characteristics
        blob = " ".join(
            [
                asset.id,
                asset.name,
                asset.description,
                " ".join(asset.tags),
                vc.identity_anchor,
                vc.materials,
                " ".join(vc.extra.values()),
                " ".join(asset.associated_projects),
                " ".join(v.name for v in asset.variations),
            ]
        ).lower()
        with self._connect() as con:
            con.execute(
                """
                INSERT INTO assets (id, category, name, description, tags_json, projects_json,
                                    search_text, ref_count, created_at, updated_at, mtime_ns)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    category=excluded.category,
                    name=excluded.name,
                    description=excluded.description,
                    tags_json=excluded.tags_json,
                    projects_json=excluded.projects_json,
                    search_text=excluded.search_text,
                    ref_count=excluded.ref_count,
                    created_at=excluded.created_at,
                    updated_at=excluded.updated_at,
                    mtime_ns=excluded.mtime_ns
                """,
                (
                    asset.id,
                    asset.category,
                    asset.name,
                    asset.description,
                    json.dumps(asset.tags, ensure_ascii=False),
                    json.dumps(asset.associated_projects, ensure_ascii=False),
                    blob,
                    len(asset.references),
                    asset.created_at,
                    asset.updated_at,
                    mtime_ns,
                ),
            )

    def sync_index(self) -> int:
        """Diskteki tum asset.json dosyalarini tarar, degisenleri SQLite onbellegine isler."""
        with self._lock:
            with self._connect() as con:
                cached = {r["id"]: r["mtime_ns"] for r in con.execute("SELECT id, mtime_ns FROM assets")}
            found: set[str] = set()
            updated = 0
            for cat in CATEGORY_ORDER:
                cat_dir = self.root / cat
                if not cat_dir.is_dir():
                    continue
                for d in cat_dir.iterdir():
                    if not d.is_dir() or not ASSET_ID_RE.fullmatch(d.name):
                        continue
                    af = d / ASSET_FILE
                    if not af.is_file():
                        continue
                    found.add(d.name)
                    mtime_ns = af.stat().st_mtime_ns
                    if cached.get(d.name) == mtime_ns:
                        continue
                    try:
                        asset = self._read_asset(d)
                    except LibraryError:
                        continue
                    self._upsert_index(asset, mtime_ns)
                    updated += 1
            stale = set(cached) - found
            if stale:
                with self._connect() as con:
                    con.executemany("DELETE FROM assets WHERE id = ?", [(i,) for i in stale])
            return updated

    def _file_url(self, category: CategoryId, asset_id: str, rel: str, path: Path) -> str:
        v = int(path.stat().st_mtime) if path.is_file() else 0
        return f"/library-files/{category}/{asset_id}/{rel}?v={v}"

    def _refresh_thumb(self, d: Path, asset: LibraryAsset) -> None:
        thumb = d / THUMB_FILE
        chosen: Optional[RefItem] = None
        if asset.default_ref_id:
            chosen = next((r for r in asset.references if r.id == asset.default_ref_id and r.kind == "image"), None)
        if chosen is None:
            chosen = next((r for r in asset.references if r.kind == "image"), None)
        if chosen is None:
            if thumb.is_file():
                try:
                    thumb.unlink()
                except OSError:
                    pass
            return
        src = d / chosen.file
        if src.is_file():
            _make_thumbnail(src, thumb)

    def _serialize(self, asset: LibraryAsset, d: Path) -> dict:
        data = asset.model_dump(mode="json")
        thumb_path = d / THUMB_FILE
        if not thumb_path.is_file() and any(r.kind == "image" for r in asset.references):
            self._refresh_thumb(d, asset)
        refs_out = []
        cover_url: Optional[str] = None
        for r in asset.references:
            p = d / r.file
            exists = p.is_file()
            url = self._file_url(asset.category, asset.id, r.file, p) if exists else None
            rd = r.model_dump(mode="json")
            rd["exists"] = exists
            rd["url"] = url
            refs_out.append(rd)
            if r.kind == "image" and exists and (cover_url is None or r.id == asset.default_ref_id):
                cover_url = url
        data["references"] = refs_out
        data["ref_count"] = len(refs_out)
        data["image_count"] = sum(1 for r in refs_out if r["kind"] == "image" and r["exists"])
        data["thumb_url"] = (
            self._file_url(asset.category, asset.id, THUMB_FILE, thumb_path)
            if thumb_path.is_file()
            else cover_url
        )
        return data

    def file_path(self, category: str, asset_id: str, rel: str) -> Path:
        if category not in CATEGORY_META or not ASSET_ID_RE.fullmatch(asset_id or ""):
            raise LibraryError("gecersiz varlik dosya yolu", 404)
        base = (self.root / category / asset_id).resolve()
        target = (base / rel).resolve()
        if base not in target.parents or not target.is_file():
            raise LibraryError(f"dosya bulunamadi: {rel}", 404)
        return target

    def meta(self) -> dict:
        return {
            "root": str(self.root),
            "categories": [CATEGORY_META[c] for c in CATEGORY_ORDER],
            "allowed_exts": list(ALLOWED_EXTS),
        }

    def list_assets(
        self,
        category: Optional[str] = None,
        q: Optional[str] = None,
        tag: Optional[str] = None,
        project: Optional[str] = None,
        scope: Optional[str] = None,
    ) -> dict:
        with self._lock:
            self.sync_index()
            clauses: list[str] = []
            params: list[object] = []
            if category and category != "all":
                if category not in CATEGORY_META:
                    raise LibraryError(f"bilinmeyen kategori: {category!r}", 400)
                clauses.append("category = ?")
                params.append(category)
            if q and q.strip():
                for token in q.strip().lower().split():
                    clauses.append("search_text LIKE ?")
                    params.append(f"%{token}%")
            sql = "SELECT id, category, tags_json, projects_json FROM assets"
            if clauses:
                sql += " WHERE " + " AND ".join(clauses)
            sql += " ORDER BY updated_at DESC"
            with self._connect() as con:
                rows = con.execute(sql, params).fetchall()
                counts_rows = con.execute("SELECT category, COUNT(*) AS n FROM assets GROUP BY category").fetchall()
                all_tags_rows = con.execute("SELECT tags_json FROM assets").fetchall()
                all_proj_rows = con.execute("SELECT projects_json FROM assets").fetchall()
            counts = {c: 0 for c in CATEGORY_ORDER}
            for r in counts_rows:
                if r["category"] in counts:
                    counts[r["category"]] = int(r["n"])
            all_tags: set[str] = set()
            for r in all_tags_rows:
                try:
                    all_tags.update(json.loads(r["tags_json"]))
                except json.JSONDecodeError:
                    pass
            project_counts: dict[str, int] = {}
            for r in all_proj_rows:
                try:
                    for pn in json.loads(r["projects_json"]):
                        project_counts[pn] = project_counts.get(pn, 0) + 1
                except json.JSONDecodeError:
                    pass
            tag_f = (tag or "").strip().lower()
            proj_f = (project or "").strip()
            scope_f = (scope or "").strip().lower()
            if scope_f and scope_f not in ("all", "global", "project"):
                raise LibraryError(f"gecersiz kapsam (scope): {scope!r}", 400)
            items = []
            for r in rows:
                if tag_f:
                    try:
                        if tag_f not in json.loads(r["tags_json"]):
                            continue
                    except json.JSONDecodeError:
                        continue
                if proj_f:
                    try:
                        if proj_f not in json.loads(r["projects_json"]):
                            continue
                    except json.JSONDecodeError:
                        continue
                cat: CategoryId = r["category"]
                d = self._asset_dir(cat, r["id"])
                if not (d / ASSET_FILE).is_file():
                    continue
                ser = self._serialize(self._read_asset(d), d)
                if scope_f in ("global", "project") and ser.get("scope", "global") != scope_f:
                    continue
                items.append(ser)
            return {
                "root": str(self.root),
                "total": sum(counts.values()),
                "counts": counts,
                "project_counts": project_counts,
                "tags": sorted(all_tags),
                "categories": [CATEGORY_META[c] for c in CATEGORY_ORDER],
                "assets": items,
            }

    def get_asset(self, asset_id: str) -> dict:
        with self._lock:
            _, d = self._locate(asset_id)
            return self._serialize(self._read_asset(d), d)

    def _next_id(self, category: CategoryId, name: str) -> str:
        prefix = CATEGORY_META[category]["prefix"]
        slug = slugify_text(name, max_len=36)
        cat_dir = self.root / category
        existing = {p.name for p in cat_dir.iterdir() if p.is_dir()} if cat_dir.is_dir() else set()
        # Sirali numara (chr_001_ayla, prd_002_koy ...)
        nums = [0]
        pat = re.compile(rf"^{prefix}_(\d+)_")
        for e in existing:
            m = pat.match(e)
            if m:
                nums.append(int(m.group(1)))
        seq = max(nums) + 1
        while True:
            cand = f"{prefix}_{seq:03d}_{slug}"[:60].rstrip("_-")
            if cand not in existing and ASSET_ID_RE.fullmatch(cand):
                return cand
            seq += 1

    def create_asset(
        self,
        category: str,
        name: str,
        description: str = "",
        tags: Optional[list[str]] = None,
        visual_characteristics: Optional[dict] = None,
        deterministic_protection: Optional[dict] = None,
        associated_projects: Optional[list[str]] = None,
        scope: Optional[str] = None,
        soul_identity: Optional[dict] = None,
    ) -> dict:
        if category not in CATEGORY_META:
            raise LibraryError(f"bilinmeyen kategori: {category!r}", 400)
        clean_name = " ".join(str(name or "").split())[:120]
        if not clean_name:
            raise LibraryError("varlik adi bos olamaz", 400)
        cat: CategoryId = category  # type: ignore[assignment]
        projs = sorted({str(p).strip() for p in (associated_projects or []) if str(p).strip()})
        eff_scope: ScopeId = (
            scope if scope in ("global", "project")
            else ("project" if (cat == "products" and projs) else "global")
        )  # type: ignore[assignment]
        with self._lock:
            aid = self._next_id(cat, clean_name)
            d = self._asset_dir(cat, aid)
            (d / "refs").mkdir(parents=True, exist_ok=True)
            vc = VisualCharacteristics.model_validate(visual_characteristics or {})
            dp_raw = dict(deterministic_protection) if deterministic_protection is not None else {"enabled": cat == "products"}
            dp = DeterministicProtection.model_validate(dp_raw)
            si = SoulIdentity.model_validate(soul_identity or {})
            now = _now_iso()
            asset = LibraryAsset(
                id=aid,
                category=cat,
                scope=eff_scope,
                name=clean_name,
                description=str(description or "").strip()[:2000],
                visual_characteristics=vc,
                deterministic_protection=dp,
                soul_identity=si,
                tags=_clean_tags(tags),
                created_at=now,
                updated_at=now,
                associated_projects=projs,
            )
            self._write_asset(d, asset)
            return self._serialize(asset, d)

    def update_asset(self, asset_id: str, patch: dict) -> dict:
        if not isinstance(patch, dict):
            raise LibraryError("guncelleme verisi JSON nesnesi olmali", 400)
        with self._lock:
            _, d = self._locate(asset_id)
            asset = self._read_asset(d)
            if "name" in patch:
                clean_name = " ".join(str(patch["name"] or "").split())[:120]
                if not clean_name:
                    raise LibraryError("varlik adi bos olamaz", 400)
                asset.name = clean_name
            if "scope" in patch:
                sc_val = str(patch["scope"] or "").strip().lower()
                if sc_val not in ("global", "project"):
                    raise LibraryError(f"gecersiz kapsam (scope): {sc_val!r}", 400)
                asset.scope = sc_val  # type: ignore[assignment]
            if "description" in patch:
                asset.description = str(patch["description"] or "").strip()[:2000]
            if "tags" in patch:
                if not isinstance(patch["tags"], list):
                    raise LibraryError("'tags' liste olmali", 400)
                asset.tags = _clean_tags([str(x) for x in patch["tags"]])
            if "visual_characteristics" in patch and isinstance(patch["visual_characteristics"], dict):
                merged = asset.visual_characteristics.model_dump()
                merged.update(patch["visual_characteristics"])
                asset.visual_characteristics = VisualCharacteristics.model_validate(merged)
            if "deterministic_protection" in patch and isinstance(patch["deterministic_protection"], dict):
                merged = asset.deterministic_protection.model_dump()
                merged.update(patch["deterministic_protection"])
                asset.deterministic_protection = DeterministicProtection.model_validate(merged)
            if "soul_identity" in patch and isinstance(patch["soul_identity"], dict):
                merged = asset.soul_identity.model_dump()
                merged.update(patch["soul_identity"])
                asset.soul_identity = SoulIdentity.model_validate(merged)
            if "associated_projects" in patch and isinstance(patch["associated_projects"], list):
                asset.associated_projects = sorted({str(p).strip() for p in patch["associated_projects"] if str(p).strip()})
            if "default_ref_id" in patch:
                rid = patch["default_ref_id"]
                if rid in (None, ""):
                    asset.default_ref_id = None
                elif any(r.id == rid for r in asset.references):
                    asset.default_ref_id = str(rid)
                else:
                    raise LibraryError(f"varsayilan referans bulunamadi: {rid}", 404)
                self._refresh_thumb(d, asset)
            self._write_asset(d, asset)
            return self._serialize(asset, d)

    def delete_asset(self, asset_id: str) -> dict:
        with self._lock:
            cat, d = self._locate(asset_id)
            shutil.rmtree(d)
            with self._connect() as con:
                con.execute("DELETE FROM assets WHERE id = ?", (asset_id,))
            return {"deleted": True, "id": asset_id, "category": cat}

    def add_reference(
        self,
        asset_id: str,
        filename: str,
        stream: BinaryIO,
        length: int,
        slot: str = "other",
        caption: str = "",
        variation: Optional[str] = None,
    ) -> dict:
        if length <= 0 or length > MAX_REF_BYTES:
            raise LibraryError(f"dosya boyutu gecersiz (en fazla {MAX_REF_BYTES // (1024 * 1024)} MB)", 413)
        clean_file = safe_filename(filename)
        ext = Path(clean_file).suffix.lower()
        kind = media_kind_for_ext(ext)
        with self._lock:
            cat, d = self._locate(asset_id)
            asset = self._read_asset(d)
            valid_slots = {s["id"] for s in CATEGORY_META[cat]["slots"]}
            slot_id = slot if slot in valid_slots else "other"
            if variation and not any(v.id == variation for v in asset.variations):
                raise LibraryError(f"varyasyon bulunamadi: {variation}", 404)
            rid = f"r_{uuid.uuid4().hex[:8]}"
            rel_name = f"{slot_id}_{rid}{ext}"
            dst = d / "refs" / rel_name
            dst.parent.mkdir(parents=True, exist_ok=True)
            tmp = dst.with_name(dst.name + ".part")
            left = length
            h = hashlib.sha256()
            try:
                with open(tmp, "wb") as fh:
                    while left > 0:
                        chunk = stream.read(min(1 << 18, left))
                        if not chunk:
                            break
                        fh.write(chunk)
                        h.update(chunk)
                        left -= len(chunk)
                if left != 0:
                    raise LibraryError("yukleme yarida kaldi", 400)
                os.replace(tmp, dst)
            except Exception:
                if tmp.exists():
                    try:
                        tmp.unlink()
                    except OSError:
                        pass
                raise
            w, hgt = _probe_image(dst) if kind == "image" else (None, None)
            ref = RefItem(
                id=rid,
                slot=slot_id,
                file=f"refs/{rel_name}",
                kind=kind,
                sha256=h.hexdigest(),
                bytes=dst.stat().st_size,
                width=w,
                height=hgt,
                caption=str(caption or "").strip()[:300],
                variation=variation or None,
                created_at=_now_iso(),
            )
            asset.references.append(ref)
            if kind == "image" and not asset.default_ref_id:
                asset.default_ref_id = rid
            if kind == "image" and asset.default_ref_id == rid:
                self._refresh_thumb(d, asset)
            self._write_asset(d, asset)
            return self._serialize(asset, d)

    def add_reference_from_path(
        self,
        asset_id: str,
        source_path: Path,
        slot: str = "other",
        caption: str = "",
        variation: Optional[str] = None,
        dedupe_sha: bool = True,
    ) -> dict:
        src = Path(source_path)
        if not src.is_file():
            raise LibraryError(f"kaynak dosya yok: {src}", 404)
        if dedupe_sha:
            sha = _sha256_file(src)
            with self._lock:
                _, d = self._locate(asset_id)
                asset = self._read_asset(d)
                if any(r.sha256 == sha for r in asset.references):
                    return self._serialize(asset, d)
        size = src.stat().st_size
        with open(src, "rb") as fh:
            return self.add_reference(asset_id, src.name, fh, size, slot=slot, caption=caption, variation=variation)

    def update_reference(
        self,
        asset_id: str,
        ref_id: str,
        slot: Optional[str] = None,
        caption: Optional[str] = None,
        variation: Optional[str] = None,
        clear_variation: bool = False,
        set_default: bool = False,
    ) -> dict:
        with self._lock:
            cat, d = self._locate(asset_id)
            asset = self._read_asset(d)
            ref = next((r for r in asset.references if r.id == ref_id), None)
            if ref is None:
                raise LibraryError(f"referans bulunamadi: {ref_id}", 404)
            if slot is not None:
                valid_slots = {s["id"] for s in CATEGORY_META[cat]["slots"]}
                if slot not in valid_slots:
                    raise LibraryError(f"gecersiz slot: {slot!r}", 400)
                ref.slot = slot
            if caption is not None:
                ref.caption = str(caption).strip()[:300]
            if clear_variation:
                ref.variation = None
            elif variation is not None:
                if variation == "":
                    ref.variation = None
                elif any(v.id == variation for v in asset.variations):
                    ref.variation = variation
                else:
                    raise LibraryError(f"varyasyon bulunamadi: {variation}", 404)
            if set_default:
                if ref.kind != "image":
                    raise LibraryError("yalniz gorsel referanslar kapak secilebilir", 400)
                asset.default_ref_id = ref.id
                self._refresh_thumb(d, asset)
            self._write_asset(d, asset)
            return self._serialize(asset, d)

    def delete_reference(self, asset_id: str, ref_id: str) -> dict:
        with self._lock:
            _, d = self._locate(asset_id)
            asset = self._read_asset(d)
            ref = next((r for r in asset.references if r.id == ref_id), None)
            if ref is None:
                raise LibraryError(f"referans bulunamadi: {ref_id}", 404)
            p = d / ref.file
            if p.is_file():
                try:
                    p.unlink()
                except OSError:
                    pass
            asset.references = [r for r in asset.references if r.id != ref_id]
            if asset.default_ref_id == ref_id:
                nxt = next((r.id for r in asset.references if r.kind == "image"), None)
                asset.default_ref_id = nxt
            self._refresh_thumb(d, asset)
            self._write_asset(d, asset)
            return self._serialize(asset, d)

    def add_variation(self, asset_id: str, name: str, notes: str = "") -> dict:
        clean = " ".join(str(name or "").split())[:80]
        if not clean:
            raise LibraryError("varyasyon adi bos olamaz", 400)
        with self._lock:
            _, d = self._locate(asset_id)
            asset = self._read_asset(d)
            vid = f"var_{slugify_text(clean, 24)}_{uuid.uuid4().hex[:4]}"[:40]
            asset.variations.append(AssetVariation(id=vid, name=clean, notes=str(notes or "").strip()[:500]))
            self._write_asset(d, asset)
            return self._serialize(asset, d)

    def delete_variation(self, asset_id: str, var_id: str) -> dict:
        with self._lock:
            _, d = self._locate(asset_id)
            asset = self._read_asset(d)
            if not any(v.id == var_id for v in asset.variations):
                raise LibraryError(f"varyasyon bulunamadi: {var_id}", 404)
            asset.variations = [v for v in asset.variations if v.id != var_id]
            for r in asset.references:
                if r.variation == var_id:
                    r.variation = None
            self._write_asset(d, asset)
            return self._serialize(asset, d)

    def import_from_project(
        self,
        project_dir: Path,
        project_name: str,
        name: Optional[str] = None,
        category: CategoryId = "products",
    ) -> dict:
        """Mevcut bir projedeki tasarim, referans ve Blender sahnelerini kutuphaneye aktarir."""
        pdir = Path(project_dir)
        if not pdir.is_dir():
            raise LibraryError(f"proje klasoru yok: {project_name}", 404)
        proj_json = pdir / "project.json"
        protect_objs: list[str] = []
        notes = ""
        if proj_json.is_file():
            try:
                raw = json.loads(proj_json.read_text(encoding="utf-8"))
                notes = str(raw.get("notes") or "")
                for r in raw.get("renders") or []:
                    if isinstance(r, dict) and isinstance(r.get("protect"), list):
                        for obj in r["protect"]:
                            if isinstance(obj, str) and obj not in protect_objs:
                                protect_objs.append(obj)
            except (OSError, json.JSONDecodeError):
                pass
        # Ayni proje icin daha once aktarilmis bir urun varligi varsa ustune ekle (tekrarsiz)
        with self._lock:
            existing_id: Optional[str] = None
            for item in self.list_assets(category=category, project=project_name)["assets"]:
                existing_id = item["id"]
                break
            if existing_id is None:
                created = self.create_asset(
                    category=category,
                    name=name or project_name.replace("_", " ").title(),
                    description=notes[:1000],
                    tags=["projeden-aktarildi", slugify_text(project_name, 32)],
                    deterministic_protection={
                        "enabled": category == "products",
                        "protect_objects": protect_objs[:16],
                    },
                    associated_projects=[project_name],
                )
                aid = created["id"]
            else:
                aid = existing_id

        # 1) Tasarim baskilari -> artwork
        designs_dir = pdir / "04_assets" / "designs"
        if designs_dir.is_dir():
            for f in sorted(designs_dir.iterdir()):
                if f.is_file() and f.suffix.lower() in IMAGE_EXTS:
                    slot = "box" if "box" in f.stem.lower() or "kutu" in f.stem.lower() else "artwork"
                    self.add_reference_from_path(aid, f, slot=slot, caption=f"Proje tasarımı: {f.name}")
        # 2) Referanslar -> kutu / baski / diger (retouch ic dosyalari haric)
        refs_dir = pdir / "04_assets" / "references"
        retouch_re = re.compile(r"^retouch_.+_(?:base|mask)_", re.I)
        if refs_dir.is_dir():
            for f in sorted(refs_dir.iterdir()):
                if f.is_file() and f.suffix.lower() in IMAGE_EXTS and not retouch_re.match(f.name):
                    lo = f.stem.lower()
                    slot = (
                        "artwork" if any(k in lo for k in ("baski", "print", "art")) else
                        "box" if any(k in lo for k in ("box", "kutu", "etiket")) else
                        "pieces" if any(k in lo for k in ("parca", "piece", "macro")) else
                        "other"
                    )
                    self.add_reference_from_path(aid, f, slot=slot, caption=f"Proje referansı: {f.name}")
        # 3) Blender sahnesi -> blender_scene (yalniz products kategorisinde)
        if category == "products":
            scenes_dir = pdir / "04_assets" / "blender_scenes"
            if scenes_dir.is_dir():
                for f in sorted(scenes_dir.glob("*.blend")):
                    self.add_reference_from_path(aid, f, slot="blender_scene", caption=f"3D Blender şablonu: {f.name}")
        return self.get_asset(aid)

    def copy_ref_to_project(
        self,
        asset_id: str,
        ref_id: str,
        project_dir: Path,
        project_name: str,
        target_rel_dir: str = "04_assets/references",
    ) -> dict:
        """Kutuphanedeki bir referansi secilen projenin varlik klasorune kopyalar ve iliskiyi kaydeder."""
        with self._lock:
            cat, d = self._locate(asset_id)
            asset = self._read_asset(d)
            ref = next((r for r in asset.references if r.id == ref_id), None)
            if ref is None:
                raise LibraryError(f"referans bulunamadi: {ref_id}", 404)
            src = d / ref.file
            if not src.is_file():
                raise LibraryError("referans dosyasi diskte bulunamadi", 404)
            dst_dir = Path(project_dir) / target_rel_dir
            dst_dir.mkdir(parents=True, exist_ok=True)
            out_name = f"lib_{asset.id}_{ref.slot}_{ref.id}{src.suffix.lower()}"
            dst = dst_dir / out_name
            shutil.copy2(src, dst)
            if project_name and project_name not in asset.associated_projects:
                asset.associated_projects = sorted({*asset.associated_projects, project_name})
                self._write_asset(d, asset)
            return {
                "name": out_name,
                "path": f"{target_rel_dir}/{out_name}",
                "bytes": dst.stat().st_size,
                "asset_id": asset.id,
                "ref_id": ref.id,
                "category": cat,
            }

    def assign_project(self, asset_id: str, project_name: str, assign: bool = True) -> dict:
        """Bir varligi belirli bir projeye atar veya projeden cikarir."""
        proj = str(project_name or "").strip()
        if not proj:
            raise LibraryError("proje adi bos olamaz", 400)
        with self._lock:
            _, d = self._locate(asset_id)
            asset = self._read_asset(d)
            cur = set(asset.associated_projects)
            if assign:
                cur.add(proj)
            else:
                cur.discard(proj)
            asset.associated_projects = sorted(cur)
            self._write_asset(d, asset)
            return self._serialize(asset, d)

    def project_schema(self, project_name: str) -> dict:
        """Proje bazli varlik siniflandirma semasi: 7 kategoride atanmis & eksik roller + hazirlik skoru."""
        proj = str(project_name or "").strip()
        if not proj:
            raise LibraryError("proje adi bos olamaz", 400)
        all_data = self.list_assets()
        all_assets = all_data["assets"]
        core_cats = {"products", "environments", "lighting"}
        role_order: tuple[CategoryId, ...] = (
            "products", "characters", "environments", "props", "lighting", "visual_styles", "camera",
        )
        slots = []
        ready_count = 0
        core_ready = 0
        project_specific = 0
        global_assigned = 0
        for cat in role_order:
            meta = CATEGORY_META[cat]
            cat_assets = [a for a in all_assets if a["category"] == cat]
            assigned = [a for a in cat_assets if proj in (a.get("associated_projects") or [])]
            available_global = [
                a for a in cat_assets
                if a.get("scope", "global") == "global" and proj not in (a.get("associated_projects") or [])
            ]
            for a in assigned:
                if a.get("scope") == "project":
                    project_specific += 1
                else:
                    global_assigned += 1
            has_visual = any(a.get("image_count", 0) > 0 for a in assigned)
            is_core = cat in core_cats
            if has_visual:
                ready_count += 1
                if is_core:
                    core_ready += 1
            slots.append({
                "category": cat,
                "label": meta["label"],
                "singular": meta["singular"],
                "hint": meta["hint"],
                "core": is_core,
                "ready": has_visual,
                "assigned": assigned,
                "available_global": available_global,
            })
        # Hazirlik puani: 3 cekirdek rol (%60) + 4 zenginlestirme rolu (%40)
        score = round((core_ready / len(core_cats)) * 60 + ((ready_count - core_ready) / max(1, len(role_order) - len(core_cats))) * 40)
        return {
            "project": proj,
            "total_assigned": project_specific + global_assigned,
            "project_specific_count": project_specific,
            "global_assigned_count": global_assigned,
            "readiness_score": score,
            "core_ready": core_ready,
            "core_total": len(core_cats),
            "slots": slots,
            "project_counts": all_data.get("project_counts", {}),
        }

    def ingest_v3_product(
        self,
        project_dir: Path,
        project_name: str,
        name: str,
        *,
        artwork_path: Optional[Path] = None,
        renders_map: Optional[dict[str, tuple[Path, str, str]]] = None,
        blend_paths: Optional[list[Path]] = None,
        description: str = "",
        identity_anchor: str = "",
        materials: str = "2.0 mm recycled European Eska blue-grey cardboard, low-glare satin photo print, compact matte-white A5 Printify box",
        tags: Optional[list[str]] = None,
        bboxes: Optional[dict] = None,
        associated_projects: Optional[list[str]] = None,
    ) -> dict:
        """0 CU Blender V3.1 stüdyo 3D ürün renderlarını doğrudan `_library/products/` altına projeye bağlı kaydeder."""
        projs = sorted({project_name, *(associated_projects or [])} - {""})
        extra = {}
        if bboxes:
            extra["bboxes_json"] = json.dumps(bboxes, ensure_ascii=False)
        extra["engine"] = "blender_v3_1"
        existing = None
        for a in self.list_assets(category="products", project=project_name)["assets"]:
            if a["name"].lower() == name.strip().lower():
                existing = a
                break
        if existing is None:
            created = self.create_asset(
                category="products",
                name=name,
                scope="project",
                description=description or f"{project_name} V3.1 3D stüdyo ürün paketi (0 CU Metal Cycles).",
                tags=tags or ["v3-1", "bp1149", "520pc", slugify_text(project_name, 32)],
                visual_characteristics={
                    "identity_anchor": identity_anchor,
                    "materials": materials,
                    "extra": extra,
                },
                deterministic_protection={"enabled": True, "protect_objects": ["URUN"], "print_slot": "URUN_BASKI"},
                associated_projects=projs,
            )
            aid = created["id"]
        else:
            aid = existing["id"]
            self.update_asset(aid, {
                "scope": "project",
                "associated_projects": sorted({*(existing.get("associated_projects") or []), *projs}),
                "visual_characteristics": {"identity_anchor": identity_anchor, "materials": materials, "extra": extra},
            })

        default_candidate: Optional[str] = None
        if artwork_path and Path(artwork_path).is_file():
            self.add_reference_from_path(aid, Path(artwork_path), slot="artwork", caption="Orijinal baskı tasarımı (artwork)")
        for key, (fpath, slot, caption) in (renders_map or {}).items():
            p = Path(fpath)
            if p.is_file():
                before = {r["id"] for r in self.get_asset(aid)["references"]}
                ser = self.add_reference_from_path(aid, p, slot=slot, caption=caption)
                if key in ("hero", "ref_pair", "ref_puzzle") and default_candidate is None:
                    added = [r["id"] for r in ser["references"] if r["id"] not in before]
                    if added:
                        default_candidate = added[0]
        for bp in (blend_paths or []):
            if Path(bp).is_file():
                self.add_reference_from_path(aid, Path(bp), slot="blender_scene", caption=f"V3.1 3D sahne: {Path(bp).name}")
        if default_candidate:
            self.update_asset(aid, {"default_ref_id": default_candidate})
        return self.get_asset(aid)

    def sync_brand_kit_from_project(self, project_dir: Path, project_name: str) -> dict:
        """Brand Kit projesinde uretilen Master Sheet ve kareleri otomatik `_library` yuvalarina aktarir.

        `bootstrap_refs_json` icinde opsiyonel `panels` tanimliysa (orn. Higgsfield 3-sutunlu Master Sheet),
        once tam 16:9 Master Sheet kaydedilir, ardindan her sutun otomatik kirpilarak ilgili tekil yuvalara eklenir.
        """
        import io
        from PIL import Image, ImageOps

        pdir = Path(project_dir)
        kf_dir = pdir / "04_assets" / "keyframes"
        gor_dir = pdir / "05_outputs" / "gorseller"
        all_assets = self.list_assets()["assets"]
        synced: list[dict] = []
        missing: list[dict] = []
        for a in all_assets:
            extra = (a.get("visual_characteristics") or {}).get("extra") or {}
            specs: list[dict] = []
            if extra.get("bootstrap_refs_json"):
                try:
                    for item in json.loads(extra["bootstrap_refs_json"]):
                        if isinstance(item, dict) and item.get("photo_id"):
                            specs.append(item)
                except Exception:
                    pass
            elif extra.get("bootstrap_photo_id"):
                specs.append({
                    "photo_id": extra["bootstrap_photo_id"],
                    "slot": extra.get("bootstrap_slot") or "other",
                    "caption": extra.get("bootstrap_caption") or a["name"],
                })
            for item in specs:
                pid = str(item["photo_id"])
                slot = str(item.get("slot") or "other")
                cap = str(item.get("caption") or "")
                set_def = bool(item.get("set_default", False))
                cand = kf_dir / f"{pid}.png"
                if not cand.is_file():
                    cand = gor_dir / f"{pid}.jpg"
                if not cand.is_file():
                    missing.append({"asset_id": a["id"], "name": a["name"], "photo_id": pid, "slot": slot})
                    continue

                before_ids = {r["id"] for r in self.get_asset(a["id"])["references"]}
                ser = self.add_reference_from_path(a["id"], cand, slot=slot, caption=cap or f"Brand Kit ({pid})")
                if set_def:
                    added_ids = [r["id"] for r in ser["references"] if r["id"] not in before_ids]
                    if added_ids:
                        ser = self.update_asset(a["id"], {"default_ref_id": added_ids[0]})
                synced.append({"asset_id": a["id"], "name": a["name"], "photo_id": pid, "slot": slot, "image_count": ser["image_count"]})

                # 3-sutunlu Master Sheet otomatik panel kirpma (0 CU)
                panels = item.get("panels")
                if isinstance(panels, list) and panels:
                    try:
                        with Image.open(cand) as im:
                            im = ImageOps.exif_transpose(im).convert("RGB")
                            w, h = im.size
                            for p_idx, pan in enumerate(panels):
                                if not isinstance(pan, dict):
                                    continue
                                rng = pan.get("range")
                                if not (isinstance(rng, list) and len(rng) == 2):
                                    continue
                                x0 = max(0, min(w - 1, int(round(w * float(rng[0])))))
                                x1 = max(x0 + 1, min(w, int(round(w * float(rng[1])))))
                                # Ince bolme cizgisini kenarlardan 3px iceri kirparak temizle
                                pad = 3 if (x1 - x0) > 64 else 0
                                crop = im.crop((x0 + (pad if x0 > 0 else 0), 0, x1 - (pad if x1 < w else 0), h))
                                buf = io.BytesIO()
                                crop.save(buf, format="PNG")
                                raw_bytes = buf.getvalue()
                                sha = hashlib.sha256(raw_bytes).hexdigest()
                                cur_refs = self.get_asset(a["id"])["references"]
                                if any(r.get("sha256") == sha for r in cur_refs):
                                    continue
                                p_slot = str(pan.get("slot") or "other")
                                p_cap = str(pan.get("caption") or f"{a['name']} — Panel {p_idx + 1}")
                                ser = self.add_reference(
                                    a["id"],
                                    f"{pid}_col{p_idx + 1}.png",
                                    io.BytesIO(raw_bytes),
                                    len(raw_bytes),
                                    slot=p_slot,
                                    caption=p_cap,
                                )
                                synced.append({"asset_id": a["id"], "name": a["name"], "photo_id": f"{pid}:col{p_idx + 1}", "slot": p_slot, "image_count": ser["image_count"]})
                    except Exception:
                        pass
        return {"project": project_name, "synced": synced, "missing": missing, "synced_count": len(synced), "missing_count": len(missing)}

    def build_ingredients_sheet(
        self,
        picks: list[tuple[str, Optional[str]] | str],
        out_path: Path | str,
        *,
        width: int = 1280,
        height: int = 720,
    ) -> dict:
        """Kutuphanedeki temiz tekil varliklardan LTX-2.5 IC-LoRA-Ingredients icin saf siyah (#000000), yazisiz sayfa olusturur."""
        from .compositing import build_ingredients_sheet as _compose_sheet

        sheet_slots = frozenset({
            "turnaround_sheet", "ortho_sheet", "character_sheet", "product_sheet", "location_sheet", "object_sheet",
        })
        cat_priority: dict[str, tuple[str, ...]] = {
            "characters": ("face_closeup", "front", "three_quarter", "full_body", "side", "clothing"),
            "products": ("scale_pair", "hero_view", "artwork", "box", "box_open", "other"),
            "environments": ("wide_establishing", "table_surface", "topdown_surface", "reverse_wall", "schematic_map", "other"),
            "props": ("hero_view", "knolling_kit", "top_view", "material_closeup", "other"),
        }
        chosen_paths: list[Path] = []
        chosen_meta: list[dict] = []
        for pick in picks:
            asset_id, ref_id = pick if isinstance(pick, tuple) else (pick, None)
            asset = self.get_asset(str(asset_id))
            imgs = [r for r in asset["references"] if r["exists"] and r["kind"] == "image"]
            ref = next((r for r in imgs if r["id"] == ref_id), None) if ref_id else None
            if ref is None:
                singles = [r for r in imgs if r.get("slot") not in sheet_slots]
                pool = singles or imgs
                def_r = next((r for r in pool if r["id"] == asset.get("default_ref_id")), None)
                if def_r is not None:
                    ref = def_r
                else:
                    for sp in cat_priority.get(asset["category"], ()):
                        ref = next((r for r in pool if r.get("slot") == sp), None)
                        if ref is not None:
                            break
                    if ref is None and pool:
                        ref = pool[0]
            if ref is None:
                raise LibraryError(f"varlikta kullanilabilir gorsel referans yok: {asset['id']}", 400)
            abs_p = self.file_path(asset["category"], asset["id"], ref["file"])
            chosen_paths.append(abs_p)
            chosen_meta.append({"asset_id": asset["id"], "name": asset["name"], "ref_id": ref["id"], "slot": ref["slot"]})

        dest = _compose_sheet(chosen_paths, out_path, width=width, height=height, bg=(0, 0, 0), pad=16)
        return {"path": str(dest), "width": width, "height": height, "count": len(chosen_paths), "items": chosen_meta}
