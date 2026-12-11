"""VM iscisi: sahte bir ComfyUI HTTP sunucusuna karsi kuyruk isleme."""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from studio.remote import worker
from studio.remote.comfy import Comfy, ComfyError, find_output
from studio.remote.statusfile import Status


class FakeComfy:
    """/prompt, /history, /free, /interrupt, /object_info. 'fail' iceren graf hata verir,
    'reject' iceren graf 400 doner. Cikti dosyasini comfy_dir/output'a yazar."""

    def __init__(self, comfy_dir):
        self.comfy_dir = comfy_dir
        self.prompts = {}
        self.polls = {}
        self.freed = 0
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _send(self, code, obj):
                body = json.dumps(obj).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self):
                n = int(self.headers.get("Content-Length") or 0)
                data = json.loads(self.rfile.read(n) or b"{}")
                if self.path == "/prompt":
                    g = data["prompt"]
                    if "reject" in g:
                        return self._send(400, {"error": "bad graph", "node_errors": {"6": "x"}})
                    pid = "p%d" % (len(outer.prompts) + 1)
                    outer.prompts[pid] = g
                    return self._send(200, {"prompt_id": pid, "node_errors": {}})
                if self.path == "/free":
                    outer.freed += 1
                return self._send(200, {})

            def do_GET(self):
                if self.path.startswith("/object_info/"):
                    node = self.path.rsplit("/", 1)[1]
                    return self._send(200, {node: {}} if node == "MiniMaxH3ImageToVideo" else {})
                if self.path.startswith("/history/"):
                    pid = self.path.rsplit("/", 1)[1]
                    outer.polls[pid] = outer.polls.get(pid, 0) + 1
                    g = outer.prompts.get(pid)
                    if g is None or outer.polls[pid] < 2:      # ilk yoklamada henuz bitmemis
                        return self._send(200, {})
                    if "fail" in g:
                        return self._send(200, {pid: {"status": {"status_str": "error", "completed": False, "messages": [
                            ["execution_error", {"exception_type": "OOM", "exception_message": "CUDA out of memory",
                                                 "node_id": "12", "node_type": "VAEDecode"}]]}, "outputs": {}}})
                    prefix = g["15"]["inputs"]["filename_prefix"]
                    out = outer.comfy_dir / "output"
                    out.mkdir(parents=True, exist_ok=True)
                    (out / f"{prefix}_00001_.mp4").write_bytes(b"MP4-" + prefix.encode())
                    return self._send(200, {pid: {"status": {"status_str": "success", "completed": True},
                                                  "outputs": {"15": {"images": [
                                                      {"filename": f"{prefix}_00001_.mp4", "subfolder": "", "type": "output"}],
                                                      "animated": [True]}}}})
                return self._send(404, {})

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.server = "127.0.0.1:%d" % self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def close(self):
        self.httpd.shutdown()


@pytest.fixture
def fake(tmp_path):
    f = FakeComfy(tmp_path / "ComfyUI")
    yield f
    f.close()


def graph(prefix, **extra):
    return {"15": {"class_type": "SaveVideo", "inputs": {"filename_prefix": prefix}}, **extra}


def test_queue_runs_all_and_survives_a_failed_shot(fake, tmp_path, monkeypatch):
    monkeypatch.setattr("time.sleep", lambda s: None)
    root = tmp_path / "studio"
    root.mkdir()
    cfg = {
        "comfy": {"port": 8188},
        "limits": {"job_timeout_s": 30, "stall_s": 30, "free_every": 2},
        "jobs": [{"id": "a", "graph": graph("a")}, {"id": "b", "graph": graph("b", fail={})},
                 {"id": "c", "graph": graph("c")}, {"id": "d", "graph": graph("d", reject={})}],
    }
    st = Status(str(root))
    failed = worker.run_jobs(str(root), cfg, st, comfy=Comfy(fake.server, comfy_dir=str(fake.comfy_dir)))

    assert [j["id"] for j in failed] == ["b", "d"]
    data = json.loads((root / "status.json").read_text(encoding="utf-8"))
    by = {j["id"]: j for j in data["jobs"]}
    assert data["phase"] == "running"
    assert by["a"]["state"] == "done" and by["a"]["output"]["name"] == "a.mp4"
    assert (root / "out" / "a.mp4").read_bytes() == b"MP4-a"
    assert by["a"]["output"]["bytes"] == 5 and len(by["a"]["output"]["sha256"]) == 64
    assert by["b"]["state"] == "error" and "CUDA out of memory" in by["b"]["error"]
    assert by["c"]["state"] == "done"                       # b'nin hatasi kuyrugu durdurmadi
    assert by["d"]["state"] == "error" and "HTTP 400" in by["d"]["error"]
    assert fake.freed == 2                                  # her 2 shot'ta bir /free
    kinds = [json.loads(l)["kind"] for l in (root / "events.jsonl").read_text(encoding="utf-8").splitlines()]
    assert kinds.count("job_start") == 4 and kinds.count("job_end") == 4


def test_done_jobs_are_not_rerun(fake, tmp_path, monkeypatch):
    monkeypatch.setattr("time.sleep", lambda s: None)
    root = tmp_path / "studio"
    root.mkdir()
    cfg = {"comfy": {"port": 8188}, "limits": {}, "jobs": [{"id": "a", "graph": graph("a")}]}
    st = Status(str(root))
    comfy = Comfy(fake.server, comfy_dir=str(fake.comfy_dir))
    worker.run_jobs(str(root), cfg, st, comfy=comfy)
    worker.run_jobs(str(root), cfg, st, comfy=comfy)
    assert len(fake.prompts) == 1


def test_wait_times_out_and_interrupts(fake, monkeypatch):
    clock = {"t": 1000.0}
    monkeypatch.setattr("time.time", lambda: clock["t"])
    monkeypatch.setattr("time.sleep", lambda s: clock.__setitem__("t", clock["t"] + s))
    c = Comfy(fake.server)
    with pytest.raises(ComfyError, match="bitmedi"):
        c.wait("hic-yok", timeout_s=10, poll_s=3)


def test_has_node(fake):
    c = Comfy(fake.server)
    assert c.has_node("MiniMaxH3ImageToVideo") is True
    assert c.has_node("Yok") is False


def test_find_output_prefers_video():
    entry = {"outputs": {"1": {"images": [{"filename": "a.png"}]}, "2": {"gifs": [{"filename": "b.MP4"}]}}}
    assert find_output(entry)["filename"] == "b.MP4"
    assert find_output({"outputs": {}}) is None


def test_find_output_skips_loader_previews():
    """LoadVideo girdisini onizleme olarak bildirir; uretilen klip odur sanilmamali (H3 kontrol modu, 2026-11-17)."""
    entry = {"outputs": {
        "30": {"videos": [{"filename": "depth.mp4", "subfolder": "", "type": "input"}]},
        "5": {"images": [{"filename": "ref.png", "subfolder": "", "type": "input"}]},
        "12": {"videos": [{"filename": "t4_00001_.mp4", "subfolder": "", "type": "output"}]},
    }}
    assert find_output(entry)["filename"] == "t4_00001_.mp4"
    only_inputs = {"outputs": {"30": {"videos": [{"filename": "depth.mp4", "type": "input"}]}}}
    assert find_output(only_inputs)["filename"] == "depth.mp4"          # baska bir sey yoksa eski davranis
    temp = {"outputs": {"1": {"images": [{"filename": "a.png", "type": "temp"}],
                              "videos": [{"filename": "p.mp4", "type": "temp"}]},
                        "2": {"images": [{"filename": "final.png", "type": "output"}]}}}
    assert find_output(temp)["filename"] == "final.png"


def test_published_output_feeds_the_next_job_and_a_failed_dependency_stops_it(fake, tmp_path, monkeypatch):
    """Fotograf zinciri: 'publish' ciktiyi ComfyUI/input'a koyar; 'needs' bozuksa bagimli is calistirilmaz."""
    monkeypatch.setattr("time.sleep", lambda s: None)
    root = tmp_path / "studio"
    root.mkdir()
    inp = tmp_path / "ComfyUI" / "input"
    cfg = {"comfy": {"port": 8188}, "limits": {}, "jobs": [
        {"id": "a", "graph": graph("a"), "publish": "a.png"},
        {"id": "b", "graph": graph("b"), "needs": ["a"]},
        {"id": "c", "graph": graph("c", fail={}), "publish": "c.png"},
        {"id": "d", "graph": graph("d"), "needs": ["c", "zaten_guncel"]},
    ]}
    st = Status(str(root))
    failed = worker.run_jobs(str(root), cfg, st, comfy=Comfy(fake.server, comfy_dir=str(fake.comfy_dir)), input_dir=str(inp))
    assert [j["id"] for j in failed] == ["c", "d"]
    assert (inp / "a.png").read_bytes() == b"MP4-a" and not (inp / "c.png").exists()
    by = {j["id"]: j for j in json.loads((root / "status.json").read_text(encoding="utf-8"))["jobs"]}
    assert by["b"]["state"] == "done"
    assert by["d"]["state"] == "error" and "onceki kare uretilemedi: c" in by["d"]["error"]
    assert len(fake.prompts) == 3                           # d ComfyUI'ye hic gonderilmedi


def test_progress_listener_filters_foreign_prompt_ids():
    """Baska / onceki prompt_id'ye ait WS hata ve ilerleme mesajlari aktif isi zehirlememeli."""
    from studio.remote.comfy import ProgressListener

    lis = ProgressListener("127.0.0.1:8188", "cid")
    lis.reset("p2")
    assert lis.handle_message({"type": "execution_error", "data": {"prompt_id": "p1", "exception_type": "OldErr"}}) is False
    assert lis.error is None
    assert lis.handle_message({"type": "progress", "data": {"prompt_id": "p1", "value": 9, "max": 10}}) is False
    assert (lis.value, lis.max) == (0, 0)
    assert lis.handle_message({"type": "progress", "data": {"prompt_id": "p2", "value": 4, "max": 16}}) is True
    assert (lis.value, lis.max) == (4, 16)
    assert lis.handle_message({"type": "execution_error", "data": {"prompt_id": "p2", "exception_type": "OOM"}}) is True
    assert lis.error["exception_type"] == "OOM"
