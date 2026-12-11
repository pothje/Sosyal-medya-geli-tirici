"""VM'de sistem olcumleri: CPU, RAM, disk, GPU/VRAM/isi/guc. Yalniz stdlib; Colab disinda da sessizce calisir.

Olcumler durum dosyasina (status.json -> "telemetry") yazilir; yerel taraf dosya kanalindan okur.
"""
import os
import shutil
import subprocess
import threading
import time


def _cpu_times():
    try:
        with open("/proc/stat") as f:
            parts = f.readline().split()[1:]
        vals = [int(x) for x in parts]
        idle = vals[3] + (vals[4] if len(vals) > 4 else 0)
        return sum(vals), idle
    except (OSError, ValueError, IndexError):
        return None


def _ram():
    try:
        info = {}
        with open("/proc/meminfo") as f:
            for line in f:
                k, _, v = line.partition(":")
                info[k] = int(v.split()[0])
        total = info["MemTotal"] / 1e6
        return round(total - info.get("MemAvailable", 0) / 1e6, 1), round(total, 1)
    except (OSError, ValueError, KeyError):
        return None, None


def _opt_float(val):
    try:
        s = val.strip()
        if not s or s.upper() in ("N/A", "[N/A]", "[NOT SUPPORTED]"):
            return None
        return round(float(s), 1)
    except (ValueError, AttributeError):
        return None


def _gpu():
    try:
        out = subprocess.run(
            ["nvidia-smi",
             "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,power.limit",
             "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=10,
        ).stdout.strip().splitlines()
        if not out:
            return None
        parts = [x.strip() for x in out[0].split(",")]
        name, util, used, total, temp = parts[:5]
        res = {
            "name": name,
            "util": int(float(util)),
            "vram_used": round(float(used) / 1024, 1),
            "vram_total": round(float(total) / 1024, 1),
            "temp": int(float(temp)),
        }
        if len(parts) >= 7:
            pw = _opt_float(parts[5])
            pl = _opt_float(parts[6])
            if pw is not None:
                res["power_w"] = pw
            if pl is not None:
                res["power_limit_w"] = pl
        return res
    except Exception:  # noqa: BLE001 - GPU yok / nvidia-smi yok
        return None


def sample(prev_cpu=None, disk_path="/content"):
    """(olcum sozlugu, cpu sayaci). CPU yuzdesi iki ornek arasindaki farktan hesaplanir."""
    cpu_now = _cpu_times()
    cpu = None
    if prev_cpu and cpu_now and cpu_now[0] > prev_cpu[0]:
        total, idle = cpu_now[0] - prev_cpu[0], cpu_now[1] - prev_cpu[1]
        cpu = round(100.0 * (total - idle) / total, 1)
    used, total = _ram()
    try:
        du = shutil.disk_usage(disk_path)
        disk_used, disk_total = round(du.used / 1e9, 1), round(du.total / 1e9, 1)
    except OSError:
        disk_used = disk_total = None
    return {
        "t": round(time.time(), 1),
        "cpu": cpu,
        "ram_used": used,
        "ram_total": total,
        "disk_used": disk_used,
        "disk_total": disk_total,
        "gpu": _gpu(),
    }, cpu_now


def start(on_sample, interval=3.0, disk_path="/content"):
    """Arka planda ornekler; ilk ornegi baglanir baglanmaz alir, sonra her interval'da gunceller."""
    stop = threading.Event()

    def loop():
        prev = _cpu_times()
        # Baglandigi anda ilk canli GPU/CPU/RAM/isi olcumunu hizla yaz (5 sn beklemeden)
        if not stop.wait(min(0.35, max(0.0, float(interval)))):
            try:
                data, prev = sample(prev, disk_path)
                on_sample(data)
            except Exception:  # noqa: BLE001 - olcum hatasi isi durdurmamali
                pass
        while not stop.wait(interval):
            try:
                data, prev = sample(prev, disk_path)
                on_sample(data)
            except Exception:  # noqa: BLE001 - olcum hatasi isi durdurmamali
                pass

    threading.Thread(target=loop, name="studio-telemetry", daemon=True).start()
    return stop
