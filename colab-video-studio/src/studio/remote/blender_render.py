"""VM'de (arka planda) calisir: Blender'i kur, paketteki render ciktilarini (kare ya da video) uret.

  python blender_render.py <kok>      # <kok>/job.json okunur

Yalniz stdlib. Durum <kok>/status.json'a atomik yazilir (yerel taraf yoklar), ciktilar <kok>/out/.
Cikti turleri: still (tek kare -> PNG) ve animation (kare dizisi -> ffmpeg ile MP4).
Gecisler: beauty (sahnenin kendisi), graybox (tek gri malzeme), depth (derinlik; kontrol videosu icin).

Colab'da olculen (2026-11-16, T4): Cycles+OptiX 33-38 sn/kare (128 ornek, 896x1120); EEVEE ekransiz
calismiyor (Mesa yazilim render'ina dusuyor) -- bu yuzden varsayilan motor Cycles.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time

try:
    from . import telemetry
except ImportError:  # VM'de duz dosya olarak calisir
    try:
        import telemetry
    except ImportError:
        telemetry = None

SAVED_RE = re.compile(r"Saved: ")
RANGE_RE = re.compile(r"STUDIO_RANGE (-?\d+) (-?\d+) (\d+)")
_NVENC_OK = None


def _probe_nvenc():
    """GPU + FFmpeg h264_nvenc donanim kodlayicisi varsa True (otomatik libx264 yedekli)."""
    global _NVENC_OK
    if _NVENC_OK is not None:
        return _NVENC_OK
    try:
        cp = subprocess.run(
            [
                "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=64x64:d=0.04",
                "-frames:v", "1", "-c:v", "h264_nvenc", "-preset", "p4", "-f", "null", "-",
            ],
            capture_output=True, text=True, timeout=20,
        )
        _NVENC_OK = cp.returncode == 0
    except Exception:  # noqa: BLE001
        _NVENC_OK = False
    return _NVENC_OK


def _encode_frames(prefix, first, fps, vf, final, run=None, prefer_nvenc=True):
    """Animasyon karelerini yuksek kaliteli GPU h264_nvenc (CQ 14) veya CPU libx264 (CRF 14) ile MP4 yapar."""
    run = run or sh
    base = ["ffmpeg", "-y", "-v", "error", "-framerate", str(fps), "-start_number", str(first),
            "-i", prefix + "%04d.png", *vf]
    if prefer_nvenc and _probe_nvenc():
        rc, enc, sec = run(
            base + ["-c:v", "h264_nvenc", "-preset", "p6", "-tune", "hq", "-rc", "vbr", "-cq", "14", "-b:v", "0",
                    "-pix_fmt", "yuv420p", "-movflags", "+faststart", final],
            900,
        )
        if rc == 0 and os.path.isfile(final):
            return rc, enc, sec
    return run(
        base + ["-c:v", "libx264", "-crf", "14", "-pix_fmt", "yuv420p", "-movflags", "+faststart", final],
        900,
    )


def sh(cmd, timeout=900):
    """(donus kodu, cikti, saniye). Sure asiminda kod -9."""
    t = time.time()
    try:
        cp = subprocess.run(cmd, shell=isinstance(cmd, str), capture_output=True, text=True, timeout=timeout)
        return cp.returncode, cp.stdout + cp.stderr, round(time.time() - t, 1)
    except subprocess.TimeoutExpired as e:
        out = "".join(x.decode("utf-8", "replace") if isinstance(x, bytes) else (x or "") for x in (e.stdout, e.stderr))
        return -9, out + "\nsure asimi (%s sn)" % timeout, round(time.time() - t, 1)


def stream(cmd, timeout, on_line):
    """Komutu calistirir, her cikti satirinda on_line(satir) cagirir. (donus kodu, son cikti, saniye)."""
    t = time.time()
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    tail = []

    def pump():
        for line in proc.stdout:
            line = line.rstrip("\n")
            tail.append(line)
            del tail[:-60]
            try:
                on_line(line)
            except Exception:  # noqa: BLE001
                pass

    th = threading.Thread(target=pump, daemon=True)
    th.start()
    try:
        rc = proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        proc.kill()
        th.join(timeout=5)
        return -9, "\n".join(tail) + "\nsure asimi (%s sn)" % timeout, round(time.time() - t, 1)
    th.join(timeout=5)
    return rc, "\n".join(tail), round(time.time() - t, 1)


def file_sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


class Status:
    def __init__(self, root, outputs):
        self.path = os.path.join(root, "status.json")
        self.lock = threading.RLock()
        self.data = {"phase": "starting", "message": "", "gpu": "", "steps": {}, "error": None, "telemetry": None,
                     "outputs": [{"id": o["id"], "state": "pending", "progress": 0.0, "type": o.get("type", "still")}
                                 for o in outputs]}
        self.save()

    def save(self, **kw):
        with self.lock:
            self.data.update(kw)
            self.data["updated_at"] = time.time()
            tmp = self.path + ".tmp"
            with open(tmp, "w") as fh:
                json.dump(self.data, fh, indent=1)
            os.replace(tmp, self.path)

    def output(self, oid, **kw):
        with self.lock:
            for o in self.data["outputs"]:
                if o["id"] == oid:
                    o.update(kw)
        self.save()

    def start_telemetry(self, interval=5.0):
        if telemetry is not None:
            telemetry.start(lambda d: self.save(telemetry=d), interval)


def unassign():
    subprocess.call(["sh", "-c", "curl -s -X POST http://$TBE_RUNTIME_ADDR/unassign"],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def arm_deadman(seconds):
    subprocess.Popen(["sh", "-c", "sleep %d; curl -s -X POST http://$TBE_RUNTIME_ADDR/unassign" % int(seconds)],
                     start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def install_blender(root, job, status, run=sh):
    """Blender'i indirip acar; calistirilabilir dosyanin yolunu dondurur."""
    version = job["blender_version"]
    home = "/content/blender-%s-linux-x64" % version
    exe = home + "/blender"
    if not os.path.isfile(exe):
        status.save(phase="install", message="Blender %s indiriliyor" % version)
        rc, out, sec = run("wget -q %s -O /content/blender.tar.xz" % job["url"], 900)
        status.data["steps"]["download_s"] = sec
        if rc:
            raise RuntimeError("Blender indirilemedi (%s): %s" % (job["url"], out[-300:]))
        status.save(message="Blender aciliyor")
        rc, out, sec = run("tar -xf /content/blender.tar.xz -C /content", 600)
        status.data["steps"]["extract_s"] = sec
        if rc:
            raise RuntimeError("Blender arsivi acilamadi: " + out[-300:])
        _, _, sec = run("apt-get -qq install -y libegl1 libgl1 libxi6 libxxf86vm1 libxfixes3 libxrender1 "
                        "libxkbcommon0 libsm6 libice6 > /dev/null 2>&1", 300)
        status.data["steps"]["apt_s"] = sec
    rc, out, _ = run([exe, "--version"], 120)
    if rc:
        raise RuntimeError("Blender calismiyor: " + out[-300:])
    status.data["steps"]["version"] = out.strip().splitlines()[0] if out.strip() else "?"
    status.save()
    return exe


def setup_spec(o, root="", job=None):
    spec = {k: o.get(k) for k in ("engine", "samples", "width", "height", "fps", "pass", "type", "start", "end",
                                  "camera", "camera_preset", "show", "hide", "protect")}
    opt = (job or {}).get("optimization") or {}
    spec["adaptive_sampling"] = bool(opt.get("blender_adaptive", True))
    if o.get("images"):                                 # paket ici yol -> VM'deki tam yol
        spec["images"] = {slot: os.path.join(root, rel) for slot, rel in o["images"].items()}
    return spec


def render_cmd(exe, root, o, out_prefix, job=None):
    """Blender komutu. Bayrak sirasi onemli: once hazirlik betigi, sonra cikti ve render, en sonda '--' + ayar."""
    cmd = [exe, "-b", os.path.join(root, o["file"]), "--python", os.path.join(root, "blender_setup.py"),
           "-o", out_prefix + "####", "-F", "PNG"]
    if o.get("type") == "animation":
        cmd += ["-a"]
    else:
        cmd += ["-f", str(int(o.get("frame") or 1))]
    return cmd + ["--", json.dumps(setup_spec(o, root, job))]


def _finalize_output(root, o, work, prefix, state, t0, status, run=sh, job=None):
    oid = o["id"]
    out_dir = os.path.join(root, "out")
    os.makedirs(out_dir, exist_ok=True)
    frames = sorted(f for f in os.listdir(work) if f.endswith(".png"))
    if not frames:
        return False
    anim = o.get("type") == "animation"
    if anim:
        final = os.path.join(out_dir, oid + ".mp4")
        first = int(re.search(r"(\d+)\.png$", frames[0]).group(1))
        status.output(oid, progress=1.0, message="video kodlaniyor")
        vf = ["-vf", "alphaextract,negate,format=yuv420p"] if o.get("pass") == "shadow" else []
        opt = (job or {}).get("optimization") or {}
        rc, enc, _ = _encode_frames(prefix, first, state["fps"], vf, final, run=run, prefer_nvenc=bool(opt.get("nvenc_encode", True)))
        if rc != 0 or not os.path.isfile(final):
            status.output(oid, state="error", seconds=round(time.time() - t0, 1), error="video kodlanamadi: " + enc[-400:])
            return False
    else:
        final = os.path.join(out_dir, oid + ".png")
        os.replace(os.path.join(work, frames[0]), final)
    shutil.rmtree(work, ignore_errors=True)
    status.output(oid, state="done", progress=1.0, seconds=round(time.time() - t0, 1), device=state["device"],
                  frames_done=len(frames), frames_total=len(frames),
                  output={"name": os.path.basename(final), "bytes": os.path.getsize(final), "sha256": file_sha256(final)})
    return True


def render_blender_batch(exe, root, scene_file, items, job, status, run_stream=stream, run=sh):
    """Tek kalici Blender surecinde ayni .blend dosyasinin birden cok cikisini render eder (sifir surec acma yuku)."""
    batch_payload = []
    work_map = {}
    state_map = {}
    t0_map = {}
    for o in items:
        oid = o["id"]
        work = os.path.join(root, "frames", oid)
        shutil.rmtree(work, ignore_errors=True)
        os.makedirs(work)
        prefix = os.path.join(work, "f_")
        work_map[oid] = (work, prefix, o)
        state_map[oid] = {"total": frame_count(o), "saved": 0, "start": o.get("start"), "fps": o.get("fps") or 24, "device": ""}
        batch_payload.append({
            "id": oid,
            "prefix": prefix,
            "frame": int(o.get("frame") or 1),
            "spec": setup_spec(o, root, job),
        })

    cur_oid = [items[0]["id"]]
    t0_map[cur_oid[0]] = time.time()

    def on_line(line):
        if line.startswith("STUDIO_BATCH_START "):
            oid = line.split(" ", 1)[1].strip()
            cur_oid[0] = oid
            t0_map[oid] = time.time()
            st_o = state_map[oid]
            status.output(oid, state="running", progress=0.0, frames_total=st_o["total"])
            return
        oid = cur_oid[0]
        st_o = state_map.get(oid)
        if not st_o:
            return
        m = RANGE_RE.search(line)
        if m:
            st_o["start"] = int(m.group(1))
            st_o["total"] = int(m.group(2)) - int(m.group(1)) + 1
            st_o["fps"] = int(m.group(3))
        elif line.startswith("STUDIO_CYCLES_DEVICE"):
            st_o["device"] = line.split(None, 1)[1] if " " in line else ""
        elif SAVED_RE.search(line):
            st_o["saved"] += 1
            total = st_o["total"] or 0
            status.output(
                oid,
                frames_done=st_o["saved"],
                frames_total=st_o["total"],
                seconds=round(time.time() - t0_map.get(oid, time.time()), 1),
                progress=round(min(1.0, st_o["saved"] / total), 3) if total else 0.0,
            )

    per_frame = job.get("frame_timeout_s", 180)
    total_timeout = sum(
        job.get("render_timeout_s", 600) + (per_frame * (state_map[o["id"]]["total"] or 250) if o.get("type") == "animation" else 0)
        for o in items
    )
    cmd = [
        exe, "-b", os.path.join(root, scene_file), "--python", os.path.join(root, "blender_setup.py"),
        "--", json.dumps({"batch": batch_payload}),
    ]
    rc, _out, _sec = run_stream(cmd, total_timeout, on_line)
    ok_ids = set()
    for o in items:
        oid = o["id"]
        work, prefix, _ = work_map[oid]
        if _finalize_output(root, o, work, prefix, state_map[oid], t0_map.get(oid, time.time()), status, run=run, job=job):
            ok_ids.add(oid)
    return rc == 0 and len(ok_ids) == len(items), ok_ids


def frame_count(o):
    if o.get("type") != "animation":
        return 1
    if o.get("start") is not None and o.get("end") is not None:
        return max(1, int(o["end"]) - int(o["start"]) + 1)
    return None                                        # sahnenin kendi araligi: Blender soyleyecek


def render_output(exe, root, o, job, status, run_stream=stream, run=sh):
    oid = o["id"]
    out_dir = os.path.join(root, "out")
    os.makedirs(out_dir, exist_ok=True)
    work = os.path.join(root, "frames", oid)
    shutil.rmtree(work, ignore_errors=True)
    os.makedirs(work)
    prefix = os.path.join(work, "f_")
    anim = o.get("type") == "animation"
    state = {"total": frame_count(o), "saved": 0, "start": o.get("start"), "fps": o.get("fps") or 24, "device": ""}
    status.output(oid, state="running", progress=0.0, frames_total=state["total"])
    t0 = time.time()

    def on_line(line):
        m = RANGE_RE.search(line)
        if m:
            state["start"] = int(m.group(1))
            state["total"] = int(m.group(2)) - int(m.group(1)) + 1
            state["fps"] = int(m.group(3))
        elif line.startswith("STUDIO_CYCLES_DEVICE"):
            state["device"] = line.split(None, 1)[1] if " " in line else ""
        elif SAVED_RE.search(line):
            state["saved"] += 1
            total = state["total"] or 0
            status.output(oid, frames_done=state["saved"], frames_total=state["total"], seconds=round(time.time() - t0, 1),
                          progress=round(min(1.0, state["saved"] / total), 3) if total else 0.0)

    per_frame = job.get("frame_timeout_s", 180)
    timeout = job.get("render_timeout_s", 600) + (per_frame * (state["total"] or 250) if anim else 0)
    rc, out, sec = run_stream(render_cmd(exe, root, o, prefix, job), timeout, on_line)
    frames = sorted(f for f in os.listdir(work) if f.endswith(".png"))
    if rc != 0 or not frames:
        status.output(oid, state="error", seconds=sec, error=out[-700:].strip() or "render ciktisi olusmadi (kod %s)" % rc)
        return False
    return _finalize_output(root, o, work, prefix, state, t0, status, run=run, job=job)


def render_all(exe, root, job, status, render=None):
    """Butun ciktilari alir. Tek kareler `parallel` kadar surecle AYNI ANDA; videolar tek tek (her biri karti uzun sure
    doldurur ve ffmpeg calistirir). Bir ciktinin hatasi digerlerini durdurmaz."""
    from concurrent.futures import ThreadPoolExecutor

    render = render or render_output
    outs = job["outputs"]
    stills = [o for o in outs if o.get("type") != "animation"]
    anims = [o for o in outs if o.get("type") == "animation"]
    workers = max(1, min(int(job.get("parallel") or 1), 8, len(stills) or 1))
    done = [0]
    lock = threading.Lock()

    def one(o):
        try:
            render(exe, root, o, job, status)
        except Exception as e:  # noqa: BLE001 - tek ciktinin beklenmeyen hatasi kuyrugu durdurmasin
            status.output(o["id"], state="error", error=str(e)[:700])
        with lock:
            done[0] += 1
            status.save(phase="rendering", message="render %d/%d bitti" % (done[0], len(outs)))

    status.save(phase="rendering", message="render 0/%d (%d surec ayni anda)" % (len(outs), workers))
    opt = job.get("optimization") or {}
    use_batch = (render is render_output) and workers == 1 and bool(opt.get("blender_adaptive", True))
    if use_batch:
        # Ayni .blend dosyasina ait ciktilari tek kalici Blender surecinde grupla (hata olursa tekil yedek)
        groups = []
        by_scene = {}
        for o in stills + anims:
            sf = o.get("file") or ""
            if sf not in by_scene:
                by_scene[sf] = []
                groups.append((sf, by_scene[sf]))
            by_scene[sf].append(o)
        for sf, grp in groups:
            if len(grp) >= 2:
                try:
                    _ok, ok_ids = render_blender_batch(exe, root, sf, grp, job, status)
                except Exception:  # noqa: BLE001
                    ok_ids = set()
                with lock:
                    done[0] += len(ok_ids)
                    status.save(phase="rendering", message="render %d/%d bitti" % (done[0], len(outs)))
                for o in grp:
                    if o["id"] not in ok_ids:
                        one(o)
            else:
                one(grp[0])
        return

    if workers > 1:
        with ThreadPoolExecutor(max_workers=workers) as pool:
            list(pool.map(one, stills))
    else:
        for o in stills:
            one(o)
    for o in anims:
        one(o)


def main(root):
    with open(os.path.join(root, "job.json")) as fh:
        job = json.load(fh)
    arm_deadman(job.get("deadman_s", 1800))
    status = Status(root, job["outputs"])
    status.start_telemetry()
    try:
        _, gpu, _ = sh("nvidia-smi --query-gpu=name,memory.total --format=csv,noheader", 60)
        status.save(gpu=gpu.strip())
        exe = install_blender(root, job, status)
        render_all(exe, root, job, status)
        bad = [o["id"] for o in status.data["outputs"] if o["state"] != "done"]
        status.save(phase="done", message="%d render bitti, %d hatali" % (len(job["outputs"]) - len(bad), len(bad)))
    except Exception as e:  # noqa: BLE001 - her hata durum dosyasina yazilmali
        status.save(phase="error", error=str(e)[:800], message="hata")
    # Yerel taraf ciktilari alip oturumu kapatir; almazsa (yerel surec oldu) VM kendini kapatir.
    time.sleep(job.get("done_grace_s", 600))
    unassign()


if __name__ == "__main__":
    main(sys.argv[1])
