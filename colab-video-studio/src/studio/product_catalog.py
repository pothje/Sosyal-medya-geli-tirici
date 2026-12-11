"""Urun katalogu: tek bir `katalog.json` dosyasindan butun urun projelerini uretir.

Amac: onlarca urun x birkac parca-sayisi varyanti x 10-15 sahne icin proje dosyalarini elle degil, tek kaynaktan ve
her seferinde ayni kuralla kurmak. Katalog klasoru (Claude hazirlar):

  <katalog>/
    katalog.json              sahneler (istem sablonlari), varyantlar, urunler
    sahneler/<sahne>.blend    sablon sahneler
    tasarimlar/...            baski gorselleri (urun x varyant)
    ...                       referanslar, kapak bindirmeleri, etiketler

Her urun bir fotograf projesi olur. Her (sahne, varyant) cifti icin:
  render  y_<varyant>_<sahne>   sablon sahneden yerlesim karesi: kamera secilir, baski gorseli degistirilir,
                                varyantin koleksiyonu gosterilir, digerleri gizlenir
  foto    <varyant>_<sahne>     yerlesim karesi + referanslar + sahnenin istemi (degiskenler dolduruldu)
`per: "product"` sahneler urun basina bir kez uretilir (orn. infografikli kapak): kimlikler y_<sahne> / <sahne>.

Uygulama tekrar calistirilabilir: katalog degisince ayni komut projeleri gunceller; yalniz degisen kayitlarin
ozeti degistigi icin yalniz onlar yeniden uretilir. Elle acilmis (katalog isareti olmayan) projeye dokunulmaz.
"""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from typing import Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from .catalog import PHOTO_ADAPTERS
from .project import ID_PATTERN, KEYFRAME_DIR, PROJECT_FILE, SCENE_DIR, ProjectError, ensure_layout

CATALOG_FILE = "katalog.json"
REF_DIR = "04_assets/references"
DEFAULT_PRINT_SLOT = "URUN_BASKI"
_VAR_RE = re.compile(r"\{([a-z_][a-z0-9_]*)\}")
VarValue = Union[str, int, float]
PerVariant = Union[str, dict[str, str]]          # tek dosya ya da {varyant: dosya}


class Variant(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^[A-Za-z0-9]{1,12}$")
    label: Optional[str] = None
    collection: Optional[str] = None             # sahnede bu varyantin urun koleksiyonu (digerleri gizlenir)
    vars: dict[str, VarValue] = Field(default_factory=dict)


class Scene(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9_]{0,23}$")
    name: Optional[str] = None
    blend: str                                   # katalog klasorune gore yol
    camera: Optional[str] = None
    per: Literal["variant", "product"] = "variant"
    variants: Optional[list[str]] = None         # yalniz bu varyantlar (verilmezse hepsi)
    print_slot: str = DEFAULT_PRINT_SLOT         # baskinin konacagi Blender gorsel / malzeme adi
    # Urunun `images` sozlugunden bu sahnede kullanilan adlar (orn. ["KUTU_ETIKET"]). None = hepsi.
    # Sahnede olmayan bir gorsel adi render'i durdurur; kutusu olmayan sahnede [] yaz.
    slots: Optional[list[str]] = None
    # Urunu geri oturtma: bu sahnede korunacak nesneler (her biri ayri maske). Bos liste = geri oturtma yok.
    protect: Optional[list[str]] = None
    shadow: Optional[bool] = None                # Shadow Catcher (s0_*) temas golgesi uretilsin mi (None = katalog ayari)
    shadow_strength: Optional[float] = Field(None, ge=0.0, le=1.0)
    grain: Optional[float] = Field(None, ge=0.0, le=1.0)
    prompt: str = Field(min_length=20)           # istem sablonu: {degisken} alanlari doldurulur
    refs: list[str] = Field(default_factory=list, max_length=6)      # ortak referans gorselleri
    chain: Optional[str] = None                  # bu sahnenin fotografi su sahneninkini referans alir
    # same_room: varyant basina sahnede oda TEK kez uretilir (`anchor` varyantiyla; verilmezse listede son gelen);
    # digerleri o karenin ustune, yalniz urunun yeri degistirilerek yapilir. Varsayilan kapali: her varyant kendi
    # sahnesinde (kullanici 2026-11-19: "tek sahnede farkli boyutlari gostermek mantikli degil").
    same_room: bool = False
    anchor: Optional[str] = None
    overlay: Optional[str] = None                # urunun `overlays` sozlugundeki anahtar (orn. infografik)
    samples: Optional[int] = Field(None, ge=1, le=4096)
    megapixels: Optional[float] = Field(None, gt=0, le=4)
    upscale: Optional[float] = Field(None, ge=1, le=4)
    seed: Optional[int] = Field(None, ge=0, lt=2**31)


class Product(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9_]{0,39}$")
    title: str = Field(min_length=1)
    prints: dict[str, str]                       # varyant -> baski gorseli
    default_variant: Optional[str] = None        # `per: product` sahnelerde kullanilan varyant
    scenes: Optional[list[str]] = None           # yalniz bu sahneler (verilmezse hepsi)
    vars: dict[str, VarValue] = Field(default_factory=dict)
    variant_vars: dict[str, dict[str, VarValue]] = Field(default_factory=dict)
    images: dict[str, PerVariant] = Field(default_factory=dict)      # ek gorsel degisimleri (orn. KUTU_ETIKET)
    overlays: dict[str, PerVariant] = Field(default_factory=dict)    # bindirme katmanlari (seffaf PNG)


class Catalog(BaseModel):
    model_config = ConfigDict(extra="forbid")
    schema_version: int = Field(1, alias="schema")
    catalog: str = Field(pattern=ID_PATTERN)
    prefix: str = Field("", pattern=r"^[A-Za-z0-9_\-]{0,20}$")       # proje adi on eki
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    megapixels: Optional[float] = Field(None, gt=0, le=4)
    upscale: Optional[float] = Field(None, ge=1, le=4)                # butun kareler bu kat buyutulur (sahne ezebilir)
    # Urunu geri oturtma: sahnelerde varsayilan olarak korunacak nesne adlari (sahne `protect` ile ezer). Bos = kapali.
    protect: list[str] = Field(default_factory=list, max_length=8)
    shadow: bool = True                                               # protect acikken otomatik Shadow Catcher (s0_*) uret
    shadow_strength: float = Field(0.65, ge=0.0, le=1.0)
    grain: float = Field(0.35, ge=0.0, le=1.0)
    model: Optional[str] = None                                       # fotograf modeli (verilmezse varsayilan)
    vars: dict[str, VarValue] = Field(default_factory=dict)
    variants: list[Variant] = Field(min_length=1)
    scenes: list[Scene] = Field(min_length=1)
    products: list[Product] = Field(min_length=1)

    @model_validator(mode="after")
    def _consistent(self):
        for label, ids in (("varyant", [v.id for v in self.variants]), ("sahne", [s.id for s in self.scenes]),
                           ("urun", [p.id for p in self.products])):
            dup = sorted({i for i in ids if ids.count(i) > 1})
            if dup:
                raise ValueError(f"tekrarlanan {label} kimligi: {', '.join(dup)}")
        vids, sids = {v.id for v in self.variants}, {s.id for s in self.scenes}
        for s in self.scenes:
            if s.chain and (s.chain not in sids or s.chain == s.id):
                raise ValueError(f"sahne {s.id}: 'chain' bilinmeyen sahne: {s.chain}")
            bad = sorted(set(s.variants or []) - vids)
            if bad:
                raise ValueError(f"sahne {s.id}: bilinmeyen varyant: {', '.join(bad)}")
        for p in self.products:
            bad = sorted((set(p.prints) | set(p.variant_vars)) - vids)
            if bad:
                raise ValueError(f"urun {p.id}: bilinmeyen varyant: {', '.join(bad)}")
            if not p.prints:
                raise ValueError(f"urun {p.id}: en az bir baski gorseli gerekli")
            if p.default_variant and p.default_variant not in p.prints:
                raise ValueError(f"urun {p.id}: default_variant icin baski yok: {p.default_variant}")
            bad = sorted(set(p.scenes or []) - sids)
            if bad:
                raise ValueError(f"urun {p.id}: bilinmeyen sahne: {', '.join(bad)}")
        return self


def load_catalog(folder: str | Path) -> tuple[Path, Catalog]:
    root = Path(folder).expanduser()
    path = root / CATALOG_FILE if root.is_dir() else root
    root = path.parent
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise ProjectError(f"{path} bulunamadi") from None
    except json.JSONDecodeError as e:
        raise ProjectError(f"{path} gecerli JSON degil: {e}") from None
    try:
        return root, Catalog.model_validate(data)
    except ValidationError as e:
        lines = [f"  - {'.'.join(str(x) for x in err['loc']) or '(kok)'}: {err['msg']}" for err in e.errors()]
        raise ProjectError(f"{path} gecersiz:\n" + "\n".join(lines)) from None


def fill(template: str, values: dict, where: str) -> str:
    """{degisken} alanlarini doldurur; tanimsiz degisken hatadir (yarim istemle uretim yapilmasin)."""
    missing = sorted({m for m in _VAR_RE.findall(template) if m not in values})
    if missing:
        raise ProjectError(f"{where}: istemde tanimsiz degisken: {', '.join('{' + m + '}' for m in missing)}")
    return _VAR_RE.sub(lambda m: str(values[m.group(1)]), template)


def _pick(value: PerVariant, variant: str) -> Optional[str]:
    return value if isinstance(value, str) else value.get(variant)


def _source(root: Path, rel: str, where: str) -> Path:
    path = (root / rel).resolve()
    if root.resolve() not in path.parents or not path.is_file():
        raise ProjectError(f"{where}: dosya yok (katalog klasorune gore): {rel}")
    return path


def _safe(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_\-.]+", "_", name).strip("_") or "dosya"


def output_size(width: int, height: int, megapixels: float) -> tuple[int, int]:
    """Fotograf modelinin cikti boyutu (adaptordeki kuralla ayni: en-boy orani korunur, 16'nin kati)."""
    from types import SimpleNamespace

    from .catalog import get_adapter
    return get_adapter(PHOTO_ADAPTERS[0]).output_size(SimpleNamespace(width=width, height=height), megapixels)


def build_project(root: Path, cat: Catalog, product: Product) -> tuple[dict, dict[str, Path]]:
    """Bir urunun project.json icerigi + kopyalanacak dosyalar {proje ici yol: kaynak}."""
    variants = {v.id: v for v in cat.variants}
    scenes = [s for s in cat.scenes if product.scenes is None or s.id in product.scenes]
    default = product.default_variant or next(v.id for v in cat.variants if v.id in product.prints)
    default_mp = 2.0
    files: dict[str, Path] = {}

    def asset(rel: str, src: Path) -> str:
        other = files.setdefault(rel, src)
        if other != src:
            raise ProjectError(f"urun {product.id}: iki farkli dosya ayni ada dusuyor: {rel}")
        return rel

    def ids(scene: Scene, vid: str) -> tuple[str, str]:
        return (f"y_{scene.id}", scene.id) if scene.per == "product" else (f"y_{vid}_{scene.id}", f"{vid}_{scene.id}")

    renders, photos = [], []
    for s in scenes:
        where = f"urun {product.id}, sahne {s.id}"
        allowed = [v for v in cat.variants if v.id in product.prints and (s.variants is None or v.id in s.variants)]
        if s.per == "product":
            allowed = [variants[default]] if any(v.id == default for v in allowed) else allowed[:1]
        protect_s = cat.protect if s.protect is None else s.protect
        anchor = None
        if s.same_room and s.per != "product" and protect_s and len(allowed) > 1:
            anchor = s.anchor if any(v.id == s.anchor for v in allowed) else allowed[-1].id
        for v in allowed:
            rid, pid = ids(s, v.id)
            # Ayni .blend birden fazla sahneye (kameraya) hizmet edebilir: dosya adiyla bir kez kopyalanir.
            # Yolda {variant} olabilir: olcusu / orani farkli varyantlar icin ayri sablon dosyasi.
            rel_blend = fill(s.blend, {"variant": v.id, "scene": s.id}, where)
            stem = re.sub(r"[^A-Za-z0-9_\-]+", "_", Path(rel_blend).stem).strip("_") or s.id
            blend = asset(f"{SCENE_DIR}/{stem}.blend", _source(root, rel_blend, where))
            src = _source(root, product.prints[v.id], where)
            images = {s.print_slot: asset(f"{REF_DIR}/baski_{v.id}{src.suffix.lower()}", src)}
            for slot, value in sorted(product.images.items()):
                if s.slots is not None and slot not in s.slots:
                    continue
                rel = _pick(value, v.id)
                if rel:
                    img = _source(root, rel, where)
                    images[slot] = asset(f"{REF_DIR}/{_safe(slot.lower())}_{v.id}{img.suffix.lower()}", img)
            render = {"id": rid, "scene": Path(blend).stem, "type": "still", "pass": "beauty", "images": images}
            mp = s.megapixels or cat.megapixels or default_mp
            up = s.upscale or cat.upscale or 1
            protect = cat.protect if s.protect is None else s.protect
            if protect:                                   # yerlesim, teslim boyutunda render edilir: urun oradan geri konur
                ow, oh = output_size(cat.width, cat.height, mp)
                render.update(width=round(ow * up), height=round(oh * up))
            if s.camera:
                render["camera"] = s.camera
            if s.samples:
                render["samples"] = s.samples
            if v.collection:
                render["show"] = [v.collection]
                render["hide"] = sorted({o.collection for o in cat.variants if o.collection and o.collection != v.collection})
            renders.append(render)
            if protect:
                # Modelin gordugu referans URUNSUZ sahnedir: referansta ve istemde urun olmayinca model ikinci bir urun
                # cizemez (2026-11-19'da hem referansta hem istemde yapboz varken bos yere ikincisini cizdi).
                renders.append({**{k: x for k, x in render.items() if k != "images"}, "id": "b" + rid[1:],
                                "hide": sorted({*render.get("hide", []), *protect})})
            mask_ids = []
            for n, obj in enumerate(protect):
                mid = f"m{n}_{rid[2:]}"
                mask_ids.append(mid)
                renders.append({**{k: v for k, v in render.items() if k not in ("images", "samples")},
                                "id": mid, "pass": "mask", "protect": [obj]})
            use_shadow = bool(protect) and (cat.shadow if s.shadow is None else s.shadow)
            shadow_id = None
            if use_shadow:
                shadow_id = f"s0_{rid[2:]}"
                renders.append({**{k: v for k, v in render.items() if k not in ("images", "samples")},
                                "id": shadow_id, "pass": "shadow", "protect": list(protect)})

            refs = [asset(f"{REF_DIR}/ortak_{_safe(Path(r).name)}", _source(root, r, where)) for r in s.refs]
            if s.chain:
                dep = next(x for x in cat.scenes if x.id == s.chain)
                if dep in scenes and (dep.per == "product" or v in [x for x in cat.variants if x.id in product.prints
                                                                     and (dep.variants is None or x.id in dep.variants)]):
                    refs.append(f"{KEYFRAME_DIR}/{ids(dep, v.id)[1]}.png")
            values = {**cat.vars, **v.vars, **product.vars, **product.variant_vars.get(v.id, {}),
                      "product": product.id, "title": product.title, "variant": v.id, "scene": s.id}
            photo = {"id": pid, "layout": f"{KEYFRAME_DIR}/{('b' + rid[1:]) if protect else rid}.png", "refs": refs,
                     "prompt": fill(s.prompt, values, where)}
            if s.name:
                photo["name"] = s.name if s.per == "product" else f"{s.name} · {v.label or v.id}"
            if s.megapixels or cat.megapixels:
                photo["megapixels"] = mp
            if up > 1:
                photo["upscale"] = up
            if mask_ids:
                restore_cfg: dict = {
                    "source": f"{KEYFRAME_DIR}/{rid}.png",
                    "masks": [f"{KEYFRAME_DIR}/{m}.png" for m in mask_ids],
                    "grain": float(cat.grain if s.grain is None else s.grain),
                }
                if shadow_id:
                    restore_cfg["shadow"] = f"{KEYFRAME_DIR}/{shadow_id}.png"
                    restore_cfg["shadow_strength"] = float(cat.shadow_strength if s.shadow_strength is None else s.shadow_strength)
                photo["restore"] = restore_cfg
                photo["lock"] = list(photo["restore"]["masks"])     # urun uretim sirasinda yerinde sabit
                if anchor and v.id != anchor:                       # ayni oda: capa varyantin karesinden turetilir
                    arid, apid = ids(s, anchor)
                    photo["base"] = f"{KEYFRAME_DIR}/{apid}.png"
                    photo["area"] = [f"{KEYFRAME_DIR}/m{n}_{arid[2:]}.png" for n in range(len(protect))]
            if s.seed is not None:
                photo["seed"] = s.seed
            if s.overlay:
                rel = _pick(product.overlays.get(s.overlay, {}), v.id)
                if not rel:
                    raise ProjectError(f"{where}: urunde '{s.overlay}' bindirmesi tanimli degil")
                ov = _source(root, rel, where)
                photo["overlays"] = [asset(f"{REF_DIR}/bindirme_{s.overlay}_{v.id}{ov.suffix.lower()}", ov)]
            photos.append(photo)
    if cat.model and cat.model not in PHOTO_ADAPTERS:
        raise ProjectError(f"katalog: bilinmeyen fotograf modeli '{cat.model}' (mevcut: {', '.join(PHOTO_ADAPTERS)})")
    data = {"project": cat.prefix + product.id, "model": cat.model or PHOTO_ADAPTERS[0], "width": cat.width, "height": cat.height,
            "defaults": {"seed": 42}, "shots": [], "renders": renders, "photos": photos, "notes": product.title,
            "catalog": {"name": cat.catalog, "product": product.id, "title": product.title}}
    return data, files


def _copy_changed(src: Path, dst: Path) -> bool:
    if dst.is_file() and dst.stat().st_size == src.stat().st_size and int(dst.stat().st_mtime) == int(src.stat().st_mtime):
        return False
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)
    return True


def apply(folder: str | Path, workspace: Path, save, only: Optional[list[str]] = None) -> dict:
    """Katalogu calisma alanina uygular. save(ad, veri): projeyi dogrulayip yazan islev (Workspace.save).

    Bir urunun hatasi digerlerini durdurmaz; hepsi raporda doner. only: yalniz bu urun kimlikleri."""
    root, cat = load_catalog(folder)
    unknown = sorted(set(only or []) - {p.id for p in cat.products})
    if unknown:
        raise ProjectError(f"katalogda olmayan urun: {', '.join(unknown)}")
    report: dict = {"catalog": cat.catalog, "created": [], "updated": [], "unchanged": [], "errors": [],
                    "renders": 0, "photos": 0, "files_copied": 0}
    for p in cat.products:
        if only and p.id not in only:
            continue
        name = cat.prefix + p.id
        d = workspace / name
        fresh = False
        try:
            data, files = build_project(root, cat, p)
            existed = (d / PROJECT_FILE).is_file()
            old: dict = {}
            if existed:
                old = json.loads((d / PROJECT_FILE).read_text(encoding="utf-8"))
                mark = old.get("catalog") or {}
                if mark.get("name") != cat.catalog or mark.get("product") != p.id:
                    raise ProjectError(f"'{name}' adli proje bu katalogdan degil; ustune yazilmadi")
            elif d.exists():
                raise ProjectError(f"'{name}' adli bir klasor zaten var ve proje degil")
            fresh = not existed
            ensure_layout(d)
            copied = sum(_copy_changed(src, d / rel) for rel, src in sorted(files.items()))
            if existed and copied == 0 and all(old.get(k) == data.get(k) for k in data):
                report["unchanged"].append(name)
            else:
                if not existed:                       # save() var olan proje bekler
                    (d / PROJECT_FILE).write_text(json.dumps({**data, "renders": [], "photos": []}), encoding="utf-8")
                save(name, {**old, **data})
                report["updated" if existed else "created"].append(name)
            report["renders"] += len(data["renders"])
            report["photos"] += len(data["photos"])
            report["files_copied"] += copied
        except Exception as e:  # noqa: BLE001 - bir urunun hatasi digerlerini durdurmaz
            details = getattr(e, "details", None)
            report["errors"].append({"product": p.id, "error": str(e), **({"details": details} if details else {})})
            if fresh:
                shutil.rmtree(d, ignore_errors=True)   # yarim kalmis yeni proje
    return report
