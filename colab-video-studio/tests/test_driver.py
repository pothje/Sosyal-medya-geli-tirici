"""CliDriver: Phase 0'da gorulen gercek CLI ciktilarinin ayristirilmasi + yeniden deneme."""
import subprocess

import pytest

from studio.colab.driver import CliDriver, ColabError, parse_status, parse_usage

IDLE = "[phase0] gpu-a100-hm-ass1c0-nqoy32exmv2f | Hardware: A100 | Shape: High-RAM | Variant: GPU | Status: IDLE\n"
BUSY = ("[phase0] gpu-a100-hm-ass1c0-nqoy32exmv2f | Hardware: A100 | Shape: High-RAM | Variant: GPU | "
        "Status: BUSY (exec(C:\\x\\long.py))\n  Last Execution: C:\\x\\long.py at 2026-11-16 00:39:46\n")
SESSIONS = ("[phase0] gpu-a100-hm-ass1c0-nqoy32exmv2f | Hardware: A100 | Shape: High-RAM | Variant: GPU\n"
            "[?] m-s-usc1c10-2ds019apvf3dg | Hardware: CPU | Shape: Standard | Variant: DEFAULT\n")
USAGE = "Current balance: 347.75 compute units\nUsage rate: 8.88/hr\nActive assignments: 1\n"


def test_parse_status_idle_and_busy():
    (s,) = parse_status(IDLE)
    assert (s.name, s.hardware, s.shape, s.busy) == ("phase0", "A100", "High-RAM", False)
    assert s.endpoint == "gpu-a100-hm-ass1c0-nqoy32exmv2f"
    assert parse_status(BUSY)[0].busy is True


def test_parse_sessions_lists_untracked():
    a, b = parse_status(SESSIONS)
    assert a.name == "phase0" and b.name == "?" and b.hardware == "CPU"
    assert parse_status("[colab] No active sessions found on server.\n") == []


def test_parse_usage():
    u = parse_usage(USAGE)
    assert (u.balance, u.rate_per_hour, u.active) == (347.75, 8.88, 1)
    with pytest.raises(ColabError):
        parse_usage("bozuk")


class FakeRunner:
    def __init__(self, script):
        self.script = list(script)   # her eleman: (rc, stdout) | "timeout"
        self.calls = []

    def __call__(self, cmd, **kw):
        self.calls.append(cmd[1:])
        step = self.script.pop(0)
        if step == "timeout":
            raise subprocess.TimeoutExpired(cmd, kw["timeout"])
        rc, out = step
        return subprocess.CompletedProcess(cmd, rc, stdout=out, stderr="")


def drv(script):
    r = FakeRunner(script)
    return CliDriver(exe="colab", runner=r, retry_wait=0), r


def test_retries_after_timeout_and_failure():
    d, r = drv(["timeout", (1, "Connection was lost."), (0, USAGE)])
    assert d.usage().balance == 347.75
    assert len(r.calls) == 3


def test_gives_up_after_retries():
    d, _ = drv(["timeout", "timeout", "timeout"])
    with pytest.raises(ColabError, match="3 deneme"):
        d.usage()


def test_new_does_not_double_create_after_timeout():
    """`new` zaman asimina ugradiysa ama oturum acildiysa ikinci kez acilmaz."""
    d, r = drv(["timeout", (0, IDLE.replace("phase0", "s1"))])
    st = d.new("s1")
    assert st.hardware == "A100"
    assert [c[0] for c in r.calls] == ["new", "status"]


def test_new_fails_when_session_absent():
    d, _ = drv([(1, "no capacity"), (0, "")])
    with pytest.raises(ColabError, match="oturum acilamadi"):
        d.new("s1")


def test_new_reports_gpu_unavailable_clearly():
    """2026-11-16'da gorulen gercek hata: bosta A100 yokken assign istegi 503 doner."""
    err = ("ColabRequestError: Failed to issue request POST\nhttps://colab.research.google.com/tun/m/assign?"
           "nbh=x&variant=GPU&accelerator=A100&shape=hm: Service Unavailable")
    d, _ = drv([(1, err), (0, "")])
    with pytest.raises(ColabError, match="A100 su an musait degil"):
        d.new("s1")


def test_new_omits_high_mem_for_single_shape_g4_and_retries_rejected_shape():
    """G4/L4/H100 tek sekilli (zaten yuksek RAM) kartlardir; --high-mem gonderilince Colab 400 doner."""
    g4_line = "[s-g4] gpu-g4-1 | Hardware: G4 | Shape: Standard | Variant: GPU | Status: IDLE\n"
    d, r = drv([(0, "Created"), (0, g4_line)])
    st = d.new("s-g4", gpu="G4", high_mem=True)
    assert st.hardware == "G4" and st.requested_gpu == "G4"
    assert r.calls[0] == ["new", "-s", "s-g4", "--gpu", "G4"]

    # A100 normalde --high-mem ister; ama reddedilirse high_mem olmadan 1 kez dener
    a100_line = "[s-a] gpu-a100-1 | Hardware: A100 | Shape: Standard | Variant: GPU | Status: IDLE\n"
    d2, r2 = drv([(1, "[colab] Backend rejected accelerator 'A100'."), (0, "Created"), (0, a100_line)])
    st2 = d2.new("s-a", gpu="A100", high_mem=True)
    assert st2.hardware == "A100"
    assert r2.calls[0] == ["new", "-s", "s-a", "--gpu", "A100", "--high-mem"]
    assert r2.calls[1] == ["new", "-s", "s-a", "--gpu", "A100"]

    # Yine reddedilirse okunakli Turkce yetki hatasi verir
    d3, _ = drv([(1, "[colab] Backend rejected accelerator 'H100'."), (0, "")])
    with pytest.raises(ColabError, match="yetkili degil veya kabul edilmedi"):
        d3.new("s-h", gpu="H100", high_mem=True)


def test_download_missing_file_returns_false(tmp_path):
    d, _ = drv([(0, "[colab] Download failed: File or directory not found: content/x")])
    assert d.download("s", "content/x", tmp_path / "x") is False
    assert not (tmp_path / "x").exists()


def test_download_moves_part_file_into_place(tmp_path):
    def runner(cmd, **kw):
        open(cmd[-1], "wb").write(b"veri")       # CLI .part dosyasina yazar
        return subprocess.CompletedProcess(cmd, 0, stdout="[colab] Downloaded", stderr="")

    d = CliDriver(exe="colab", runner=runner, retry_wait=0)
    assert d.download("s", "content/x", tmp_path / "sub" / "x.mp4") is True
    assert (tmp_path / "sub" / "x.mp4").read_bytes() == b"veri"
    assert not (tmp_path / "sub" / "x.mp4.part").exists()


def test_stop_true_when_session_already_gone():
    d, _ = drv([(1, "not found"), (1, "not found"), (1, "not found"), (0, "")])
    assert d.stop("s1") is True


def test_exec_file_sends_env_via_stdin_not_argv(tmp_path, monkeypatch):
    """HF_TOKEN gibi sirlar komut satirina (--env) degil stdin'e gider (ps'te gorunmez)."""
    import io
    script = tmp_path / "launch.py"
    script.write_text("print('ok')\n", encoding="utf-8")
    seen = {}

    class FakeStdin(io.StringIO):
        def close(self):
            seen["stdin"] = self.getvalue()
            super().close()

    class FakeProc:
        def __init__(self, cmd, **kw):
            seen["cmd"] = cmd
            seen["kw"] = kw
            self.stdin = FakeStdin() if kw.get("stdin") == subprocess.PIPE else None
            self.stdout = io.StringIO("ok\n")
        def poll(self):
            return 0

    monkeypatch.setattr(subprocess, "Popen", FakeProc)
    d = CliDriver(exe="colab", retry_wait=0)
    h = d.exec_file("s1", script, env={"HF_TOKEN": "hf_super_secret_1234567890"})
    h._t.join(timeout=2)
    assert "--env" not in seen["cmd"]
    assert all("hf_super_secret_1234567890" not in arg for arg in seen["cmd"])
    assert "os.environ['HF_TOKEN'] = 'hf_super_secret_1234567890'" in seen["stdin"]
    assert "print('ok')" in seen["stdin"]
