"""C1–C2 tests: run-plan, photo draft=True, CU cap across pipeline stages, remaining_stages, edit defaults, and HTTP CRUD."""
from __future__ import annotations

import json
import urllib.request
from pathlib import Path

from PIL import Image

from studio import edit as edit_mod, server as srv, settings as settings_mod
from studio.colab import ColabError
from studio.project import KEYFRAME_DIR, PROJECT_FILE, ensure_layout, load_project


def _req(base: str, token: str, method: str, path: str, body=None) -> tuple[int, dict]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"X-Studio-Token": token}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(base + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8"))


def _start_app(tmp_path: Path, runners=None):
    ws = tmp_path / "ws"
    ws.mkdir(exist_ok=True)

    class _FakeDoctor:
        def report(self, fresh: bool = False):
            return {
                "colab": {"found": True, "logged_in": True, "balance": 12.5, "rate_per_hour": 9.0, "active": 0},
                "blender": {"found": False, "version": None},
                "ffmpeg": {"found": False, "install": None},
                "checked_at": 1.0,
            }

    app = srv.App(ws, runners=runners, doctor=_FakeDoctor(), scheduler=False, persist_jobs=False)
    server = srv.make_server(app, 0)
    import threading
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    return app, server, base, app.token


def test_run_plan_photo_draft_and_http_crud_with_hybrid_upgrade(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STUDIO_HOME", str(tmp_path / "home"))
    settings_mod.update({"max_cu_per_job": 0.25, "photo_gpu": "A100", "photo_draft_gpu": "L4"})

    submitted: list[tuple[str, dict]] = []

    def _fake_runner(pdir, params, say, on_status, should_stop):
        submitted.append((pdir.name, dict(params)))
        return {"done": ["ok"], "failed": [], "skipped": []}

    app, server, base, tok = _start_app(
        tmp_path,
        runners={"photo": _fake_runner, "generate": _fake_runner, "render": _fake_runner, "pipeline": _fake_runner},
    )
    try:
        # 1) Create photo-only project
        st, _ = _req(base, tok, "POST", "/api/projects", {
            "name": "p_hybrid", "model": "flux3_klein", "width": 1024, "height": 1024,
        })
        assert st == 200
        pdir = app.ws.dir("p_hybrid")
        Image.new("RGB", (1800, 1800), (120, 130, 140)).save(pdir / "04_assets/references/ref.png")

        # 2) POST /photos (auto-id), PATCH /photos/{id}
        st, created = _req(base, tok, "POST", "/api/projects/p_hybrid/photos", {
            "layout": "04_assets/references/ref.png",
            "prompt": "Warm oak tabletop puzzle matching <ref_image_0>.",
        })
        assert st == 200 and created["photo"]["id"] == "photo_01"

        st, patched = _req(base, tok, "PATCH", "/api/projects/p_hybrid/photos/photo_01", {"seed": 77})
        assert st == 200 and patched["photo"]["seed"] == 77

        # 3) POST /run-plan: truthful estimate, exceeds_cap=True (>0.25 CU), ZERO cache write
        st, plan = _req(base, tok, "POST", "/api/projects/p_hybrid/run-plan", {"kind": "photo"})
        assert st == 200
        assert plan["total_items"] == 1
        assert plan["total_cu"] > 0
        assert plan["exceeds_cap"] is True
        assert plan["balance_cu"] == 12.5
        assert not (pdir / "05_outputs/.cache").exists()

        # 4) Photo draft=True + seeds must return 200 OK (previously 400!)
        st, job = _req(base, tok, "POST", "/api/projects/p_hybrid/photo", {
            "only": ["photo_01"], "draft": True, "seeds": [11, 22],
        })
        assert st == 200 and job["kind"] == "photo"

        # 5) POST /shots on photo-only project auto-upgrades to hybrid while preserving photos + photo_model!
        st, sh = _req(base, tok, "POST", "/api/projects/p_hybrid/shots", {
            "mode": "i2v", "prompt": "Slow editorial orbit across sunlit table.",
        })
        assert st == 200
        assert sh["upgraded_from"] == "flux3_klein"
        assert sh["detail"]["project"]["model"] == "ltx25"
        assert sh["detail"]["project"]["photo_model"] == "flux3_klein"
        assert sh["shot"]["first"] == f"{KEYFRAME_DIR}/photo_01.png"
        assert len(sh["detail"]["project"]["photos"]) == 1
        assert len(sh["detail"]["project"]["shots"]) == 1

        # 6) DELETE photo and shot via HTTP
        st, _ = _req(base, tok, "DELETE", f"/api/projects/p_hybrid/shots/{sh['shot']['id']}")
        assert st == 200
        st, _ = _req(base, tok, "DELETE", "/api/projects/p_hybrid/photos/photo_01")
        assert st == 200

        # 7) DELETE project archives safely to _trash (non-destructive)
        st, arch = _req(base, tok, "DELETE", "/api/projects/p_hybrid")
        assert st == 200 and arch["archived"] == "p_hybrid"
        assert Path(arch["trash_path"]).is_dir()
        assert not pdir.exists()
    finally:
        server.shutdown()


def test_pipeline_tracks_completed_and_remaining_stages_on_capacity_failure(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STUDIO_HOME", str(tmp_path / "home"))
    settings_mod.update({"max_cu_per_job": 0})
    ws = tmp_path / "ws"
    pdir = ws / "pipe_proj"
    ensure_layout(pdir)
    (pdir / "04_assets/blender_scenes").mkdir(parents=True, exist_ok=True)
    (pdir / "04_assets/blender_scenes/s1.blend").write_bytes(b"BLENDER")
    Image.new("RGB", (256, 256), (90, 90, 90)).save(pdir / "04_assets/references/r.png")
    (pdir / PROJECT_FILE).write_text(json.dumps({
        "project": "pipe_proj",
        "model": "ltx25",
        "width": 768,
        "height": 768,
        "photos": [{"id": "p1", "layout": "04_assets/references/r.png", "prompt": "Sunlit puzzle <ref_image_0>."}],
        "shots": [{"id": "s1", "mode": "i2v", "first": f"{KEYFRAME_DIR}/p1.png", "prompt": "Slow pan across sunlit room."}],
    }, indent=2), encoding="utf-8")

    monkeypatch.setattr(srv, "_run_render", lambda *a, **k: {"done": ["s1"], "failed": [], "skipped": [], "cu_spent": 0.4, "seconds": 120})

    def _fail_cap(*a, **k):
        raise ColabError("A100 su an musait degil (Colab 'Service Unavailable' dondurdu).")

    monkeypatch.setattr(srv, "_run_photo", _fail_cap)

    res = srv._run_pipeline(pdir, {}, say=lambda *_: None, on_status=None, should_stop=lambda: False)
    assert res["completed_stages"] == ["render"]
    assert res["remaining_stages"] == ["photo", "video"]
    assert res["cu_spent"] == 0.4
    assert "0.40 CU" in res["error"]


def test_edit_project_reads_project_edit_defaults(tmp_path: Path, monkeypatch):
    pdir = tmp_path / "edit_proj"
    ensure_layout(pdir)
    (pdir / "05_outputs/renders/s1.mp4").write_bytes(b"MP4")
    (pdir / PROJECT_FILE).write_text(json.dumps({
        "project": "edit_proj",
        "model": "ltx25",
        "width": 768,
        "height": 768,
        "shots": [{"id": "s1", "mode": "i2v", "first": "04_assets/keyframes/k.png", "prompt": "Slow glide."}],
        "edit": {"transition": "fade", "transition_s": 0.6, "aspects": ["source", "1:1"]},
    }, indent=2), encoding="utf-8")

    proj = load_project(pdir)
    monkeypatch.setattr(edit_mod, "tool", lambda name: name)

    def _fake_run(cmd, **kw):
        Path(cmd[-1]).write_bytes(b"OUT-MP4")

        class _R:
            returncode = 0
            stderr = ""
        return _R()

    rec = edit_mod.edit_project(pdir, proj, options=None, run=_fake_run, probe_fn=lambda p: (4.0, False))
    assert rec["options"]["transition"] == "fade"
    assert rec["options"]["transition_s"] == 0.6
    assert rec["options"]["aspects"] == ["source", "1:1"]
