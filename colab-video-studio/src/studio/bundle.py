"""Bir projeyi VM'e gidecek pakete cevirir: run.json + girdi kareleri + VM kodu.

Graflar burada (yerelde) uretilir; VM tarafi modelden bagimsiz kalir.
Her shot icin icerik ozeti (hash) hesaplanir: ayni ozet + mevcut cikti = yeniden uretme.
"""
from __future__ import annotations

import hashlib
import json
import tarfile
import time
import uuid
from dataclasses import dataclass, field
from importlib import resources
from pathlib import Path

from . import media, optimizer, remote, settings as settings_mod, voiceover
from .catalog import get_adapter
from .project import DRAFT_SEP, Project, ProjectError, shot_inputs

CONTROL_CACHE = "05_outputs/.cache/control"   # modele uydurulmus kontrol videolari

DEFAULT_LIMITS = {
    "max_session_s": 3 * 3600,   # olu-adam: her durumda en gec bu surede VM kapanir
    "done_grace_s": 900,         # kuyruk bitince yerel tarafin indirmesi icin bekleme
    "error_grace_s": 180,        # hata sonrasi gunluklerin okunmasi icin bekleme
    "job_timeout_s": 2400,
    "stall_s": 900,
    "free_every": 5,
    "start_timeout_s": 150,      # yerel: VM isi bu surede durum yazmazsa exec yeniden baslatilir
}


@dataclass
class PlannedJob:
    id: str
    graph: dict
    digest: str
    inputs: dict[str, Path] = field(default_factory=dict)
    vm_id: str = ""                                            # VM'deki is kimligi (toplu calismada on ekli)
    vm_names: dict[str, str] = field(default_factory=dict)     # girdi anahtari -> VM'deki dosya adi
    publish: str = ""                                          # cikti bu adla ComfyUI/input'a da konur (zincir)
    needs: list[str] = field(default_factory=list)             # bu calistirmada once bitmesi gereken isler (VM kimligi)

    def __post_init__(self):
        self.vm_id = self.vm_id or self.id
        if not self.vm_names:
            self.vm_names = {k: p.name for k, p in self.inputs.items()}


@dataclass
class Plan:
    project: Project
    adapter_name: str
    profile: str
    jobs: list[PlannedJob]
    run_id: str

    def run_config(self, limits: dict | None = None) -> dict:
        adapter = get_adapter(self.adapter_name)
        m = adapter.MANIFEST
        prof = m["profiles"][self.profile]
        names = sorted({n for j in self.jobs for n in j.vm_names.values()})
        ids = {j.id for j in self.jobs}
        shots = [s for s in self.project.shots if s.id in ids]
        weight_files = adapter.files_for(self.profile, self.project, shots)
        opt_cfg = optimizer.build_run_optimization(
            settings_mod.load().get("optimization"),
            adapter_name=self.adapter_name,
            profile=self.profile,
            job_count=len(self.jobs),
            weights_files=weight_files,
            graphs=[j.graph for j in self.jobs],
        )
        install_fn = getattr(adapter, "install_for", None)
        install_cfg = install_fn(self.profile, self.project, shots) if callable(install_fn) else m["install"]
        return {
            "schema": 1,
            "run_id": self.run_id,
            "project": self.project.project,
            "adapter": self.adapter_name,
            "profile": self.profile,
            "require": {**m["require"], **prof.get("require", {})},
            "limits": {**DEFAULT_LIMITS, **m.get("limits", {}), **(limits or {})},
            "install": install_cfg,
            "weights": {"repo": prof["repo"], "files": weight_files},
            "comfy": m["comfy"],
            "optimization": opt_cfg,
            "inputs": names,
            "jobs": [{"id": j.vm_id, "graph": j.graph, "digest": j.digest,
                      **({"publish": j.publish} if j.publish else {}), **({"needs": j.needs} if j.needs else {})}
                     for j in self.jobs],
        }


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def job_digest(graph: dict, inputs: dict[str, Path], profile: str) -> str:
    payload = {
        "graph": graph,
        "profile": profile,
        "inputs": {k: file_sha256(p) for k, p in sorted(inputs.items())},
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def draft_id(shot_id: str, seed: int) -> str:
    return f"{shot_id}{DRAFT_SEP}{seed}"


def split_draft_id(draft: str) -> tuple[str, int] | None:
    """'s1__s42' -> ('s1', 42); taslak adi degilse None."""
    head, sep, tail = draft.rpartition(DRAFT_SEP)
    return (head, int(tail)) if sep and head and tail.isdigit() else None


def draft_project(project: Project, only: list[str] | None = None, seeds: list[int] | None = None) -> Project:
    """Taslak uretimi icin projenin gecici kopyasi.

    - Her shot modelin taslak kalitesine (manifest `draft_preset`) cekilir; o shot'ta taslak gecersizse
      (orn. Wan'da referanssiz kontrol) shot kendi ayariyla kalir.
    - seeds verilirse her shot o seed'lerin her biri icin cogaltilir (seed taramasi); verilmezse shot'in kendi seed'i.
    - Kopyadaki shot kimligi '<shot>__s<seed>' olur: taslaklar ayri klasore, tam klibe dokunmadan iner.
    Proje dosyasi degismez.
    """
    adapter = get_adapter(project.model)
    m = adapter.MANIFEST
    preset = m.get("draft_preset")
    base = [s for s in project.shots if not only or s.id in only]
    if only:
        unknown = sorted(set(only) - {s.id for s in project.shots})
        if unknown:
            raise ProjectError(f"bilinmeyen shot: {', '.join(unknown)}")
    if seeds is not None and (not seeds or len(set(seeds)) != len(seeds) or any(not 0 <= int(x) < 2**31 for x in seeds)):
        raise ProjectError("seed listesi bos olamaz, tekrar iceremez; degerler 0..2^31 araliginda olmali")
    data = project.model_dump()
    if preset and data.get("components") is not None:
        need = [c["id"] for c in m.get("components", []) if preset in c.get("presets", []) and c.get("ready")]
        data["components"] = list(dict.fromkeys(list(data["components"]) + need))
    settings = getattr(adapter, "settings_for", None)
    shots = []
    for s in base:
        own_seed = (settings(project, s) if settings else project.resolved(s)).get("seed", 42)
        for seed in (seeds or [own_seed]):
            d = s.model_dump()
            d.update(id=draft_id(s.id, int(seed)), seed=int(seed))
            if len(d["id"]) > 64:
                raise ProjectError(f"{s.id}: taslak adi icin shot kimligi cok uzun")
            if preset:
                trial = {**d, "preset": preset}
                probe = Project.model_validate({**data, "shots": [trial]})
                if not adapter.validate(probe):
                    d = trial
            shots.append(d)
    return Project.model_validate({**data, "shots": shots})


def make_plan(project_dir: str | Path, project: Project, bucket: str = "40",
              profile: str | None = None, only: list[str] | None = None, prefix: str = "") -> Plan:
    """prefix: toplu calismada (birden fazla proje tek oturumda) VM'deki is ve dosya adlarinin on eki.
    Ozet (digest) on ekten bagimsizdir: ayni shot tek basina da toplu da ayni ozeti verir."""
    adapter = get_adapter(project.model)
    shots = project.shots
    if only:
        unknown = sorted(set(only) - {s.id for s in shots})
        if unknown:
            raise ProjectError(f"bilinmeyen shot: {', '.join(unknown)}")
        shots = [s for s in shots if s.id in only]
    # Yalniz secili shot'lar uretiliyorsa (orn. Scene Builder'da farkli model kiyaslamasi),
    # baska modele ait eski shot'lar secili shot'in planini engellemesin.
    probe = project.model_copy(update={"shots": shots}) if only else project
    errs = adapter.validate(probe)
    if errs:
        raise ProjectError("model kisitlari:\n" + "\n".join(f"  - {e}" for e in errs))
    eff_fn = getattr(adapter, "effective_profile", None)
    prof = eff_fn(project, bucket, profile) if callable(eff_fn) else adapter.profile_for(bucket, profile)

    jobs: list[PlannedJob] = []
    seen: dict[str, Path] = {}
    m = adapter.MANIFEST
    for s in shots:
        sources = shot_inputs(project_dir, s)      # kullanicinin verdigi dosyalar (ozet bunlardan)
        inputs = dict(sources)                     # VM'e gidecek dosyalar
        s_eff = s
        if (
            project.model == "minimax_h3"
            and getattr(s, "audio_lock", False)
            and "audio" in inputs
            and s.length is None
        ):
            dur = voiceover.probe_audio_duration(inputs["audio"])
            fps_val = project.fps or m["constraints"]["fps"]
            snapped = adapter.snap_frames(int(round(dur * fps_val)))
            s_eff = s.model_copy(update={"length": snapped})
        if "control" in inputs and getattr(adapter, "CONFORM_CONTROL", False):
            inputs["control"] = media.conform_control(
                sources["control"], Path(project_dir) / CONTROL_CACHE,
                fps=project.fps or m["constraints"]["fps"],
                frames=s_eff.length or m["constraints"]["default_frames"],
                width=project.width, height=project.height,
            )
        for p in inputs.values():
            other = seen.setdefault(p.name, p)
            if other.resolve() != p.resolve():
                raise ProjectError(f"ayni adli iki farkli girdi dosyasi: {other} ve {p}")
        names = {k: p.name for k, p in inputs.items()}
        graph = adapter.build_job(project, s_eff, prof, names)
        digest = job_digest(graph, sources, prof)
        if prefix:
            names = {k: prefix + n for k, n in names.items()}
            graph = adapter.build_job(project, s_eff, prof, names)
        jobs.append(PlannedJob(id=s.id, graph=graph, digest=digest, inputs=inputs, vm_id=prefix + s.id, vm_names=names))
    run_id = time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:6]
    return Plan(project=project, adapter_name=project.model, profile=prof, jobs=jobs, run_id=run_id)


def merge_configs(cfgs: list[dict]) -> dict:
    """Ayni model/profildeki birkac projenin calistirma ayarini tek oturumluk ayara birlestirir."""
    if len(cfgs) == 1:
        return cfgs[0]
    out = json.loads(json.dumps(cfgs[0]))
    out["project"] = "+".join(c["project"] for c in cfgs)[:120]
    files = {f.get("dest", f["path"]): f for c in cfgs for f in c["weights"]["files"]}
    out["weights"]["files"] = list(files.values())
    if isinstance(out.get("install"), dict):
        merged_nodes: list[dict] = []
        seen_urls: set[str] = set()
        for c in cfgs:
            for node in (c.get("install") or {}).get("custom_nodes") or []:
                url = str(node.get("url") or node.get("repo") or "").rstrip("/")
                if url and url not in seen_urls:
                    seen_urls.add(url)
                    merged_nodes.append(dict(node))
        out["install"]["custom_nodes"] = merged_nodes
    out["inputs"] = sorted({n for c in cfgs for n in c["inputs"]})
    out["jobs"] = [j for c in cfgs for j in c["jobs"]]
    if isinstance(out.get("optimization"), dict):
        opt = dict(out["optimization"])
        can_compile = optimizer.supports_regional_compile(
            profile=str(out.get("profile") or ""),
            weights_files=(out.get("weights") or {}).get("files"),
            graphs=[j.get("graph") or {} for j in out["jobs"]],
        )
        opt["compile_supported"] = can_compile
        opt["compile_active"] = bool(
            opt.get("regional_compile") and can_compile and len(out["jobs"]) >= int(opt.get("compile_min_batch") or 3)
        )
        if not can_compile:
            opt["compile_skip_reason"] = "quantized_comfy_kitchen"
        out["optimization"] = opt
    return out


def write_bundle_cfg(cfg: dict, files: dict[str, Path], dest: str | Path) -> Path:
    """Paketi dest'e (.tgz) yazar. Icerik: run.json, inputs/<vm adi>, remote/*.py"""
    import io

    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    cfg_bytes = json.dumps(cfg, ensure_ascii=False).encode("utf-8")
    src = resources.files(remote)
    with tarfile.open(dest, "w:gz") as tar:
        info = tarfile.TarInfo("run.json")
        info.size = len(cfg_bytes)
        info.mtime = int(time.time())
        tar.addfile(info, io.BytesIO(cfg_bytes))
        for name in remote.FILES:
            with resources.as_file(src.joinpath(name)) as p:
                tar.add(p, arcname=f"remote/{name}")
        for name, path in sorted(files.items()):
            tar.add(path, arcname=f"inputs/{name}")
    return dest


def plan_files(plan: Plan) -> dict[str, Path]:
    return {j.vm_names[k]: p for j in plan.jobs for k, p in j.inputs.items()}


def write_bundle(plan: Plan, dest: str | Path, limits: dict | None = None) -> Path:
    return write_bundle_cfg(plan.run_config(limits), plan_files(plan), dest)
