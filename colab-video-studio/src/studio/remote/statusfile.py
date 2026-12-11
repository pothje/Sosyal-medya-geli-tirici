"""VM tarafi durum dosyasi + gunluk + VM'i kapatma. Yalniz stdlib.

Yerel orkestrator status.json'u dosya kanalindan (colab download) okur; bu yuzden
yazim atomik olmali (tmp + os.replace).
"""
import json
import os
import threading
import time
import urllib.request

try:
    from . import telemetry
except ImportError:  # VM'de duz dosya olarak calisir
    import telemetry

SCHEMA = 1


class Status:
    def __init__(self, root):
        self.root = root
        self.path = os.path.join(root, "status.json")
        self.events_path = os.path.join(root, "events.jsonl")
        self.log_path = os.path.join(root, "main.log")
        self.data = {
            "schema": SCHEMA,
            "phase": "starting",
            "message": "",
            "error": None,
            "started_at": time.time(),
            "updated_at": time.time(),
            "gpu": None,
            "info": {},
            "jobs": [],
        }
        self._last_save = 0.0
        self._lock = threading.RLock()
        self._telemetry_stop = None

    def start_telemetry(self, interval=5.0):
        """CPU/RAM/disk/GPU olcumlerini duzenli olarak durum dosyasina yazar."""
        def on_sample(data):
            self.data["telemetry"] = data
            self.save()
        self._telemetry_stop = telemetry.start(on_sample, interval)

    def set(self, **kw):
        self.data.update(kw)
        self.save()

    def job(self, job_id):
        for j in self.data["jobs"]:
            if j["id"] == job_id:
                return j
        j = {"id": job_id, "state": "pending", "progress": 0.0, "seconds": None, "output": None, "error": None}
        self.data["jobs"].append(j)
        return j

    def save(self, min_interval=0.0):
        now = time.time()
        if min_interval and now - self._last_save < min_interval:
            return
        with self._lock:                        # olcum is parcacigi da kaydeder
            self._last_save = now
            self.data["updated_at"] = now
            tmp = self.path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(self.data, f, ensure_ascii=False)
            os.replace(tmp, self.path)

    def event(self, kind, **kw):
        rec = {"t": round(time.time(), 2), "kind": kind}
        rec.update(kw)
        with open(self.events_path, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")

    def log(self, msg):
        line = "%s %s" % (time.strftime("%H:%M:%S"), msg)
        print(line, flush=True)
        with open(self.log_path, "a", encoding="utf-8") as f:
            f.write(line + "\n")


def unassign():
    """Colab VM'ini serbest birakir (kredi harcamasini durdurur). Colab disinda no-op.

    google.colab.runtime.unassign() ile ayni cagri; kernel'e/istemciye bagli degil.
    """
    addr = os.environ.get("TBE_RUNTIME_ADDR")
    if not addr:
        return False
    req = urllib.request.Request("http://%s/unassign" % addr, data=b"", method="POST")
    try:
        urllib.request.urlopen(req, timeout=30).read()
        return True
    except Exception:  # noqa: BLE001
        return False
