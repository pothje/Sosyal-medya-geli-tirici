"""`studio` komutu.

  studio check <proje>            projeyi dogrula, plani ve tahmini goster (GPU acmaz)
  studio run <proje> [--only ID]  Colab'da uret, ciktilari 05_outputs/renders/ altina indir
  studio render <proje>           04_assets/blender_scenes/*.blend sahnelerini Colab'da render et
  studio serve                    arayuz icin yerel motor servisini baslat
  studio mcp                      Claude icin MCP sunucusu (proje araclari; uretim baslatmaz)
  studio doctor                   Colab CLI ve hesap durumunu kontrol et
  studio import-h3 <shots.json> <kare_klasoru> <hedef>   minimax-h3 projesini ice aktar
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from pathlib import Path

from .bundle import make_plan
from .catalog import get_adapter
from .colab import CliDriver, ColabError
from .orchestrator import RunError, pending_jobs, run_project
from .project import KEYFRAME_DIR, PROJECT_FILE, ProjectError, ensure_layout, load_project
from .render import ENGINES, find_blender, render_project


def cmd_check(a) -> int:
    project_dir = Path(a.project).resolve()
    project = load_project(project_dir)
    plan = make_plan(project_dir, project, only=a.only)
    todo = {j.id for j in pending_jobs(project_dir, plan, a.force)}
    adapter = get_adapter(project.model)
    m = adapter.MANIFEST
    shots = [s for s in project.shots if not a.only or s.id in a.only]
    gb = sum(f["bytes"] for f in adapter.files_for(plan.profile, project, shots)) / 1e9
    fps = project.fps or m["constraints"]["fps"]
    print(f"proje   : {project.project}  ({project.width}x{project.height} @ {fps} fps)")
    print(f"model   : {m['display_name']}  profil {plan.profile}  ({gb:.1f} GB agirlik)"
          f"{'' if m.get('audio') else '  [ses uretmez]'}")
    print(f"lisans  : {m['license']['name']} -- {m['license']['warning'] or 'bölge kısıtı yok'}")
    for j, s in zip(plan.jobs, shots):
        frames = ", ".join(f"{k}={p.name}" for k, p in j.inputs.items())
        mark = "URETILECEK" if j.id in todo else "guncel    "
        n = s.length or m["constraints"]["default_frames"]
        preset = project.resolved(s).get("preset")
        print(f"  {mark} {j.id:<18} {s.mode:<6} {n:>3} kare ({n / fps:.1f} sn)"
              f"{'  [' + preset + ']' if preset else ''}  {frames}")
    print(f"{len(todo)} shot uretilecek, {len(plan.jobs) - len(todo)} guncel.")
    return 0


def cmd_run(a) -> int:
    res = run_project(a.project, only=a.only, force=a.force, gpu=a.gpu)
    print(json.dumps({k: res[k] for k in ("run_id", "done", "failed", "skipped") if k in res}, ensure_ascii=False))
    return 0 if not res.get("failed") and not res.get("error") else 1


def cmd_doctor(a) -> int:
    d = CliDriver()
    print(f"colab cli : {d.exe}")
    u = d.usage()
    print(f"bakiye    : {u.balance:.2f} CU, hiz {u.rate_per_hour:.2f}/saat, aktif oturum {u.active}")
    for s in d.sessions():
        print(f"  acik oturum: {s.raw}")
    return 0


def cmd_import_h3(a) -> int:
    src = json.loads(Path(a.shots).read_text(encoding="utf-8"))
    dest = Path(a.dest)
    ensure_layout(dest)
    frames = Path(a.frames)
    src.setdefault("model", "minimax_h3")
    src.pop("weight_tier", None)
    for s in src["shots"]:
        for key in ("first", "last"):
            if s.get(key):
                f = frames / s[key]
                if not f.is_file():
                    raise ProjectError(f"kare yok: {f}")
                shutil.copy2(f, dest / KEYFRAME_DIR / f.name)
                s[key] = f"{KEYFRAME_DIR}/{f.name}"
    (dest / PROJECT_FILE).write_text(json.dumps(src, ensure_ascii=False, indent=2), encoding="utf-8")
    load_project(dest)  # dogrula
    print(f"ice aktarildi: {dest}")
    return 0


def packaged_resources() -> list[str]:
    """Programin calisirken DOSYA olarak okudugu paket verileri (paket icindeki goreli yollar)."""
    from . import colab_media, miniapps, remote
    from .catalog import ADAPTERS, PHOTO_ADAPTERS
    from .render import VM_FILES

    names = (
        {f"remote/{n}" for n in remote.FILES}
        | {f"remote/{n}" for n in VM_FILES}
        | {f"remote/{n}" for n in colab_media.VM_FILES}
    )
    names |= {"blender/graybox_passes.py", "blender/puzzle_scene.py", "blender/puzzle_v3.py", "remote/lora_trainer.py", "claude/SKILL.md", "shot_templates.json"}
    names |= {f"adapters/{a}/manifest.json" for a in ADAPTERS + PHOTO_ADAPTERS}
    names |= set(miniapps.builtin_workflow_paths())
    return sorted(names)


def cmd_selfcheck(a) -> int:
    """Paket verileri yerinde mi? Paketlenmis (PyInstaller) motorda .py betikleri dosya olarak gelmeyebilir:
    2026-11-17'de kurulu program sanal makineye gonderilecek betikleri bulamadi ve uretim baslamadi."""
    from importlib import resources

    root = resources.files("studio")
    missing = [n for n in packaged_resources() if not root.joinpath(n).is_file()]
    from .server import default_ui_dir
    ui = default_ui_dir()
    for n in missing:
        print(f"EKSIK: {n}")
    print(f"arayuz: {ui or 'YOK'}")
    print(f"{len(packaged_resources()) - len(missing)}/{len(packaged_resources())} paket dosyasi yerinde")
    return 1 if missing or (a.need_ui and ui is None) else 0


def cmd_audit(a) -> int:
    """Komple sistem ve kayipsiz optimizasyon denetimi (0 CU, tum alt sistemler)."""
    from .system_audit import run_system_audit

    rep = run_system_audit()
    if getattr(a, "json", False):
        print(json.dumps(rep, ensure_ascii=False, indent=2))
    else:
        print(f"Sistem Denetimi: {rep['passed']}/{rep['total']} gecti · {rep['warned']} uyari · {rep['failed']} hata (Skor: {rep['score']}/100 · {rep['duration_ms']} ms)")
        for cat in rep["categories"]:
            mark = "OK" if cat["fail"] == 0 and cat["warn"] == 0 else ("UYARI" if cat["fail"] == 0 else "HATA")
            print(f"  [{mark:<5}] {cat['label']} ({cat['ok']}/{cat['total']})")
            for chk in cat["checks"]:
                if chk["status"] != "ok":
                    print(f"         - {chk['label']}: {chk['detail']}")
    return 0 if rep["ok"] else 1


def cmd_serve(a) -> int:
    """Arayuzun konustugu yerel servisi baslatir."""
    from .server import serve

    serve(a.workspace, port=a.port, ui_dir=a.ui, dev=a.dev, open_browser=a.open)
    return 0


def cmd_mcp(a) -> int:
    """Claude, Codex ve Antigravity icin MCP sunucusu (stdio)."""
    from .mcp_server import run

    run(a.workspace)
    return 0


def cmd_link_agents(a) -> int:
    """Claude Code, Codex ve Antigravity icin MCP + 3 moduler skill kurulumu/durumu."""
    import json
    from .agent_links import AgentLinks, SUPPORTED_AGENTS

    agents = [x.strip() for x in a.agents.split(",") if x.strip()] if a.agents else list(SUPPORTED_AGENTS)
    links = AgentLinks(Path(a.workspace))
    res = links.status(agents) if a.status else links.connect(agents)
    if a.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        print(f"MCP: {res['mcp_name']}  |  Workspace: {res['workspace']}")
        items = res.get("agents") if a.status else res.get("results")
        for name, info in (items or {}).items():
            mcp_s = "OK" if info.get("mcp_registered") else "EKSİK"
            sk = len(info.get("skills", info.get("skills_written", [])))
            note = f" ({info['note']})" if info.get("note") else ""
            print(f"  - {name:12s}: MCP={mcp_s} | Skiller={sk}/3{note}")
    return 0


def cmd_render(a) -> int:
    """Blender sahnelerini (04_assets/blender_scenes/*.blend) Colab'da render eder."""
    res = render_project(a.project, only=a.only, force=a.force, gpu=a.gpu, engine=a.engine,
                         samples=a.samples, frame=a.frame, blender_version=a.blender_version)
    print(json.dumps({k: res[k] for k in ("done", "failed", "skipped", "seconds", "cu_spent") if k in res},
                     ensure_ascii=False))
    return 0 if not res.get("failed") and not res.get("error") else 1


def cmd_graybox(a) -> int:
    """Graybox sahnesinden golgeli + derinlik videosu uretir (kontrol videosu icin)."""
    import subprocess
    from importlib import resources

    project_dir = Path(a.project).resolve()
    project = load_project(project_dir)
    c = get_adapter(project.model).MANIFEST["constraints"]
    out_dir = project_dir / "04_assets" / "blender_graybox"
    script = resources.files("studio").joinpath("blender/graybox_passes.py")
    cmd = [find_blender(), "--background"]
    if a.blend:
        cmd.append(str(Path(a.blend).resolve()))
    cmd += ["--python", str(script), "--", "--out-dir", str(out_dir), "--name", a.name,
            "--width", str(project.width), "--height", str(project.height),
            "--fps", str(project.fps or c["fps"]), "--frames", str(a.frames or c["default_frames"])]
    if not a.blend:
        cmd.append("--demo")
    cp = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    ok = [l for l in cp.stdout.splitlines() if l.startswith("STUDIO_GRAYBOX_OK")]
    if cp.returncode != 0 or not ok:
        raise ProjectError("Blender render basarisiz:\n" + (cp.stdout + cp.stderr)[-1500:])
    print(ok[-1])
    print(f"kontrol videosu: 04_assets/blender_graybox/{a.name}_depth.mp4")
    return 0


def _macos_path() -> None:
    """Finder'dan veya MCP uzerinden acilan surec PATH'te Homebrew/Claude'u gormeyebilir."""
    if sys.platform != "darwin":
        return
    parts = os.environ.get("PATH", "").split(os.pathsep)
    home = os.path.expanduser("~")
    cands = (
        os.path.join(home, ".local", "bin"),
        os.path.join(home, ".claude", "local"),
        "/opt/homebrew/bin",
        "/opt/homebrew/sbin",
        "/usr/local/bin",
    )
    extra = [d for d in cands if d not in parts and os.path.isdir(d)]
    if extra:
        os.environ["PATH"] = os.pathsep.join([p for p in parts if p] + extra)


def main(argv: list[str] | None = None) -> int:
    _macos_path()
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
        except (AttributeError, ValueError):
            pass
    p = argparse.ArgumentParser(prog="studio", description="Colab Video Studio")
    sub = p.add_subparsers(dest="cmd", required=True)

    c = sub.add_parser("check", help="projeyi dogrula ve plani goster")
    c.add_argument("project")
    c.add_argument("--only", action="append")
    c.add_argument("--force", action="store_true")
    c.set_defaults(fn=cmd_check)

    r = sub.add_parser("run", help="Colab'da uret")
    r.add_argument("project")
    r.add_argument("--only", action="append", help="yalniz bu shot (tekrarlanabilir)")
    r.add_argument("--force", action="store_true", help="guncel ciktilari da yeniden uret")
    r.add_argument("--gpu", default="A100")
    r.set_defaults(fn=cmd_run)

    d = sub.add_parser("doctor", help="Colab CLI ve hesap durumu")
    d.set_defaults(fn=cmd_doctor)

    i = sub.add_parser("import-h3", help="minimax-h3 shots.json + karelerini projeye cevir")
    i.add_argument("shots")
    i.add_argument("frames")
    i.add_argument("dest")
    i.set_defaults(fn=cmd_import_h3)

    g = sub.add_parser("graybox", help="Blender ile graybox + derinlik videosu uret (kontrol videosu)")
    g.add_argument("project")
    g.add_argument("--name", default="scene", help="cikti dosya adi oneki")
    g.add_argument("--blend", help="kendi .blend dosyan (verilmezse ornek masa sahnesi)")
    g.add_argument("--frames", type=int, help="kare sayisi (varsayilan: modelin varsayilani)")
    g.set_defaults(fn=cmd_graybox)

    b = sub.add_parser("render", help="Blender sahnelerini Colab'da render et (kareler keyframes klasorune iner)")
    b.add_argument("project")
    b.add_argument("--only", action="append", help="yalniz bu sahne (dosya adi, uzantisiz; tekrarlanabilir)")
    b.add_argument("--force", action="store_true", help="guncel render'lari da yeniden al")
    b.add_argument("--gpu", default="T4", help="oturum karti (varsayilan T4; render icin yeterli ve ucuz)")
    b.add_argument("--engine", default="cycles", choices=ENGINES,
                   help="cycles (varsayilan, GPU) ya da scene (.blend'deki motor; EEVEE Colab'da calismiyor)")
    b.add_argument("--samples", type=int, help="Cycles ornek sayisi (verilmezse sahnedeki deger)")
    b.add_argument("--frame", type=int, default=1, help="render edilecek kare (varsayilan 1)")
    b.add_argument("--blender-version", help="VM'de kurulacak surum (varsayilan: yereldeki Blender'in surumu)")
    b.set_defaults(fn=cmd_render)

    s = sub.add_parser("serve", help="arayuz icin yerel motor servisini baslat")
    s.add_argument("--workspace", default="projects", help="projelerin durdugu klasor (varsayilan: ./projects)")
    s.add_argument("--port", type=int, default=8765)
    s.add_argument("--ui", help="derlenmis arayuz klasoru (varsayilan: ui/dist)")
    s.add_argument("--dev", action="store_true", help="gelistirme: Vite (5173) kaynagina izin ver, anahtar isteme")
    s.add_argument("--open", action="store_true", help="tarayicida ac")
    s.set_defaults(fn=cmd_serve)

    sc = sub.add_parser("selfcheck", help="paket verilerinin yerinde oldugunu dogrula (kurulum paketi derlemesi kullanir)")
    sc.add_argument("--need-ui", action="store_true", help="derlenmis arayuz de sart")
    sc.set_defaults(fn=cmd_selfcheck)

    au = sub.add_parser("audit", help="komple sistem, adaptor, graf ve optimizasyon denetimi (0 CU)")
    au.add_argument("--json", action="store_true", help="JSON cikti")
    au.set_defaults(fn=cmd_audit)

    m = sub.add_parser("mcp", help="Claude, Codex ve Antigravity icin MCP sunucusu (stdio); uretim baslatmaz")
    m.add_argument("--workspace", default="projects")
    m.set_defaults(fn=cmd_mcp)

    la = sub.add_parser("link-agents", help="Claude Code, Codex ve Antigravity icin MCP + 3 moduler skill bagla")
    la.add_argument("--workspace", default=str(Path.home() / "Documents" / "Colab Video Studio"))
    la.add_argument("--agents", help="Virgul ile ayrilmis liste: claude,codex,antigravity")
    la.add_argument("--status", action="store_true", help="Degisiklik yapmadan baglanti durumunu goster")
    la.add_argument("--json", action="store_true", help="JSON cikti")
    la.set_defaults(fn=cmd_link_agents)

    a = p.parse_args(argv)
    try:
        return a.fn(a)
    except (ProjectError, ColabError, RunError) as e:
        print(f"HATA: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
