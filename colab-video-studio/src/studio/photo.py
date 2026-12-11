"""Fotograf uretimi: projenin `photos` listesini fotograf modelinin is planina cevirir.

Video uretimiyle ayni hatti kullanir (paket -> Colab oturumu -> ComfyUI -> indirme); tek fark is planinin shot'lardan
degil fotograf kayitlarindan cikmasi ve ciktinin 04_assets/keyframes/<id>.png olarak inmesidir. Boylece toplu
uretimde sira: Blender render -> fotograf -> video.

Zincir: bir fotografin `layout` / `refs` alani baska bir fotografin ciktisini gosterebilir (orn. kapali kutu karesi ->
acik kutu karesi). O zaman kareler bagimlilik sirasiyla uretilir; onceki karenin ciktisi sanal makinede sonrakinin
girdisi olarak yayinlanir (ayni oturum, yeniden kurulum yok). Bagimli karenin ozeti (digest) onceki karenin
ozetine baglidir: onceki kare degisirse sonraki de yeniden uretilir.
"""
from __future__ import annotations

import hashlib
import json
import re
import time
import uuid
from pathlib import Path
from typing import Any, Callable

from . import settings as settings_mod
from .bundle import Plan, PlannedJob, draft_id, file_sha256, job_digest
from .catalog import PHOTO_ADAPTERS, get_adapter
from .project import KEYFRAME_DIR, Photo, Project, ProjectError, Retouch, photo_final, photo_target, resolve_frame

OUT_DIR = KEYFRAME_DIR
CACHE_DIR = "05_outputs/.cache/photo_inputs"       # modele gidecek kucultulmus girdiler
DEFAULT_MODEL = PHOTO_ADAPTERS[0]


def bucket_for_gpu(gpu: str | None) -> str:
    """GPU adini manifest VRAM kovasina ('16'|'24'|'40') cevirir."""
    return {"T4": "16", "L4": "24", "G4": "40", "A100": "40", "H100": "40"}.get((gpu or "").upper(), "40")


def retouch_prompt(r: Retouch) -> str:
    """Bolgesel rotus (inpaint) icin modele gidecek odakli istem."""
    ref_hint = ""
    if r.refs:
        tags = ", ".join(f"<ref_image_{i}>" for i in range(1, len(r.refs) + 1))
        ref_hint = f" Use {tags} as exact visual reference for the replacement detail, artwork pattern, and material texture."
    return (
        f"Inpaint and seamlessly fill the smoothed blanked-out region of <ref_image_0>: {r.instruction.strip()}.{ref_hint} "
        "Match the exact lighting direction, color temperature, natural surface texture, subtle flush contact shadows, "
        "perspective, depth of field, and natural photographic grain of <ref_image_0>. "
        "Keep every unedited area outside the filled region completely identical and untouched."
    )


def _harmonic_fill_rgb(img, mask_l, grid: int = 64):
    """Maske icindeki eski pikselleri dis sinirin dogal renk/isik gradyaniyla siler (hayalet kopyalamayi onler)."""
    from PIL import Image, ImageFilter

    w, h = img.size
    gw = max(16, min(grid, w))
    gh = max(16, min(grid, round(gw * h / max(1, w))))
    small_rgb = img.resize((gw, gh), Image.BILINEAR)
    small_m = mask_l.resize((gw, gh), Image.BILINEAR).point(lambda v: 255 if v > 16 else 0)
    # 1 px disari genislet ki maske sinirindaki eski nesne kenarlari iceri sizmasin
    small_m = small_m.filter(ImageFilter.MaxFilter(3))
    mb = small_m.tobytes()
    n = gw * gh
    known = [mb[i] == 0 for i in range(n)]
    channels = []
    for ch in small_rgb.split():
        cb = ch.tobytes()
        # Bilinen sinir piksellerinin ortalamasiyla baslat (hizli yakinsama)
        ksum = sum(cb[i] for i in range(n) if known[i])
        kcnt = sum(1 for k in known if k)
        mean_v = (ksum / kcnt) if kcnt else 128.0
        cur = [float(cb[i]) if known[i] else mean_v for i in range(n)]
        for _ in range(55):
            for y in range(gh):
                row = y * gw
                for x in range(gw):
                    idx = row + x
                    if known[idx]:
                        continue
                    s = 0.0
                    c = 0
                    if x > 0:
                        s += cur[idx - 1]
                        c += 1
                    if x + 1 < gw:
                        s += cur[idx + 1]
                        c += 1
                    if y > 0:
                        s += cur[idx - gw]
                        c += 1
                    if y + 1 < gh:
                        s += cur[idx + gw]
                        c += 1
                    if c:
                        cur[idx] = s / c
        channels.append(Image.frombytes("L", (gw, gh), bytes(max(0, min(255, round(v))) for v in cur)))
    filled = Image.merge("RGB", tuple(channels)).resize((w, h), Image.BILINEAR)
    return filled.filter(ImageFilter.GaussianBlur(max(1.5, min(w, h) / 220.0)))


def prepare_retouch_context(
    base_path: Path,
    mask_path: Path,
    megapixels: float,
    grow: float,
    denoise: float,
    cache: Path,
) -> Path:
    """Rotus icin <ref_image_0> hazirlar: maskelenen bolgedeki eski hatali pikselleri siler!

    FLUX 3 Klein / FLUX.2 dev referans dikkati (ReferenceMultiLatent) <ref_image_0>'da eski objeyi aynen
    gorurse SetLatentNoiseMask icinde bile onu geri kopyalar. Maskeli bolgeyi cevre renginin yumusak
    harmonik dolgusuyla bosaltmak, modelin eski hatayi unutmasini ve isteme gore sifirdan temiz
    tamamlama yapmasini saglar.
    """
    from PIL import Image, ImageFilter

    bs, ms = base_path.stat(), mask_path.stat()
    key = f"ctxv2|{base_path.resolve()}|{bs.st_size}|{int(bs.st_mtime)}|{mask_path.resolve()}|{ms.st_size}|{int(ms.st_mtime)}|{round(megapixels * 100)}|{round(grow * 1000)}|{round(denoise * 100)}"
    tag = hashlib.sha1(key.encode("utf-8")).hexdigest()[:12]
    out = cache / f"ctx_{base_path.stem}_{tag}.png"
    if out.is_file():
        return out
    cache.mkdir(parents=True, exist_ok=True)
    with _open(base_path) as bim:
        img = bim.convert("RGB")
        w, h = img.size
        limit = megapixels * 1024 * 1024 * 1.15
        if w * h > limit:
            k = (megapixels * 1024 * 1024 / (w * h)) ** 0.5
            img = img.resize((max(16, round(w * k)), max(16, round(h * k))), Image.LANCZOS)
            w, h = img.size
    with _open(mask_path) as mim:
        m = mim.convert("L")
        if m.size != (w, h):
            m = m.resize((w, h), Image.BILINEAR)
        m = m.point(lambda v: 255 if v >= 64 else 0)
    # Maskeyi grow payi kadar genislet (ince cizim kenarlarinda eski piksel kalmasin)
    grow_px = max(2, round(w * max(0.008, float(grow))))
    # Kucuk izgarada hizli MaxFilter + yumusatma
    sw, sh = max(32, w // 4), max(32, h // 4)
    ms_small = m.resize((sw, sh), Image.BILINEAR).point(lambda v: 255 if v > 24 else 0)
    r_small = max(1, round(grow_px / 4))
    ms_grown = ms_small.filter(ImageFilter.MaxFilter(2 * r_small + 1)).resize((w, h), Image.BILINEAR)
    ms_bin = ms_grown.point(lambda v: 255 if v > 32 else 0)
    filled = _harmonic_fill_rgb(img, ms_bin)
    # denoise >= 0.80: tam temizleme (eski nesne 0% gorunur); dusuk denoise: hafif ipucu korunur
    strength = 1.0 if denoise >= 0.80 else max(0.35, min(1.0, float(denoise) / 0.85))
    feather = max(1.5, min(6.0, grow_px * 0.25))
    blend_m = ms_bin.filter(ImageFilter.GaussianBlur(feather))
    if strength < 0.999:
        blend_m = blend_m.point(lambda v: round(v * strength))
    res = Image.composite(filled, img, blend_m)
    tmp = out.with_suffix(".tmp.png")
    res.save(tmp)
    tmp.replace(out)
    return out


def adapter_for(model: str | None):
    return get_adapter(model if model in PHOTO_ADAPTERS else DEFAULT_MODEL)


def photo_adapter(project: Project | None = None):
    if project is not None:
        if project.model in PHOTO_ADAPTERS:
            return get_adapter(project.model)
        pm = getattr(project, "photo_model", None)
        if isinstance(pm, str) and pm in PHOTO_ADAPTERS:
            return get_adapter(pm)
    return get_adapter(DEFAULT_MODEL)


def entries(photo: Photo) -> list[tuple[str, str, str]]:
    """Fotografin girdileri, istemdeki sirayla: [(anahtar, proje ici yol, arama turu)]."""
    if photo.retouch is not None:
        r = photo.retouch
        return ([("layout", r.base, "first")]
                + [(f"ref{i}", ref, "ref") for i, ref in enumerate(r.refs, 1)]
                + [("base", r.base, "first"), ("area0", r.mask, "first")])
    base_entries = [("layout", photo.layout, "first")] if photo.layout else []
    return (base_entries + [(f"ref{i}", r, "ref") for i, r in enumerate(photo.refs, 1)]
            + ([("light_plan", photo.light_plan, "ref")] if getattr(photo, "light_plan", None) else [])
            + [(f"lock{i}", m, "first") for i, m in enumerate(photo.lock)]
            # Kilitli pikseller gercek urunun oldugu kareden gelir; `layout` (modelin gordugu referans) urunsuz olabilir.
            + ([("locksrc", photo.restore.source, "first")] if photo.lock and photo.restore
               and photo.restore.source != photo.layout else [])
            + ([("base", photo.base, "first")] if photo.base else [])
            + [(f"area{i}", m, "first") for i, m in enumerate(photo.area)])


def _split(names: dict[str, str]) -> tuple[list[str], dict[str, str]]:
    """(istem sirasiyla gorseller, kilit girdileri)."""
    shown = [n for k, n in names.items() if k == "layout" or k.startswith("ref")]
    return shown, {k: n for k, n in names.items() if not (k == "layout" or k.startswith("ref"))}


def chain_source(project: Project, photo: Photo, ref: str) -> str | None:
    """ref baska bir fotografin ciktisiysa o fotografin kimligi (zincir); degilse None."""
    name = ref.replace("\\", "/")
    for q in project.photos:
        if q.id != photo.id and name in (photo_target(q), f"{q.id}.png"):
            return q.id
    return None


def dependencies(project: Project, photo: Photo) -> list[str]:
    return [d for d in (chain_source(project, photo, ref) for _, ref, _ in entries(photo)) if d]


def _ordered(project: Project, wanted: list[str], project_dir: Path) -> list[Photo]:
    """Secilen fotograflar + ciktisi henuz diskte olmayan bagimliliklari, bagimlilik sirasiyla."""
    by_id = {p.id: p for p in project.photos}
    out: list[Photo] = []
    state: dict[str, int] = {}                       # 1 = ziyaret ediliyor, 2 = bitti

    def visit(pid: str, required: bool) -> None:
        if state.get(pid) == 2:
            return
        if state.get(pid) == 1:
            raise ProjectError(f"fotograflar birbirine dongusel bagli: {pid}")
        if not required and (project_dir / photo_target(by_id[pid])).is_file():
            return                                   # bagimlilik zaten diskte: yeniden uretmeye gerek yok
        state[pid] = 1
        for dep in dependencies(project, by_id[pid]):
            visit(dep, required=dep in wanted)
        state[pid] = 2
        out.append(by_id[pid])

    for pid in wanted:
        visit(pid, required=True)
    return out


def _ordered_all(project: Project, wanted: list[str]) -> list[Photo]:
    """Secilen fotograflar + tum zincir bagimliliklari (diskte olsalar bile), bagimlilik sirasiyla."""
    by_id = {p.id: p for p in project.photos}
    out: list[Photo] = []
    state: dict[str, int] = {}

    def visit(pid: str) -> None:
        if state.get(pid) == 2:
            return
        if state.get(pid) == 1:
            raise ProjectError(f"fotograflar birbirine dongusel bagli: {pid}")
        state[pid] = 1
        for dep in dependencies(project, by_id[pid]):
            visit(dep)
        state[pid] = 2
        out.append(by_id[pid])

    for pid in wanted:
        visit(pid)
    return out


def _retouch_mix_digest(digest: str, p: Photo, megapixels: float) -> str:
    if p.retouch is None:
        return digest
    payload = {
        "base": digest,
        "ctx": "ctxv2",
        "mp": round(megapixels * 100),
        "grow": round(float(p.retouch.grow) * 1000),
        "denoise": round(float(p.retouch.denoise) * 100),
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def compile_sticky_ref_tags(p: Photo) -> Photo:
    """Fotograftaki yapiskan `<ref_image_K>` ve `@etiket` anislarini ComfyUI `<ref_image_0..N-1>` sirasina derler."""
    if p.retouch is not None or not p.all_refs():
        return p
    pairs = p.resolved_ref_tags()
    if not pairs:
        return p
    from .project import _handle_boundary_pattern

    new_prompt = p.prompt
    tag_map = {sticky: f"<ref_image_{idx}>" for idx, (_, sticky) in enumerate(pairs)}
    if p.ref_tags and not all(k == v for k, v in tag_map.items()):
        pattern = re.compile("|".join(re.escape(k) for k in sorted(tag_map, key=len, reverse=True)))
        new_prompt = pattern.sub(lambda m: tag_map[m.group(0)], new_prompt)

    slot_by_path = {ref_path: f"<ref_image_{idx}>" for idx, (ref_path, _) in enumerate(pairs)}
    for ref_path, handle in sorted(p.resolved_ref_handles(), key=lambda item: len(item[1]), reverse=True):
        target_tag = slot_by_path.get(ref_path)
        if target_tag:
            new_prompt = _handle_boundary_pattern(handle).sub(target_tag, new_prompt)

    box_from_map = {sticky.strip("<>"): f"ref_image_{idx}" for idx, (_, sticky) in enumerate(pairs)}
    new_boxes = [
        (b.model_copy(update={"source_ref": box_from_map[b.source_ref]}) if b.source_ref in box_from_map else b)
        for b in p.boxes
    ]
    if new_prompt == p.prompt and new_boxes == p.boxes:
        return p
    return p.model_copy(update={"prompt": new_prompt, "boxes": new_boxes})


def make_plan(
    project_dir: str | Path,
    project: Project,
    bucket: str = "40",
    profile: str | None = None,
    only: list[str] | None = None,
    prefix: str = "",
    *,
    resolve: Callable[[Photo], tuple[Any, str]] | None = None,
    write_cache: bool = True,
) -> Plan:
    """only: fotograf kimlikleri. prefix: toplu calismada VM'deki is ve dosya adlarinin on eki (ozet on ekten bagimsiz).

    resolve: istege bagli per-photo (adapter, profile) cozucusu (or. L4/A100 karisik tazelik hesabi).
    write_cache=False: salt-okunur ozet/tazelik denetimi; .cache klasorune HICBIR dosya yazmaz.
    """
    root = Path(project_dir)
    default_adapter = photo_adapter(project)
    default_prof = default_adapter.profile_for(bucket, profile)
    if resolve is None:
        errs = default_adapter.validate(project)
        if errs:
            raise ProjectError("fotograf modeli kisitlari:\n" + "\n".join(f"  - {e}" for e in errs))
    wanted = [p.id for p in project.photos]
    if only is not None:
        unknown = sorted(set(only) - set(wanted))
        if unknown:
            raise ProjectError(f"bilinmeyen fotograf: {', '.join(unknown)}")
        wanted = [pid for pid in wanted if pid in only]

    by_id = {p.id: p for p in project.photos}
    all_photos = _ordered_all(project, wanted)
    emitted_photos = _ordered(project, wanted, root)
    emitted_ids = {p.id for p in emitted_photos}

    jobs: list[PlannedJob] = []
    digests: dict[str, str] = {}
    seen: dict[str, Path] = {}
    feeds: set[str] = set()                           # bu calistirmada baska kareye girdi olan kareler
    for p in all_photos:
        ad, prof = resolve(p) if resolve is not None else (default_adapter, default_prof)
        is_emitted = p.id in emitted_ids
        if resolve is not None and is_emitted:
            perrs = ad.validate(project.model_copy(update={"photos": [p]}))
            if perrs:
                raise ProjectError("fotograf modeli kisitlari:\n" + "\n".join(f"  - {e}" for e in perrs))

        files: dict[str, Path] = {}                   # VM'e gidecek dosyalar
        names: dict[str, str] = {}                    # anahtar -> VM'deki dosya adi (istem sirasi)
        sources: dict[str, Path] = {}                 # ozete giren dosyalar (zincir girdileri haric)
        chain_deps: dict[str, str] = {}               # tum zincir bagimliliklari (digest icin her zaman)
        vm_deps: dict[str, str] = {}                  # yalniz bu calistirmada uretilecek zincir bagimliliklari
        try:
            for key, ref, kind in entries(p):
                dep = chain_source(project, p, ref)
                if dep:
                    chain_deps[key] = dep
                    names[key] = f"{dep}.png"
                    if is_emitted:
                        target = root / photo_target(by_id[dep])
                        if dep in emitted_ids:
                            vm_deps[key] = dep
                            if target.is_file():      # eski surum: onceki kare bu calistirmada atlanirsa kullanilir
                                files[key] = target
                        else:
                            if not target.is_file():
                                raise ProjectError(f"{p.id}: zincir girdisi diskte yok: {photo_target(by_id[dep])}")
                            files[key] = (
                                conform_input(target, ad.megapixels_of(p), root / CACHE_DIR)
                                if write_cache else target
                            )
                    continue
                path = resolve_frame(root, ref, kind)
                is_mask = key.startswith(("lock", "area")) and key != "locksrc"
                if p.retouch is not None and key == "layout":
                    mask_path = resolve_frame(root, p.retouch.mask, "first")
                    sources[key] = path
                    names[key] = f"ctx_{path.name}"
                    if is_emitted:
                        if write_cache:
                            files[key] = prepare_retouch_context(
                                path, mask_path, ad.megapixels_of(p),
                                p.retouch.grow, p.retouch.denoise, root / CACHE_DIR,
                            )
                        else:
                            files[key] = path
                else:
                    sources[key] = path
                    names[key] = path.name
                    if is_emitted:
                        files[key] = (
                            conform_input(path, ad.megapixels_of(p), root / CACHE_DIR, is_mask=is_mask)
                            if write_cache else path
                        )
        except ProjectError:
            if not is_emitted:
                target = root / photo_target(p)
                if target.is_file():
                    digests[p.id] = f"file:{file_sha256(target)}"
                    continue
            raise

        if is_emitted:
            for key, path in files.items():
                other = seen.setdefault(names[key], path)
                if other.resolve() != path.resolve():
                    raise ProjectError(f"ayni adli iki farkli girdi dosyasi: {other} ve {path}")

        compiled_p = compile_sticky_ref_tags(p)
        graph = ad.build_photo(project, compiled_p, prof, *_split(names))
        digest = job_digest(graph, sources, prof)
        digest = _retouch_mix_digest(digest, p, ad.megapixels_of(p))
        if chain_deps:
            chained = {"base": digest, "deps": {k: digests[d] for k, d in sorted(chain_deps.items())}}
            digest = hashlib.sha256(json.dumps(chained, sort_keys=True).encode()).hexdigest()
        digests[p.id] = digest
        if is_emitted:
            feeds.update(vm_deps.values())
            vm_names = {k: prefix + n for k, n in names.items()}
            if prefix:
                graph = ad.build_photo(project, compiled_p, prof, *_split(vm_names))
            jobs.append(PlannedJob(id=p.id, graph=graph, digest=digest, inputs=files, vm_id=prefix + p.id,
                                   vm_names={k: vm_names[k] for k in files},
                                   needs=[prefix + d for d in dict.fromkeys(vm_deps.values())]))
    for j in jobs:
        if j.id in feeds:
            j.publish = f"{j.vm_id}.png"              # cikti, sonraki karenin bekledigi adla ComfyUI/input'a konur
    run_id = time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:6]
    return Plan(project=project, adapter_name=default_adapter.NAME, profile=default_prof, jobs=jobs, run_id=run_id)


def current_dep_shas(project_dir: str | Path, project: Project, photo: Photo, index: dict | None = None) -> dict[str, str]:
    """Bir fotografin zincir bagimliliklarinin diskteki guncel sha256 haritasi."""
    root = Path(project_dir)
    by_id = {p.id: p for p in project.photos}
    out: dict[str, str] = {}
    for dep_id in dict.fromkeys(dependencies(project, photo)):
        dep_p = by_id.get(dep_id)
        if dep_p is None:
            continue
        dep_file = root / photo_target(dep_p)
        if not dep_file.is_file():
            continue
        rec = (index or {}).get(dep_id) if isinstance(index, dict) else None
        if isinstance(rec, dict) and rec.get("sha256") and rec.get("bytes") == dep_file.stat().st_size:
            out[dep_id] = str(rec["sha256"])
        else:
            out[dep_id] = file_sha256(dep_file)
    return out


def photo_freshness(
    project_dir: str | Path,
    project: Project,
    index: dict | None = None,
    *,
    default_gpu: str | None = None,
) -> dict[str, dict[str, Any]]:
    """Salt-okunur, gercekci fotograf tazelik haritasi (0 disk yazimi, L4/A100 profil uyumlu, girdi sha denetimli).

    Her fotograf kaydi icin su alanlari doner:
      - fresh: bool
      - digest: str | None (beklenen ozet)
      - profile: str (kullanilan agirlik profili)
      - reason: str | None (stale/pending sebebi: 'Henüz üretilmedi', 'Girdi değişti', 'Rötuş sırada', ...)
      - error: str | None (dogrulama veya eksik girdi hatasi)
    """
    root = Path(project_dir)
    idx = index if isinstance(index, dict) else {}
    ad = photo_adapter(project)
    cfg_gpu = (default_gpu or settings_mod.load().get("photo_gpu") or "A100").upper()
    cfg_prof = ad.profile_for(bucket_for_gpu(cfg_gpu), None)
    default_40_prof = ad.profile_for("40", None)

    def _prof_for(pid: str) -> str:
        rec = idx.get(pid)
        if isinstance(rec, dict):
            rp = rec.get("profile")
            if isinstance(rp, str) and rp in ad.MANIFEST["profiles"]:
                return rp
        return cfg_prof

    by_id = {p.id: p for p in project.photos}
    try:
        ordered = _ordered_all(project, [p.id for p in project.photos])
    except ProjectError as e:
        return {
            p.id: {"fresh": False, "digest": None, "profile": _prof_for(p.id), "reason": str(e), "error": str(e)}
            for p in project.photos
        }

    digests: dict[str, str] = {}
    errors: dict[str, str] = {}
    profiles: dict[str, str] = {}

    def _compute_one(p: Photo, prof: str) -> tuple[str | None, str | None]:
        perrs = ad.validate(project.model_copy(update={"photos": [p]}))
        if perrs:
            return None, "\n".join(perrs)
        names: dict[str, str] = {}
        sources: dict[str, Path] = {}
        chain_deps: dict[str, str] = {}
        try:
            for key, ref, kind in entries(p):
                dep = chain_source(project, p, ref)
                if dep:
                    chain_deps[key] = dep
                    names[key] = f"{dep}.png"
                    continue
                path = resolve_frame(root, ref, kind)
                if p.retouch is not None and key == "layout":
                    resolve_frame(root, p.retouch.mask, "first")
                    sources[key] = path
                    names[key] = f"ctx_{path.name}"
                else:
                    sources[key] = path
                    names[key] = path.name
        except ProjectError as e:
            return None, str(e)
        if any(d not in digests for d in chain_deps.values()):
            dep_err = next((errors.get(d) for d in chain_deps.values() if errors.get(d)), "Üst kare girdisi eksik")
            return None, dep_err
        try:
            graph = ad.build_photo(project, p, prof, *_split(names))
            dig = job_digest(graph, sources, prof)
            dig = _retouch_mix_digest(dig, p, ad.megapixels_of(p))
            if chain_deps:
                chained = {"base": dig, "deps": {k: digests[d] for k, d in sorted(chain_deps.items())}}
                dig = hashlib.sha256(json.dumps(chained, sort_keys=True).encode()).hexdigest()
            return dig, None
        except Exception as e:  # noqa: BLE001
            return None, str(e)

    for p in ordered:
        rec = idx.get(p.id) if isinstance(idx.get(p.id), dict) else None
        prof = _prof_for(p.id)
        dig, err = _compute_one(p, prof)
        # Eski/profilsiz index.json uyumu: kayitta profil yoksa ve varsayilan 40GB profili farkliysa kontrol et
        if dig is not None and rec and not rec.get("profile") and rec.get("digest") != dig and prof != default_40_prof:
            alt_dig, alt_err = _compute_one(p, default_40_prof)
            if alt_err is None and alt_dig == rec.get("digest"):
                dig, prof = alt_dig, default_40_prof
        profiles[p.id] = prof
        if err is not None:
            errors[p.id] = err
        elif dig is not None:
            digests[p.id] = dig

    result: dict[str, dict[str, Any]] = {}
    for p in ordered:
        target = root / photo_target(p)
        rec = idx.get(p.id) if isinstance(idx.get(p.id), dict) else None
        prof = profiles[p.id]
        dig = digests.get(p.id)
        err = errors.get(p.id)

        if not target.is_file():
            result[p.id] = {"fresh": False, "digest": dig, "profile": prof, "reason": "Henüz üretilmedi", "error": err}
            continue
        if not rec or not rec.get("file") or not (root / OUT_DIR / str(rec["file"])).is_file():
            result[p.id] = {"fresh": False, "digest": dig, "profile": prof, "reason": "Kayıt güncel değil", "error": err}
            continue
        if rec.get("byok"):
            result[p.id] = {"fresh": True, "digest": dig, "profile": prof, "reason": None, "error": None}
            continue
        if err is not None or dig is None:
            result[p.id] = {"fresh": False, "digest": None, "profile": prof, "reason": err or "Girdi eksik", "error": err}
            continue
        if rec.get("digest") != dig:
            reason = "Rötuş sırada" if p.retouch is not None else "Ayar veya istem değişti"
            result[p.id] = {"fresh": False, "digest": dig, "profile": prof, "reason": reason, "error": None}
            continue
        # Ebeveyn zincir take degisimi denetimi (input_shas)
        saved_shas = rec.get("input_shas")
        dep_changed = False
        if isinstance(saved_shas, dict) and saved_shas:
            for dep_id, saved_sha in saved_shas.items():
                dep_p = by_id.get(dep_id)
                if dep_p is None:
                    continue
                dep_file = root / photo_target(dep_p)
                if not dep_file.is_file():
                    dep_changed = True
                    break
                cur_sha = file_sha256(dep_file)
                if cur_sha != saved_sha:
                    dep_changed = True
                    break
        if dep_changed:
            result[p.id] = {"fresh": False, "digest": dig, "profile": prof, "reason": "Girdi değişti", "error": None}
            continue
        result[p.id] = {"fresh": True, "digest": dig, "profile": prof, "reason": None, "error": None}
    return result


def _open(path: Path):
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    return Image.open(path)


def conform_input(path: Path, megapixels: float, cache: Path, is_mask: bool = False) -> Path:
    """Modele gidecek gorsel gereginden buyukse kucultulmus kopyasini verir (yukleme kucuk kalsin).

    Model her referansi zaten `megapixels` boyutuna getirir; teslim boyutunda render edilmis yerlesim karesini (orn.
    2912 px) oldugu gibi yuklemek yuzlerce karede gigabaytlarca bos yuklemedir. Ozet (digest) ASIL dosyadan hesaplanir.
    Maskeler (is_mask=True) gri ton ve BILINEAR ile kucultulur: LANCZOS'un siyah-beyaz kenar halkalanmasi onlenir."""
    try:
        with _open(path) as im:
            w, h = im.size
            limit = megapixels * 1024 * 1024 * 1.15
            if w * h <= limit:
                return path
            k = (megapixels * 1024 * 1024 / (w * h)) ** 0.5
            tag = hashlib.sha1(str(path.resolve()).encode("utf-8")).hexdigest()[:8]
            suffix = "_m" if is_mask else ""
            out = cache / f"{path.stem}_{tag}_{round(megapixels * 100)}_{int(path.stat().st_mtime)}{suffix}.png"
            if not out.is_file():
                cache.mkdir(parents=True, exist_ok=True)
                from PIL import Image
                mode = "L" if is_mask else "RGB"
                filt = Image.BILINEAR if is_mask else Image.LANCZOS
                im.convert(mode).resize((max(16, round(w * k)), max(16, round(h * k))), filt).save(out)
            return out
    except OSError:
        return path


def draft_photos(project: Project, only: list[str] | None = None, seeds: list[int] | None = None) -> Project:
    """Fotograf taslak/seed taramasi icin gecici proje kopyasi (05_outputs/drafts/<id>__s<seed>.png).

    Hiz ve kredi tasarrufu icin taslaklar en fazla 1 MP ve 1x (buyutmesiz) uretilir; gercek kareye dokunmaz."""
    adapter = photo_adapter(project)
    base = [p for p in project.photos if not only or p.id in only]
    if only:
        unknown = sorted(set(only) - {p.id for p in project.photos})
        if unknown:
            raise ProjectError(f"bilinmeyen fotograf: {', '.join(unknown)}")
    if seeds is not None and (not seeds or len(set(seeds)) != len(seeds) or any(not 0 <= int(x) < 2**31 for x in seeds)):
        raise ProjectError("seed listesi bos olamaz, tekrar iceremez; degerler 0..2^31 araliginda olmali")
    data = project.model_dump()
    default_seed = int(adapter.MANIFEST["defaults"].get("seed", 42))
    out = []
    for ph in base:
        own_seed = ph.seed if ph.seed is not None else default_seed
        mp = min(1.0, adapter.megapixels_of(ph))
        for seed in (seeds or [own_seed]):
            d = ph.model_dump()
            d["id"] = draft_id(ph.id, int(seed))
            if len(d["id"]) > 64:
                raise ProjectError(f"{ph.id}: taslak adi icin fotograf kimligi cok uzun")
            d["seed"] = int(seed)
            d["megapixels"] = mp
            d["upscale"] = 1
            out.append(d)
    return Project.model_validate({**data, "photos": out})


_LAB_TRANSFORMS: tuple | None = None


def _lab_transforms():
    """LittleCMS2 C-hizinda sRGB <-> CIELAB donusumleri (yoksa None)."""
    global _LAB_TRANSFORMS
    if _LAB_TRANSFORMS is None:
        try:
            from PIL import ImageCms
            srgb = ImageCms.createProfile("sRGB")
            lab = ImageCms.createProfile("LAB")
            _LAB_TRANSFORMS = (
                ImageCms.buildTransformFromOpenProfiles(srgb, lab, "RGB", "LAB"),
                ImageCms.buildTransformFromOpenProfiles(lab, srgb, "LAB", "RGB"),
            )
        except Exception:  # noqa: BLE001 - ImageCms olmayan ortamlarda RGB yedegine duser
            _LAB_TRANSFORMS = ()
    return _LAB_TRANSFORMS or None


def _apply_contact_shadow(photo, shadow_img, masks: list, strength: float = 0.65):
    """Blender Shadow Catcher (RGBA alpha ya da ters L) temas golgesini urun disindaki masaya carpar."""
    from PIL import Image, ImageChops, ImageFilter
    strength = max(0.0, min(1.0, float(strength)))
    if strength <= 0.0:
        return photo
    if shadow_img.size != photo.size:
        shadow_img = shadow_img.resize(photo.size, Image.BILINEAR)
    if shadow_img.mode in ("RGBA", "LA"):
        alpha = shadow_img.getchannel("A")
    else:
        alpha = ImageChops.invert(shadow_img.convert("L"))
    # Golge urunun KENDISINI degil yalniz altindaki / cevresindeki masayi karartsin.
    # Keskin dis maske kullan: 1-2 px temas kivrimi (micro-AO) bulaniklikla silinmesin.
    if masks:
        union = Image.new("L", photo.size, 0)
        for m in masks:
            union = ImageChops.lighter(union, m)
        outside = ImageChops.invert(union.point(lambda v: 255 if v > 128 else 0))
        alpha = ImageChops.multiply(alpha, outside)
    # 255 = degisiklik yok (1.0x), 0 = tam golge; sicak/notr ortam golgesi icin hafif yumusat
    lut = [max(40, min(255, round(255.0 * (1.0 - (v / 255.0) * strength)))) for v in range(256)]
    shade = alpha.point(lut).convert("RGB")
    return ImageChops.multiply(photo, shade)


def _harmonic_light_field(photo_l, layout_l, excl_mask, grid: int = 32):
    """Kilitli urunlerde dis yuzeydeki (AI / Blender) yonlu isik oranini olcup maske icine harmonik aktarir.

    Kilit (SetLatentNoiseMask) acikken maske ici ham Blender pikseli olarak donar; isigi maske icinden
    olcmek 0 fark verir. Bu fonksiyon yalniz maske DISINDAN ornekleme yapip sinir kosullarini Gauss-Seidel
    Laplace cozumuyle iceri yayar: pencere isigi gradyani ve ortam pozlamasi baskiyi bogmadan urune akar.
    """
    from PIL import Image, ImageFilter

    p_s = photo_l.resize((grid, grid), Image.BILINEAR)
    b_s = layout_l.resize((grid, grid), Image.BILINEAR)
    m_s = excl_mask.resize((grid, grid), Image.BILINEAR).point(lambda v: 255 if v > 16 else 0)
    m_dil = m_s.filter(ImageFilter.MaxFilter(3))

    ring = m_dil
    for _ in range(max(2, grid // 8)):
        ring = ring.filter(ImageFilter.MaxFilter(3))

    p_bytes, b_bytes, m_bytes, r_bytes = p_s.tobytes(), b_s.tobytes(), m_dil.tobytes(), ring.tobytes()
    n = grid * grid
    known = [False] * n
    vals = [128.0] * n
    ring_ratios: list[float] = []
    for i in range(n):
        if m_bytes[i] == 0:
            known[i] = True
            r = max(0.72, min(1.28, max(24, p_bytes[i]) / max(32, b_bytes[i])))
            vals[i] = r * 128.0
            if r_bytes[i] > 0:
                ring_ratios.append(r)

    if ring_ratios:
        ring_ratios.sort()
        med = max(0.86, min(1.14, ring_ratios[len(ring_ratios) // 2]))
    else:
        med = 1.0
    for i in range(n):
        if not known[i]:
            vals[i] = med * 128.0

    # Dis halka degerlerini hafif yumusat: kucuk objeler (kupa/tabak) urune leke atmasin
    ext = Image.frombytes("L", (grid, grid), bytes(max(0, min(255, round(v))) for v in vals))
    fixed = [float(v) for v in ext.filter(ImageFilter.GaussianBlur(1.2)).tobytes()]
    cur = [fixed[i] if known[i] else med * 128.0 for i in range(n)]

    # Gauss-Seidel yerinde harmonik cozum (32x32'de ~2 ms'de tam yakinsama)
    for _ in range(90):
        for y in range(grid):
            row = y * grid
            for x in range(grid):
                idx = row + x
                if known[idx]:
                    continue
                s = 0.0
                c = 0
                if x > 0:
                    s += cur[idx - 1]
                    c += 1
                if x + 1 < grid:
                    s += cur[idx + 1]
                    c += 1
                if y > 0:
                    s += cur[idx - grid]
                    c += 1
                if y + 1 < grid:
                    s += cur[idx + grid]
                    c += 1
                if c:
                    cur[idx] = s / c

    out = bytes(max(92, min(164, round(0.85 * v + 0.15 * (med * 128.0)))) for v in cur)
    return Image.frombytes("L", (grid, grid), out).filter(ImageFilter.GaussianBlur(1.0))


def _surround_ring(excl_mask, size: tuple[int, int]):
    """Kilitli nesnelerin disinda kalan komsu masa/yuzey halkasi (kenar halesi ve golge payi haric)."""
    from PIL import Image, ImageChops, ImageFilter

    ms = excl_mask.resize(size, Image.BILINEAR).point(lambda v: 255 if v > 16 else 0)
    inner = ms.filter(ImageFilter.MaxFilter(5))
    outer = inner.filter(ImageFilter.MaxFilter(25))
    return ImageChops.subtract(outer, inner)


def _match_sensor_grain(matched, photo, mask, grain: float):
    """AI fotografindaki gercek sensor grenini olcup yapistirilan urune esler (karosuz MAD + sigma=0.6)."""
    grain = max(0.0, min(1.0, float(grain)))
    if grain <= 0.0:
        return matched
    try:
        from . import compositing as comp
        tgt = comp.pil_to_float(matched)
        ref = comp.pil_to_float(photo)
        m = comp.mask_to_float(mask)
        out = comp.match_sensor_grain(tgt, ref, mask=m, strength=grain)
        return comp.float_to_pil(out)
    except Exception:  # noqa: BLE001 - numpy olmayan minimal ortam yedegi
        import random
        from PIL import Image, ImageChops, ImageFilter, ImageStat
        inv = ImageChops.invert(mask)
        small = (min(384, photo.width), min(384, photo.height))
        p_s = photo.resize(small, Image.BILINEAR).convert("L")
        hp = ImageChops.difference(p_s, p_s.filter(ImageFilter.GaussianBlur(1.2)))
        sigma = ImageStat.Stat(hp, inv.resize(small, Image.BILINEAR)).mean[0]
        amp = min(7.5, max(0.0, sigma * 1.45 * grain))
        if amp < 0.45:
            return matched
        rng = random.Random(photo.width * 1009 + photo.height * 37)
        tile_sz = 128
        noise_bytes = bytes(
            max(0, min(255, round(128.0 + rng.gauss(0.0, amp))))
            for _ in range(tile_sz * tile_sz)
        )
        tile = Image.frombytes("L", (tile_sz, tile_sz), noise_bytes)
        field = Image.new("L", matched.size)
        for y in range(0, matched.height, tile_sz):
            for x in range(0, matched.width, tile_sz):
                field.paste(tile, (x, y))
        pos = field.point([max(0, v - 128) for v in range(256)]).convert("RGB")
        neg = field.point([max(0, 128 - v) for v in range(256)]).convert("RGB")
        return ImageChops.subtract(ImageChops.add(matched, pos), neg)


def _match_and_paste(
    photo,
    source,
    mask,
    grain: float = 0.35,
    layout=None,
    excl_mask=None,
    *,
    align_mode: str = "ncc",
    reflection: bool = False,
):
    """source'u (gercek urun) FFT/NCC hizalama + lineer Relight Transfer + Push-Pull + MAD gren ile photo'ya oturtur.

    1) Mod A (Kilitli urun, `layout` != None): dis yuzeydeki AI/layout lineer isik oranini Push-Pull ile aktarir.
    2) Mod B (Relight-in-Place, `layout` is None): gradyan NCC/FFT hizalama + frekans-ayirmali lineer Relight Transfer.
    3) Karosuz kanal-basi MAD sensor greni + ZERO_SNAP bit-birebir maske disi koruma.
    """
    from PIL import ImageStat
    sp_check = ImageStat.Stat(photo, mask)
    if not sp_check.count[0]:
        return photo

    try:
        from . import compositing as comp
        res, _rep = comp.align_and_paste_protected(
            source,
            photo,
            mask,
            layout=layout,
            excl_mask=excl_mask,
            align_mode=align_mode,
            relight=True,
            seam_match=True,
            grain=grain,
            reflection=reflection,
        )
        return res
    except Exception:  # noqa: BLE001 - saf PIL yedegi
        pass

    from PIL import Image, ImageChops, ImageCms, ImageFilter
    excl = excl_mask if excl_mask is not None else mask
    transforms = _lab_transforms()
    if transforms:
        to_lab, to_rgb = transforms
        p_lab = ImageCms.applyTransform(photo, to_lab)
        s_lab = ImageCms.applyTransform(source, to_lab)
        pl, pa, pb = p_lab.split()
        sl, sa, sb = s_lab.split()

        if layout is not None:
            b_lab = ImageCms.applyTransform(layout, to_lab)
            bl, ba, bb = b_lab.split()
            small = (min(256, photo.width), min(256, photo.height))
            ring = _surround_ring(excl, small)
            if ImageStat.Stat(ring).sum[0] > 0:
                da_raw = ImageStat.Stat(pa.resize(small, Image.BILINEAR), ring).mean[0] - ImageStat.Stat(ba.resize(small, Image.BILINEAR), ring).mean[0]
                db_raw = ImageStat.Stat(pb.resize(small, Image.BILINEAR), ring).mean[0] - ImageStat.Stat(bb.resize(small, Image.BILINEAR), ring).mean[0]
                da = max(-10.0, min(10.0, da_raw * 0.50))
                db = max(-12.0, min(14.0, db_raw * 0.50))
            else:
                da, db = 0.0, 0.0
            field = _harmonic_light_field(pl, bl, excl).resize(photo.size, Image.BILINEAR)
            rescale_lut = [min(255, round(v * 255.0 / 128.0)) for v in range(256)]
            sl_lit = ImageChops.multiply(sl, field).point(rescale_lut)
            sa_m = sa.point([max(0, min(255, round(v + da))) for v in range(256)])
            sb_m = sb.point([max(0, min(255, round(v + db))) for v in range(256)])
            lit = ImageCms.applyTransform(Image.merge("LAB", (sl_lit, sa_m, sb_m)), to_rgb)
        else:
            spl, ssl = ImageStat.Stat(pl, mask), ImageStat.Stat(sl, mask)
            spa, ssa = ImageStat.Stat(pa, mask), ImageStat.Stat(sa, mask)
            spb, ssb = ImageStat.Stat(pb, mask), ImageStat.Stat(sb, mask)

            l_gain = min(1.35, max(0.75, (spl.stddev[0] or 1.0) / (ssl.stddev[0] or 1.0)))
            l_off = spl.mean[0] - l_gain * ssl.mean[0]
            sl_m = sl.point([max(0, min(255, round(l_gain * v + l_off))) for v in range(256)])

            sw = max(16, min(96, photo.width // 16))
            sh = max(16, min(96, photo.height // 16))
            rad = max(2.0, min(sw, sh) / 8.0)
            lp = pl.resize((sw, sh), Image.BILINEAR).filter(ImageFilter.GaussianBlur(rad))
            lm = sl_m.resize((sw, sh), Image.BILINEAR).filter(ImageFilter.GaussianBlur(rad))
            rbytes = bytes(
                max(100, min(164, round(128.0 * max(16, p_v) / max(24, m_v))))
                for p_v, m_v in zip(lp.tobytes(), lm.tobytes())
            )
            ratio = Image.frombytes("L", (sw, sh), rbytes).resize(photo.size, Image.BILINEAR)
            rescale_lut = [min(255, round(v * 255.0 / 128.0)) for v in range(256)]
            sl_lit = ImageChops.multiply(sl_m, ratio).point(rescale_lut)

            da = max(-14.0, min(14.0, (spa.mean[0] - ssa.mean[0]) * 0.38))
            db = max(-14.0, min(14.0, (spb.mean[0] - ssb.mean[0]) * 0.38))
            sa_m = sa.point([max(0, min(255, round(v + da))) for v in range(256)])
            sb_m = sb.point([max(0, min(255, round(v + db))) for v in range(256)])

            lit = ImageCms.applyTransform(Image.merge("LAB", (sl_lit, sa_m, sb_m)), to_rgb)
    else:
        if layout is not None:
            field = _harmonic_light_field(photo.convert("L"), layout.convert("L"), excl).resize(photo.size, Image.BILINEAR).convert("RGB")
            rescale_lut = [min(255, round(v * 255.0 / 128.0)) for v in range(256)] * 3
            lit = ImageChops.multiply(source, field).point(rescale_lut)
        else:
            ss = ImageStat.Stat(source, mask)
            luts = []
            for c in range(3):
                gain = min(1.65, max(0.60, (sp_check.stddev[c] or 1.0) / (ss.stddev[c] or 1.0)))
                off = sp_check.mean[c] - gain * ss.mean[c]
                luts += [max(0, min(255, round(gain * v + off))) for v in range(256)]
            matched = source.point(luts)
            sw = max(16, min(96, photo.width // 16))
            sh = max(16, min(96, photo.height // 16))
            rad = max(2.0, min(sw, sh) / 8.0)
            lp = photo.resize((sw, sh), Image.BILINEAR).convert("L").filter(ImageFilter.GaussianBlur(rad))
            lm = matched.resize((sw, sh), Image.BILINEAR).convert("L").filter(ImageFilter.GaussianBlur(rad))
            rbytes = bytes(
                max(100, min(164, round(128.0 * max(16, p_v) / max(24, m_v))))
                for p_v, m_v in zip(lp.tobytes(), lm.tobytes())
            )
            ratio = Image.frombytes("L", (sw, sh), rbytes).resize(photo.size, Image.BILINEAR).convert("RGB")
            rescale_lut = [min(255, round(v * 255.0 / 128.0)) for v in range(256)] * 3
            lit = ImageChops.multiply(matched, ratio).point(rescale_lut)

    lit = _match_sensor_grain(lit, photo, mask, grain)
    feather = max(0.7, min(1.4, min(photo.width, photo.height) / 2000.0))
    return Image.composite(lit, photo, mask.filter(ImageFilter.GaussianBlur(feather)))


def _same_room(img, room, masks, margin: float = 0.03):
    """Degisen bolgenin (maskelerin birlesimi + pay) DISINDA `room` karesinin piksellerini kullanir: varyantlar arasinda
    oda piksel piksel ayni kalir. Pay, grafikteki yeniden uretim bolgesinden dar tutulur; gecis o bolgenin icinde kalir."""
    from PIL import Image, ImageChops, ImageFilter
    small = (max(8, img.width // 8), max(8, img.height // 8))
    zone = Image.new("L", small, 0)
    for m in masks:
        zone = ImageChops.lighter(zone, m.resize(small, Image.BILINEAR))
    zone = zone.point(lambda v: 255 if v > 24 else 0)
    r = max(1, round(small[0] * max(0.005, float(margin))))
    zone = zone.filter(ImageFilter.MaxFilter(2 * r + 1)).filter(ImageFilter.GaussianBlur(max(1.0, r / 2.5)))
    return Image.composite(img, room, zone.resize(img.size, Image.BILINEAR))


def deliverable_needed(ph: Photo) -> bool:
    return bool(ph.restore or ph.overlays or ph.base or ph.retouch)


def finish_photos(project_dir: str | Path, project: Project, say=print, force: bool = False) -> list[str]:
    """Teslimlik gorselleri hazirlar (bu bilgisayarda, kredi harcamaz): 05_outputs/gorseller/<id>.jpg

    1. Bolgesel rotus (`retouch`) veya ayni oda (`base`): maske disindaki pikseller orijinal kareden korunur.
    2. Urunu geri oturtma (`restore`): gercek urun maskelerin icine geri konur, rengi kareye uydurulur.
    3. Bindirme (`overlays`): seffaf PNG katmanlari (infografik) kareye olceklenip ustune konur.
    Kare, kaynak, maske ya da katman degismediyse yeniden yapilmaz. Eksik dosyada o kare atlanir ve soylenir."""
    from PIL import Image, ImageChops, ImageFilter

    root = Path(project_dir)
    made = []
    for ph in project.photos:
        src = root / photo_target(ph)
        if not deliverable_needed(ph) or not src.is_file():
            continue
        layout_path = None
        try:
            extra = [resolve_frame(root, ref, "ref") for ref in ph.overlays]
            if ph.retouch:
                extra += [resolve_frame(root, ph.retouch.base, "first"), resolve_frame(root, ph.retouch.mask, "first")]
            elif ph.base:
                extra += [resolve_frame(root, x, "first") for x in [ph.base, *ph.area, *ph.lock]]
            if ph.restore and not ph.retouch:
                extra += [resolve_frame(root, ph.restore.source, "first")]
                extra += [resolve_frame(root, m, "first") for m in ph.restore.masks]
                if ph.restore.shadow:
                    extra += [resolve_frame(root, ph.restore.shadow, "first")]
                if ph.lock and ph.layout and ph.layout != ph.restore.source:
                    layout_path = resolve_frame(root, ph.layout, "first")
                    extra.append(layout_path)
        except ProjectError as e:
            say(f"{ph.id}: teslimlik gorsel hazirlanamadi: {str(e).splitlines()[0]}")
            continue
        out = root / photo_final(ph)
        if out.is_file() and not force and out.stat().st_mtime >= max(f.stat().st_mtime for f in [src, *extra]):
            continue
        try:
            img = _open(src).convert("RGB")
            if ph.retouch:
                room = _open(resolve_frame(root, ph.retouch.base, "first")).convert("RGB")
                if room.size != img.size:
                    room = room.resize(img.size, Image.LANCZOS)
                rmask = _open(resolve_frame(root, ph.retouch.mask, "first")).convert("L")
                margin = max(0.008, min(0.03, float(ph.retouch.grow) * 0.75))
                img = _same_room(img, room, [rmask], margin=margin)
            elif ph.base:
                room = _open(resolve_frame(root, ph.base, "first")).convert("RGB")
                if room.size != img.size:
                    room = room.resize(img.size, Image.LANCZOS)
                img = _same_room(img, room, [_open(resolve_frame(root, m, "first")).convert("L") for m in [*ph.area, *ph.lock]])
            if ph.restore and not ph.retouch:
                source = _open(resolve_frame(root, ph.restore.source, "first")).convert("RGB")
                if source.size != img.size:
                    source = source.resize(img.size, Image.LANCZOS)
                layout_img = None
                if layout_path is not None:
                    layout_img = _open(layout_path).convert("RGB")
                    if layout_img.size != img.size:
                        layout_img = layout_img.resize(img.size, Image.LANCZOS)
                loaded_masks = []
                union_mask = Image.new("L", img.size, 0)
                for ref in ph.restore.masks:
                    mask = _open(resolve_frame(root, ref, "first")).convert("L")
                    if mask.size != img.size:
                        mask = mask.resize(img.size, Image.BILINEAR)
                    # 2 px morfolojik kapatma (Max->Min): puzzle parca aralarindaki kilcal siyah cizgileri
                    # dis siniri buyutmeden kapatir (AI piksel sizmasini sifirlar).
                    mask = mask.point(lambda v: 255 if v >= 128 else 0)
                    mask = mask.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))
                    loaded_masks.append(mask)
                    union_mask = ImageChops.lighter(union_mask, mask)
                if ph.restore.shadow:
                    sh_im = _open(resolve_frame(root, ph.restore.shadow, "first"))
                    img = _apply_contact_shadow(img, sh_im, loaded_masks, strength=ph.restore.shadow_strength)
                # Her maske ayni AI referans karesine gore aydinlatilsin (ilk yama ikincinin halkasini etkilemesin)
                ai_ref = img
                for mask in loaded_masks:
                    lit_patch = _match_and_paste(
                        ai_ref, source, mask, grain=ph.restore.grain,
                        layout=layout_img, excl_mask=union_mask,
                    )
                    img = Image.composite(lit_patch, img, mask.filter(ImageFilter.GaussianBlur(
                        max(0.7, min(1.4, min(img.width, img.height) / 2000.0))
                    )))
            for ref in ph.overlays:
                layer = _open(resolve_frame(root, ref, "ref")).convert("RGBA")
                if layer.size != img.size:
                    layer = layer.resize(img.size, Image.LANCZOS)
                img = Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")
            out.parent.mkdir(parents=True, exist_ok=True)
            tmp = out.with_suffix(".tmp.jpg")
            img.save(tmp, quality=93, subsampling=0)
            tmp.replace(out)
            made.append(ph.id)
        except OSError as e:
            say(f"{ph.id}: teslimlik gorsel yazilamadi: {e}")
    if made:
        say(f"teslimlik gorseller hazir: {', '.join(made)}")
    try:
        from . import spec_store
        spec_store.prune_deliverables(root, project)
    except OSError:
        pass
    return made
