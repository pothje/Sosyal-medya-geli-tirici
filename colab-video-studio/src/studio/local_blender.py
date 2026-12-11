"""Yerel Blender 3D sahne uretimi (puzzle_scene.py) ve 0 CU hizli yerel onizleme (blender_setup.py).

Colab'a cikmadan once:
  1) Tasarim PNG/JPG'den dogrudan 3D jigsaw .blend sahneleri uretir (04_assets/blender_scenes/).
  2) Herhangi bir Render kaydinin dusuk ornekli (16 sample, <=640px) hizli onizlemesini yerelde alir
     (05_outputs/.cache/previews/<id>.png) — kadraj, baski degisimi ve maske 0 CU ile dogrulanir.
"""
from __future__ import annotations

import json
import subprocess
import tempfile
import time
from importlib import resources
from pathlib import Path
from typing import Callable, Optional

from . import etsy_prep, puzzle_specs
from .project import (
    KEYFRAME_DIR,
    PROJECT_FILE,
    SCENE_DIR,
    ProjectError,
    ensure_layout,
    load_project,
    resolve_frame,
)
from .render import find_blender

PREVIEW_DIR = "05_outputs/.cache/previews"

# Etsy'de yaygin puzzle parca izgaralari (goruntu yogunlugu / render dengesi icin gercekci 3D izgara)
PUZZLE_PRESETS: dict[str, dict] = {
    "110": {"label": "110 Parça (8×10 in)", "cols": 6, "rows": 5, "thick": 0.016},
    "252": {"label": "252 Parça (10×14 in)", "cols": 8, "rows": 6, "thick": 0.014},
    "500": {"label": "500 Parça (16×20 in)", "cols": 10, "rows": 8, "thick": 0.012},
    "1000": {"label": "1000 Parça (20×27 in)", "cols": 12, "rows": 9, "thick": 0.010},
}

ALL_STATES = ("s1_hero_first", "s2_hand_place_first", "s2_hand_place_last", "s3_lifestyle_first")


def _extract_resource(rel: str, dst: Path) -> Path:
    data = resources.files("studio").joinpath(rel).read_bytes()
    dst.write_bytes(data)
    return dst


def build_puzzle_scenes_v3(
    project_dir: str | Path,
    artwork: str | Path,
    *,
    blueprint: str = "bp1149",
    pieces: str | int = "252",
    orientation: str = "auto",
    scene_pack: str = "v3_starter",
    scenes: Optional[list[str]] = None,
    width: Optional[int] = None,
    height: Optional[int] = None,
    samples: int = 64,
    seed: int = 7,
    include_box: bool = True,
    box_label: Optional[str] = None,
    box_title: Optional[str] = None,
    render_local_preview: bool = False,
    register_renders: bool = True,
    register_lock_passes: bool = True,
    blender_exe: Optional[str] = None,
    runner: Optional[Callable] = None,
) -> dict:
    """Master Rehber V3 motoru: Printify/PrintKK 2.0 mm Eska karton, 16-bit SDF, 4×3 makro ve A5 kutu .blend üretir."""
    pdir = Path(project_dir).resolve()
    ensure_layout(pdir)
    project = load_project(pdir)

    art_p = Path(artwork).expanduser()
    if not art_p.is_absolute():
        cand = (pdir / artwork).resolve()
        art_p = cand if cand.is_file() else resolve_frame(pdir, str(artwork), "ref")
    if not art_p.is_file():
        raise ProjectError(f"tasarim gorseli bulunamadi: {artwork}")

    try:
        spec = puzzle_specs.resolve_puzzle_spec(blueprint=blueprint, pieces=pieces, orientation=orientation)
    except ValueError as e:
        raise ProjectError(str(e)) from None

    scene_ids = list(scenes) if scenes else list(puzzle_specs.V3_SCENE_PACKS.get(scene_pack, puzzle_specs.V3_SCENE_PACKS["v3_starter"]))
    unknown = [s for s in scene_ids if s not in puzzle_specs.V3_SCENES]
    if unknown:
        raise ProjectError(f"bilinmeyen V3 sahnesi: {', '.join(unknown)}")
    selected_scenes = {sid: puzzle_specs.V3_SCENES[sid] for sid in scene_ids}

    # Kutu aciksa ve etiket verilmediyse otomatik Printify m8 (1330x1000) KUTU_ETIKET uret
    resolved_label: Optional[str] = None
    label_meta: Optional[dict] = None
    if include_box:
        if box_label:
            lp = Path(box_label).expanduser()
            if not lp.is_absolute():
                cand = (pdir / box_label).resolve()
                lp = cand if cand.is_file() else resolve_frame(pdir, str(box_label), "ref")
            if lp.is_file():
                resolved_label = str(lp.resolve())
        if not resolved_label:
            label_meta = etsy_prep.create_box_label(
                pdir,
                art_p,
                title=box_title or f"{spec['pieces']} Piece Puzzle",
                pieces=spec["pieces"],
                blueprint=spec["blueprint"],
                label_id=f"kutu_etiket_{spec['piece_key']}pc",
            )
            resolved_label = label_meta["abs_path"]

    w = int(width or project.width)
    h = int(height or project.height)
    exe = blender_exe or find_blender()
    scenes_dir = pdir / SCENE_DIR
    scenes_dir.mkdir(parents=True, exist_ok=True)
    preview_dir = pdir / PREVIEW_DIR
    if render_local_preview:
        preview_dir.mkdir(parents=True, exist_ok=True)

    run_fn = runner or (lambda cmd: subprocess.run(
        cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=480
    ))

    cfg_payload = {
        "art": str(art_p.resolve()),
        "out_dir": str(scenes_dir),
        "render_dir": str(preview_dir) if render_local_preview else None,
        "width": w,
        "height": h,
        "samples": max(8, min(256, int(samples))),
        "seed": int(seed),
        "include_box": bool(include_box),
        "box_label": resolved_label,
        "spec": spec,
        "scenes": selected_scenes,
    }

    t0 = time.time()
    with tempfile.TemporaryDirectory(prefix="studio_v3_") as td:
        script = _extract_resource("blender/puzzle_v3.py", Path(td) / "puzzle_v3.py")
        cfg_file = Path(td) / "v3_config.json"
        cfg_file.write_text(json.dumps(cfg_payload, ensure_ascii=False), encoding="utf-8")
        cmd = [exe, "--background", "--python", str(script), "--", "--config", str(cfg_file)]
        cp = run_fn(cmd)
        if cp.returncode != 0:
            tail = ((cp.stdout or "") + "\n" + (cp.stderr or "")).strip()[-1400:]
            raise ProjectError(f"Yerel Blender V3 puzzle sahnesi olusturamadi (kod {cp.returncode}):\n{tail}")

    created_scenes: list[str] = []
    previews: list[str] = []
    for sid in scene_ids:
        bf = scenes_dir / f"{sid}.blend"
        if bf.is_file():
            created_scenes.append(f"{SCENE_DIR}/{bf.name}")
        pf = preview_dir / f"{sid}.png"
        if render_local_preview and pf.is_file():
            previews.append(f"{PREVIEW_DIR}/{pf.name}")

    registered: list[str] = []
    if register_renders and created_scenes:
        raw = json.loads((pdir / PROJECT_FILE).read_text(encoding="utf-8"))
        renders = list(raw.get("renders") or [])
        existing_ids = {r.get("id") for r in renders if isinstance(r, dict)}
        for sid in scene_ids:
            if not (scenes_dir / f"{sid}.blend").is_file():
                continue
            entries = [
                {"id": f"y_{sid}", "scene": sid, "type": "still", "pass": "beauty", "frame": 1, "samples": 96, "width": w, "height": h},
            ]
            if register_lock_passes:
                entries.extend([
                    {"id": f"b_{sid}", "scene": sid, "type": "still", "pass": "beauty", "frame": 1, "samples": 64, "width": w, "height": h, "hide": ["URUN"]},
                    {"id": f"m0_{sid}", "scene": sid, "type": "still", "pass": "mask", "frame": 1, "samples": 8, "width": w, "height": h, "protect": ["URUN"]},
                    {"id": f"s0_{sid}", "scene": sid, "type": "still", "pass": "shadow", "frame": 1, "samples": 32, "width": w, "height": h, "protect": ["URUN"]},
                ])
            for ent in entries:
                if ent["id"] not in existing_ids:
                    renders.append(ent)
                    existing_ids.add(ent["id"])
                    registered.append(ent["id"])
        raw["renders"] = renders
        from .project import Project
        Project.model_validate(raw)
        tmp = (pdir / PROJECT_FILE).with_suffix(".tmp")
        tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(pdir / PROJECT_FILE)

    return {
        "engine": "v3",
        "spec": spec,
        "scenes": created_scenes,
        "registered_renders": registered,
        "previews": previews,
        "box_label": label_meta["path"] if label_meta else box_label,
        "width": w,
        "height": h,
        "seconds": round(time.time() - t0, 1),
    }


def build_puzzle_scenes(
    project_dir: str | Path,
    artwork: str | Path,
    *,
    preset: str = "252",
    cols: Optional[int] = None,
    rows: Optional[int] = None,
    width: Optional[int] = None,
    height: Optional[int] = None,
    gap_row: Optional[int] = None,
    gap_col: Optional[int] = None,
    only: Optional[str] = None,
    samples: int = 48,
    seed: int = 7,
    render_local_preview: bool = False,
    register_renders: bool = True,
    blender_exe: Optional[str] = None,
    runner: Optional[Callable] = None,
    engine: Optional[str] = None,
    blueprint: Optional[str] = None,
    orientation: str = "auto",
    scene_pack: Optional[str] = None,
    scenes: Optional[list[str]] = None,
    include_box: bool = True,
    box_label: Optional[str] = None,
    box_title: Optional[str] = None,
    register_lock_passes: bool = True,
) -> dict:
    """Tasarim gorselinden yerel Blender ile 3D puzzle .blend sahneleri olusturur ve projeye kaydeder."""
    use_v3 = (
        engine == "v3"
        or blueprint is not None
        or scene_pack is not None
        or scenes is not None
        or (only is not None and only in puzzle_specs.V3_SCENES)
    )
    if use_v3 and engine != "v0":
        return build_puzzle_scenes_v3(
            project_dir,
            artwork,
            blueprint=blueprint or "bp1149",
            pieces=preset,
            orientation=orientation,
            scene_pack=scene_pack or "v3_starter",
            scenes=[only] if (only and not scenes) else scenes,
            width=width,
            height=height,
            samples=samples,
            seed=seed,
            include_box=include_box,
            box_label=box_label,
            box_title=box_title,
            render_local_preview=render_local_preview,
            register_renders=register_renders,
            register_lock_passes=register_lock_passes,
            blender_exe=blender_exe,
            runner=runner,
        )
    pdir = Path(project_dir).resolve()
    ensure_layout(pdir)
    project = load_project(pdir)

    # Tasarim gorselini coz (proje ici yol ya da dis dosya)
    art_p = Path(artwork).expanduser()
    if not art_p.is_absolute():
        cand = (pdir / artwork).resolve()
        art_p = cand if cand.is_file() else resolve_frame(pdir, str(artwork), "ref")
    if not art_p.is_file():
        raise ProjectError(f"tasarim gorseli bulunamadi: {artwork}")

    ps = PUZZLE_PRESETS.get(str(preset), PUZZLE_PRESETS["252"])
    c_val = int(cols or ps["cols"])
    r_val = int(rows or ps["rows"])
    if not (2 <= c_val <= 24 and 2 <= r_val <= 24):
        raise ProjectError("cols ve rows 2..24 araliginda olmali")
    if only and only not in ALL_STATES:
        raise ProjectError(f"bilinmeyen sahne durumu: {only!r} (gecerli: {', '.join(ALL_STATES)})")

    w = int(width or project.width)
    h = int(height or project.height)
    exe = blender_exe or find_blender()
    scenes_dir = pdir / SCENE_DIR
    scenes_dir.mkdir(parents=True, exist_ok=True)
    preview_dir = pdir / PREVIEW_DIR
    if render_local_preview:
        preview_dir.mkdir(parents=True, exist_ok=True)

    run_fn = runner or (lambda cmd: subprocess.run(
        cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300
    ))

    t0 = time.time()
    with tempfile.TemporaryDirectory(prefix="studio_puz_") as td:
        script = _extract_resource("blender/puzzle_scene.py", Path(td) / "puzzle_scene.py")
        cmd = [
            exe, "--background", "--python", str(script), "--",
            "--art", str(art_p.resolve()),
            "--out-dir", str(scenes_dir),
            "--width", str(w),
            "--height", str(h),
            "--cols", str(c_val),
            "--rows", str(r_val),
            "--thick", str(ps["thick"]),
            "--seed", str(int(seed)),
            "--samples", str(max(8, min(256, int(samples)))),
        ]
        if gap_row is not None:
            cmd += ["--gap-row", str(int(gap_row))]
        if gap_col is not None:
            cmd += ["--gap-col", str(int(gap_col))]
        if only:
            cmd += ["--only", only]
        if render_local_preview:
            cmd += ["--render-dir", str(preview_dir)]
        cp = run_fn(cmd)
        if cp.returncode != 0:
            tail = ((cp.stdout or "") + "\n" + (cp.stderr or "")).strip()[-1200:]
            raise ProjectError(f"Yerel Blender puzzle sahnesi olusturamadi (kod {cp.returncode}):\n{tail}")

    targets = [only] if only else list(ALL_STATES)
    created_scenes: list[str] = []
    previews: list[str] = []
    for st_name in targets:
        bf = scenes_dir / f"{st_name}.blend"
        if bf.is_file():
            created_scenes.append(f"{SCENE_DIR}/{bf.name}")
        pf = preview_dir / f"{st_name}.png"
        if render_local_preview and pf.is_file():
            previews.append(f"{PREVIEW_DIR}/{pf.name}")

    registered: list[str] = []
    if register_renders and created_scenes:
        raw = json.loads((pdir / PROJECT_FILE).read_text(encoding="utf-8"))
        renders = list(raw.get("renders") or [])
        existing_ids = {r.get("id") for r in renders if isinstance(r, dict)}
        for st_name in targets:
            if not (scenes_dir / f"{st_name}.blend").is_file():
                continue
            if st_name not in existing_ids:
                renders.append({
                    "id": st_name,
                    "scene": st_name,
                    "type": "still",
                    "pass": "beauty",
                    "frame": 1,
                    "engine": "cycles",
                    "resolution": "project",
                })
                registered.append(st_name)
        raw["renders"] = renders
        # Dogrulamali atomik kayit
        from .project import Project
        Project.model_validate(raw)
        tmp = (pdir / PROJECT_FILE).with_suffix(".tmp")
        tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(pdir / PROJECT_FILE)

    return {
        "scenes": created_scenes,
        "registered_renders": registered,
        "previews": previews,
        "preset": preset,
        "cols": c_val,
        "rows": r_val,
        "width": w,
        "height": h,
        "seconds": round(time.time() - t0, 1),
    }


def preview_render_local(
    project_dir: str | Path,
    render_id: str,
    *,
    samples: int = 16,
    max_dim: int = 640,
    frame: Optional[int] = None,
    blender_exe: Optional[str] = None,
    runner: Optional[Callable] = None,
) -> dict:
    """Bir Render kaydinin 0 CU yerel dusuk-cozunurluklu onizlemesini alir (kadraj/baski/maske kontrolu)."""
    pdir = Path(project_dir).resolve()
    project = load_project(pdir)
    render_obj = next((r for r in project.renders if r.id == render_id), None)
    if render_obj is None:
        raise ProjectError(f"render kaydi yok: {render_id}")

    blend_path = pdir / SCENE_DIR / f"{render_obj.scene}.blend"
    if not blend_path.is_file():
        raise ProjectError(f"Blender sahnesi bulunamadi: {SCENE_DIR}/{render_obj.scene}.blend")

    # Hedef en-boy oranini koruyarak hizli onizleme boyutuna olcekle
    base_w = int(render_obj.width or project.width)
    base_h = int(render_obj.height or project.height)
    scale = min(1.0, float(max_dim) / float(max(base_w, base_h, 1)))
    pw = max(64, int(round(base_w * scale / 2) * 2))
    ph = max(64, int(round(base_h * scale / 2) * 2))

    # Sablon gorsellerini proje ici gercek yollara coz
    resolved_images: dict[str, str] = {}
    for slot, rel in (render_obj.images or {}).items():
        resolved_images[slot] = str(resolve_frame(pdir, rel, "ref"))

    spec = {
        "engine": render_obj.engine,
        "samples": max(4, min(64, int(samples))),
        "width": pw,
        "height": ph,
        "pass": render_obj.render_pass,
        "type": "still",
        "protect": list(render_obj.protect or []),
        "camera": render_obj.camera,
        "images": resolved_images,
        "show": list(render_obj.show or []),
        "hide": list(render_obj.hide or []),
    }
    target_frame = int(frame if frame is not None else (render_obj.frame or render_obj.start or 1))
    exe = blender_exe or find_blender()

    out_dir = pdir / PREVIEW_DIR
    out_dir.mkdir(parents=True, exist_ok=True)
    out_png = out_dir / f"{render_id}.png"

    run_fn = runner or (lambda cmd: subprocess.run(
        cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240
    ))

    t0 = time.time()
    with tempfile.TemporaryDirectory(prefix="studio_prev_") as td:
        setup_py = _extract_resource("remote/blender_setup.py", Path(td) / "blender_setup.py")
        out_pat = Path(td) / "frame_####"
        cmd = [
            exe, "--background", str(blend_path),
            "--python", str(setup_py),
            "-o", str(out_pat),
            "-F", "PNG",
            "-f", str(target_frame),
            "--", json.dumps(spec),
        ]
        cp = run_fn(cmd)
        if cp.returncode != 0:
            tail = ((cp.stdout or "") + "\n" + (cp.stderr or "")).strip()[-1200:]
            raise ProjectError(f"Yerel onizleme render hatasi (kod {cp.returncode}):\n{tail}")
        rendered = Path(td) / f"frame_{target_frame:04d}.png"
        if not rendered.is_file():
            cands = sorted(Path(td).glob("frame_*.png"))
            if not cands:
                raise ProjectError("Blender onizleme karesi uretmedi")
            rendered = cands[0]
        tmp = out_png.with_suffix(".tmp.png")
        tmp.write_bytes(rendered.read_bytes())
        tmp.replace(out_png)

    return {
        "render_id": render_id,
        "path": f"{PREVIEW_DIR}/{out_png.name}",
        "width": pw,
        "height": ph,
        "frame": target_frame,
        "pass": render_obj.render_pass,
        "samples": spec["samples"],
        "seconds": round(time.time() - t0, 1),
    }
