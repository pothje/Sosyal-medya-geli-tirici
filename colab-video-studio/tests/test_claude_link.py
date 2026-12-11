"""Claude tarafi: klip notlari, MCP araclari, yeniden degerlendirme, Claude baglantisi."""
import io
import json
import types

import pytest

from studio import feedback, mcp_server
from studio import server as srv
from studio.project import KEYFRAME_DIR, PROJECT_FILE, ProjectError
from studio.server import ClaudeLink, Workspace
from test_server import Client, FakeDoctor, wait_state


# -- notlar ----------------------------------------------------------------------
def test_notes_lifecycle(project_dir):
    n = feedback.add(project_dir, "s1", "  el kadraja geç giriyor  ", clip_sha256="abc")
    assert n["status"] == "open" and n["text"] == "el kadraja geç giriyor" and n["clip_sha256"] == "abc"
    feedback.add(project_dir, "s2", "ışık çok sert")
    assert [x["id"] for x in feedback.request_review(project_dir, "s1")] == [n["id"]]
    assert {x["shot"]: x["status"] for x in feedback.load(project_dir)} == {"s1": "review_requested", "s2": "open"}
    done = feedback.update(project_dir, n["id"], status="resolved", resolution="prompt'ta el girişi öne alındı")
    assert done["resolved_at"] and [x["shot"] for x in feedback.pending(project_dir)] == ["s2"]


def test_notes_validation(project_dir):
    with pytest.raises(ProjectError):
        feedback.add(project_dir, "s1", "   ")
    with pytest.raises(ProjectError):
        feedback.add(project_dir, "", "not")
    n = feedback.add(project_dir, "s1", "not")
    with pytest.raises(ProjectError):
        feedback.update(project_dir, n["id"], status="bitti")
    with pytest.raises(ProjectError):
        feedback.update(project_dir, "yok", status="resolved")
    (project_dir / feedback.NOTES_FILE).write_text("bozuk", encoding="utf-8")
    assert feedback.load(project_dir) == []                      # bozuk dosya programi dusurmez


# -- calisma alani: tek shot duzenleme -----------------------------------------------
def test_update_shot_touches_only_that_shot(project_dir, tmp_path):
    ws = Workspace(tmp_path)
    before = json.loads((project_dir / PROJECT_FILE).read_text(encoding="utf-8"))
    res = ws.update_shot("demo", "s2", {"prompt": "slow macro glide", "seed": None})
    after = json.loads((project_dir / PROJECT_FILE).read_text(encoding="utf-8"))
    assert res["shot"]["prompt"] == "slow macro glide" and "seed" not in res["shot"]
    assert after["shots"][0] == before["shots"][0]                # diger shot'a dokunulmadi
    assert res["state"]["state"] == "pending"


def test_update_shot_adds_validates_and_refuses_id_change(project_dir, tmp_path):
    ws = Workspace(tmp_path)
    ws.update_shot("demo", "s3", {"mode": "i2v", "first": f"{KEYFRAME_DIR}/s2_first.png", "length": 124, "prompt": "new"})
    assert [s["id"] for s in ws.detail("demo")["project"]["shots"]] == ["s1", "s2", "s3"]
    with pytest.raises(srv.ApiError) as e:
        ws.update_shot("demo", "s3", {"length": 100})             # H3: 17n+5 degil
    assert e.value.status == 422 and ws.detail("demo")["project"]["shots"][2]["length"] == 124
    with pytest.raises(srv.ApiError):
        ws.update_shot("demo", "s3", {"id": "baska"})
    assert ws.remove_shot("demo", "s3")["shots"] == ["s1", "s2"]
    with pytest.raises(srv.ApiError):
        ws.update_project("demo", {"model": "wan22"})             # model degistirilemez
    assert ws.update_project("demo", {"notes": "Etsy icin"})["project"]["notes"] == "Etsy icin"


def test_create_writes_guide(tmp_path):
    Workspace(tmp_path).create("yeni", "wan22", 720, 896)
    guide = (tmp_path / "yeni" / srv.GUIDE_FILE).read_text(encoding="utf-8")
    assert "04_assets/keyframes/" in guide and "Wan 2.2" in guide and "4n+1" in guide


# -- MCP -------------------------------------------------------------------------
def rpc(tools, method, params=None, mid=1):
    return mcp_server.handle(tools, {"jsonrpc": "2.0", "id": mid, "method": method, "params": params or {}})


def call(tools, name, **args):
    r = rpc(tools, "tools/call", {"name": name, "arguments": args})["result"]
    return r["isError"], json.loads(r["content"][0]["text"])


@pytest.fixture
def tools(project_dir, tmp_path):
    return mcp_server.Tools(Workspace(tmp_path))


def test_mcp_handshake_and_tool_list(tools):
    init = rpc(tools, "initialize", {"protocolVersion": "2025-06-18"})["result"]
    assert init["protocolVersion"] == "2025-06-18" and init["serverInfo"]["name"] == "colab-video-studio"
    assert mcp_server.handle(tools, {"jsonrpc": "2.0", "method": "notifications/initialized"}) is None
    names = [t["name"] for t in rpc(tools, "tools/list")["result"]["tools"]]
    assert "update_shot" in names and "resolve_feedback" in names
    # Kredi harcayan hicbir arac yok
    assert not any(k in n for n in names for k in ("generate", "run", "start", "batch"))
    assert rpc(tools, "olmayan/yontem")["error"]["code"] == -32601


def test_mcp_rules_project_and_edit(tools, project_dir):
    err, rules = call(tools, "get_rules")
    assert not err and "Kesin kurallar" in rules["rules"] and not rules["rules"].startswith("---")
    assert {m["id"] for m in rules["models"]} == {"minimax_h3", "kandinsky6", "wan22", "wan_vace", "ltx25", "infinitetalk"}
    feedback.add(project_dir, "s1", "kamera çok hızlı")
    feedback.request_review(project_dir, "s1")
    err, proj = call(tools, "get_project", project="demo")
    assert not err and proj["notes"][0]["status"] == "review_requested" and proj["shots"][0]["id"] == "s1"
    err, res = call(tools, "update_shot", project="demo", shot_id="s1", fields={"prompt": "hands open the box slowly"})
    assert not err and res["shot"]["prompt"] == "hands open the box slowly"
    err, res = call(tools, "update_shot", project="demo", shot_id="s1", fields={"mode": "v2v"})
    assert err and res["details"]                                  # dogrulama hatasi arac sonucu olarak doner
    err, res = call(tools, "resolve_feedback", project="demo", note_id=proj["notes"][0]["id"], resolution="hareket yavaslatildi")
    assert not err and res["note"]["status"] == "resolved"
    assert call(tools, "list_feedback", project="demo")[1]["notes"] == []
    assert call(tools, "get_project", project="yok")[0]
    assert call(tools, "update_shot", project="demo")[0]            # eksik arguman
    assert call(tools, "sil_her_seyi")[0]


def test_mcp_add_asset_copies_into_project(tools, project_dir, tmp_path):
    src = tmp_path / "Kış Karesi.png"
    src.write_bytes(b"PNGDATA")
    err, a = call(tools, "add_asset", project="demo", kind="keyframes", source_path=str(src))
    assert not err and a["path"] == f"{KEYFRAME_DIR}/Kis_Karesi.png"
    assert (project_dir / KEYFRAME_DIR / "Kis_Karesi.png").read_bytes() == b"PNGDATA"
    assert call(tools, "add_asset", project="demo", kind="keyframes", source_path=str(tmp_path / "yok.png"))[0]
    (tmp_path / "x.exe").write_bytes(b"x")
    assert call(tools, "add_asset", project="demo", kind="keyframes", source_path=str(tmp_path / "x.exe"))[0]


def test_mcp_stdio_loop(project_dir, tmp_path):
    inp = io.StringIO('{"jsonrpc":"2.0","id":1,"method":"ping"}\nbozuk\n\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n')
    out = io.StringIO()
    mcp_server.run(tmp_path, stdin=inp, stdout=out)
    lines = [json.loads(x) for x in out.getvalue().splitlines()]
    assert lines[0] == {"jsonrpc": "2.0", "id": 1, "result": {}}
    assert lines[1]["error"]["code"] == -32700 and len(lines[2]["result"]["tools"]) == len(mcp_server.TOOLS)


# -- Claude baglantisi ---------------------------------------------------------------
def test_claude_link_connect_installs_skill_and_registers(tmp_path, monkeypatch):
    calls = []

    def fake_run(cmd, timeout):
        calls.append(cmd)
        return types.SimpleNamespace(returncode=1 if cmd[2] == "get" and len(calls) == 1 else 0, stdout="", stderr="")

    monkeypatch.setattr(srv, "claude_exe", lambda: "claude")
    link = ClaudeLink(tmp_path / "ws", home=tmp_path / "home", run=fake_run)
    st = link.status()
    assert st["found"] and not st["registered"] and not st["skill_installed"]
    assert "claude mcp add -s user colab-video-studio --" in st["manual_command"]
    st = link.connect()
    assert st["registered"] and st["skill_installed"]
    assert (tmp_path / "home/.claude/skills/colab-video-studio/SKILL.md").read_text(encoding="utf-8").startswith("---\nname: colab-video-studio")
    add = next(c for c in calls if c[2] == "add")
    assert add[3:6] == ["-s", "user", "colab-video-studio"] and add[-4:-1] == ["-m", "studio.mcp_server", "--workspace"]


def test_claude_link_without_cli(tmp_path, monkeypatch):
    monkeypatch.setattr(srv, "claude_exe", lambda: None)
    link = ClaudeLink(tmp_path, home=tmp_path / "home")
    assert link.status() ["found"] is False
    with pytest.raises(srv.ApiError):
        link.connect()
    assert not (tmp_path / "home").exists()


# -- servis uclari -------------------------------------------------------------------
@pytest.fixture
def served(project_dir, tmp_path, monkeypatch):
    import threading

    seen = []

    def review_runner(project_dir, params, say, on_status, should_stop):
        seen.append((project_dir.name, params))
        say("Claude: prompt güncellendi")
        return {"done": [params["shot"]], "failed": [], "summary": "ok"}

    app = srv.App(tmp_path, runners={"review": review_runner, "generate": review_runner, "render": review_runner},
                  doctor=FakeDoctor(), claude=ClaudeLink(tmp_path, home=tmp_path / "home",
                                                         run=lambda c, t: types.SimpleNamespace(returncode=0, stdout="", stderr="")))
    server = srv.make_server(app, 0)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield Client(server.server_address[1], app.token), seen, monkeypatch
    server.shutdown()
    server.server_close()


def test_notes_and_review_over_http(served, project_dir):
    c, seen, monkeypatch = served
    status, n = c.json("POST", "/api/projects/demo/notes", {"shot": "s1", "text": "el çok geç giriyor"})
    assert status == 200 and n["status"] == "open"
    assert c.json("POST", "/api/projects/demo/notes", {"shot": "s1", "text": ""})[0] == 400
    assert c.json("GET", "/api/projects/demo")[1]["notes"][0]["id"] == n["id"]
    assert c.json("POST", "/api/projects/demo/review", {"shot": "s2", "run": True})[0] == 400      # s2'de not yok

    monkeypatch.setattr(srv, "claude_exe", lambda: None)             # Claude yok: is acilmaz, elle prompt doner
    status, r = c.json("POST", "/api/projects/demo/review", {"shot": "s1", "run": True})
    assert status == 200 and r["job"] is None and not r["claude_found"] and "get_rules" in r["prompt"]
    assert r["notes"][0]["status"] == "review_requested"

    monkeypatch.setattr(srv, "claude_exe", lambda: "claude")
    status, r = c.json("POST", "/api/projects/demo/review", {"shot": "s1", "run": True})
    assert status == 200 and r["job"]["kind"] == "review"
    done = wait_state(c, r["job"]["id"], {"done"})
    assert seen == [("demo", {"shot": "s1"})] and done["result"]["summary"] == "ok"

    status, n2 = c.json("POST", f"/api/projects/demo/notes/{n['id']}", {"status": "resolved", "resolution": "elle kapatildi"})
    assert status == 200 and n2["status"] == "resolved"
    assert c.json("POST", "/api/projects/demo/notes/0000000000", {"status": "resolved"})[0] == 400


def test_claude_endpoints(served):
    c, _, monkeypatch = served
    monkeypatch.setattr(srv, "claude_exe", lambda: "claude")
    status, st = c.json("GET", "/api/claude")
    assert status == 200 and st["found"] and st["registered"] and not st["skill_installed"]
    status, st = c.json("POST", "/api/claude/connect", {})
    assert status == 200 and st["skill_installed"]


def test_mcp_can_define_render_outputs(tools, project_dir):
    from studio.project import SCENE_DIR
    (project_dir / SCENE_DIR).mkdir(parents=True, exist_ok=True)
    (project_dir / SCENE_DIR / "hero.blend").write_bytes(b"BLENDER")
    err, res = call(tools, "set_render", project="demo", render_id="hero_derinlik",
                    fields={"scene": "hero", "type": "animation", "pass": "depth", "start": 1, "end": 124})
    assert not err and res["render"]["pass"] == "depth"
    assert res["state"]["target"] == "04_assets/blender_graybox/hero_derinlik.mp4" and res["state"]["state"] == "pending"
    err, res = call(tools, "set_render", project="demo", render_id="hero_derinlik", fields={"end": 0})
    assert err and res["details"]                                   # end < start: dogrulama hatasi, dosya bozulmaz
    assert call(tools, "get_project", project="demo")[1]["project"]["renders"][0]["end"] == 124
    assert call(tools, "set_render", project="demo", render_id="x", fields={"scene": "hero", "id": "y"})[0]
    assert not call(tools, "remove_render", project="demo", render_id="hero_derinlik")[0]
    assert call(tools, "remove_render", project="demo", render_id="hero_derinlik")[0]
    names = [t["name"] for t in rpc(tools, "tools/list")["result"]["tools"]]
    assert "set_render" in names and not any(k in n for n in names for k in ("generate", "start", "run"))


def test_mcp_command_for_packaged_engine(monkeypatch, tmp_path):
    from studio import server
    assert server.mcp_command(tmp_path)[1:3] == ["-m", "studio.mcp_server"]
    monkeypatch.setattr(server.sys, "frozen", True, raising=False)
    monkeypatch.setattr(server.sys, "executable", "C:/app/studio-engine.exe")
    assert server.mcp_command(tmp_path) == ["C:/app/studio-engine.exe", "mcp", "--workspace", str(tmp_path)]


def test_colab_cli_next_to_the_engine_wins(monkeypatch, tmp_path):
    """Kurulum paketi `colab(.exe)`yi motorun yanina koyar: ayri kurulum gerekmez."""
    from studio.colab import driver
    exe = tmp_path / "colab.exe"
    exe.write_bytes(b"")
    monkeypatch.delenv("STUDIO_COLAB_EXE", raising=False)
    monkeypatch.setattr(driver.sys, "executable", str(tmp_path / "studio-engine.exe"))
    monkeypatch.setattr(driver.shutil, "which", lambda name: "C:/baska/colab.exe")
    assert driver.find_colab_exe() == str(exe)


def test_selfcheck_lists_every_file_the_engine_reads_at_runtime(capsys):
    """Kurulu program bu dosyalari bulamazsa uretim baslamaz (2026-11-17'de oldu): liste eksiksiz ve kaynakta mevcut olmali."""
    from studio import cli, remote
    from studio.render import VM_FILES

    names = cli.packaged_resources()
    for n in list(remote.FILES) + list(VM_FILES):
        assert f"remote/{n}" in names
    assert {"shot_templates.json", "claude/SKILL.md", "adapters/ltx25/manifest.json"} <= set(names)
    assert cli.main(["selfcheck"]) == 0
    assert "paket dosyasi yerinde" in capsys.readouterr().out


def test_mcp_setup_project_and_check_project_atomic_one_shot(tools, tmp_path):
    """Claude tek seferde setup_project + check_project ile proje kurup guncelleyebilir; mevcut 05_outputs korunur."""
    frame = tmp_path / "hero_kare.png"
    frame.write_bytes(b"PNG-DATA")
    err, rules = call(tools, "get_rules")
    assert not err and {m["id"] for m in rules["photo_models"]} == {"flux3_klein", "flux2_dev", "qwen_edit", "qwen_image21"}

    err, rep = call(
        tools, "setup_project",
        project="tek_sefer",
        spec={
            "model": "wan22", "width": 720, "height": 1280,
            "shots": [{"id": "s1", "mode": "i2v", "first": "04_assets/keyframes/hero_kare.png",
                       "preset": "fast", "prompt": "Slow push in across the desk, no hands."}],
        },
        assets=[{"kind": "keyframes", "source_path": str(frame)}],
    )
    assert not err and rep["ready"] is True and rep["pending"]["shots"] == 1
    assert any("nag: 5.0" in w for w in rep["warnings"])            # Wan fast + "no hands" uyarisi yakalandi
    assert rep["assets_copied"] == [f"{KEYFRAME_DIR}/hero_kare.png"]

    # Mevcut uretilmis klip guncelleme sirasinda korunmali
    existing_clip = tools.ws.dir("tek_sefer") / "05_outputs" / "renders" / "s1.mp4"
    existing_clip.parent.mkdir(parents=True, exist_ok=True)
    existing_clip.write_bytes(b"MP4-KEEP")

    err, rep2 = call(
        tools, "setup_project",
        project="tek_sefer",
        spec={
            "model": "wan22", "width": 720, "height": 1280,
            "shots": [{"id": "s1", "mode": "i2v", "first": "04_assets/keyframes/hero_kare.png",
                       "preset": "fast", "nag": 5.0, "prompt": "Slow push in across the desk, no hands."}],
        },
    )
    assert not err and rep2["ready"] is True and rep2["warnings"] == []
    assert existing_clip.read_bytes() == b"MP4-KEEP"

    err, chk = call(tools, "check_project", project="tek_sefer")
    assert not err and chk["ready"] is True and chk["warnings"] == []


def test_import_folder_update_preserves_existing_outputs(tmp_path):
    """import_folder(update=True) 05_outputs altini koruyup girdileri ve project.json'i yeniler."""
    ws = Workspace(tmp_path / "ws")
    src = tmp_path / "src_proj"
    (src / KEYFRAME_DIR).mkdir(parents=True)
    (src / KEYFRAME_DIR / "a.png").write_bytes(b"v1")
    (src / PROJECT_FILE).write_text(json.dumps({
        "project": "yenilenen", "model": "wan22", "width": 720, "height": 896,
        "shots": [{"id": "s1", "mode": "i2v", "first": f"{KEYFRAME_DIR}/a.png", "prompt": "v1 prompt text here"}],
    }), encoding="utf-8")
    ws.import_folder(str(src))
    clip = ws.dir("yenilenen") / "05_outputs" / "renders" / "s1.mp4"
    clip.parent.mkdir(parents=True, exist_ok=True)
    clip.write_bytes(b"EXISTING_CLIP")

    (src / KEYFRAME_DIR / "a.png").write_bytes(b"v2-new")
    (src / PROJECT_FILE).write_text(json.dumps({
        "project": "yenilenen", "model": "wan22", "width": 720, "height": 896,
        "shots": [{"id": "s1", "mode": "i2v", "first": f"{KEYFRAME_DIR}/a.png", "prompt": "v2 updated prompt text"}],
    }), encoding="utf-8")
    det = ws.import_folder(str(src), update=True)
    assert det["project"]["shots"][0]["prompt"] == "v2 updated prompt text"
    assert (ws.dir("yenilenen") / KEYFRAME_DIR / "a.png").read_bytes() == b"v2-new"
    assert clip.read_bytes() == b"EXISTING_CLIP"

