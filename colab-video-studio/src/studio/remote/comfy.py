"""ComfyUI HTTP istemcisi (stdlib) + istege bagli websocket ilerleme dinleyicisi (aiohttp).

Tamamlanma bilgisinin kaynagi /history yoklamasidir (minimax-h3/run_h3.py'de dogrulanan yol).
Websocket yalniz ilerleme ve takilma tespiti icindir; kurulamazsa is yine tamamlanir.
"""
import json
import os
import threading
import time
import urllib.error
import urllib.request
import uuid

VIDEO_EXT = (".mp4", ".webm", ".mov", ".mkv")


class ComfyError(RuntimeError):
    pass


class ProgressListener(threading.Thread):
    def __init__(self, server, client_id):
        super().__init__(daemon=True)
        self.server = server
        self.client_id = client_id
        self.active = False
        self.last = time.time()
        self.value = 0
        self.max = 0
        self.node = None
        self.error = None
        self.exc = None
        self.prompt_id = None
        self._halt = False  # not: Thread._stop adini KULLANMA (ic metot)

    def stop(self):
        self._halt = True

    def reset(self, prompt_id=None):
        self.prompt_id = prompt_id
        self.last = time.time()
        self.value = 0
        self.max = 0
        self.node = None
        self.error = None

    def handle_message(self, d):
        """Tek bir ComfyUI WS JSON iletisini isler; baska prompt_id'ye ait eski/yabanci olaylari eler."""
        kind, data = d.get("type"), d.get("data") or {}
        msg_pid = data.get("prompt_id")
        if self.prompt_id and msg_pid and msg_pid != self.prompt_id:
            return False
        self.last = time.time()
        if kind == "progress":
            self.value, self.max = data.get("value", 0), data.get("max", 0)
        elif kind == "executing":
            self.node = data.get("node")
        elif kind == "execution_error":
            self.error = data
        return True

    def run(self):
        try:
            import asyncio

            import aiohttp
        except ImportError as e:
            self.exc = repr(e)
            return

        async def go():
            url = "ws://%s/ws?clientId=%s" % (self.server, self.client_id)
            backoff = 1.0
            async with aiohttp.ClientSession() as s:
                while not self._halt:
                    try:
                        async with s.ws_connect(url, max_msg_size=0, heartbeat=30) as ws:
                            self.active = True
                            backoff = 1.0
                            async for m in ws:
                                if self._halt:
                                    break
                                if m.type != aiohttp.WSMsgType.TEXT:
                                    continue  # onizleme kareleri vb. ikili mesajlar
                                try:
                                    d = json.loads(m.data)
                                except ValueError:
                                    continue
                                self.handle_message(d)
                    except Exception as e:  # noqa: BLE001 - gecici WS kopmasi: yeniden baglan
                        self.exc = repr(e)
                    finally:
                        self.active = False
                    if not self._halt:
                        await asyncio.sleep(backoff)
                        backoff = min(10.0, backoff * 2.0)

        try:
            asyncio.run(go())
        except Exception as e:  # noqa: BLE001
            self.exc = repr(e)
        finally:
            self.active = False


class Comfy:
    def __init__(self, server="127.0.0.1:8188", comfy_dir="/content/ComfyUI"):
        self.server = server
        self.comfy_dir = comfy_dir
        self.client_id = uuid.uuid4().hex
        self.listener = None

    def _req(self, path, payload=None, timeout=30):
        data = json.dumps(payload).encode() if payload is not None else None
        req = urllib.request.Request(
            "http://%s%s" % (self.server, path), data=data,
            headers={"Content-Type": "application/json"} if data is not None else {},
        )
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read().decode("utf-8", "replace")
        return json.loads(body) if body.strip() else {}

    def has_node(self, node):
        try:
            return node in self._req("/object_info/%s" % node, timeout=10)
        except Exception:  # noqa: BLE001
            return False

    def start_listener(self):
        self.listener = ProgressListener(self.server, self.client_id)
        self.listener.start()
        return self.listener

    def queue(self, graph):
        try:
            resp = self._req("/prompt", {"prompt": graph, "client_id": self.client_id}, timeout=60)
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", "replace")
            raise ComfyError("grafik reddedildi (HTTP %s): %s" % (e.code, body[:1500])) from None
        if resp.get("node_errors"):
            raise ComfyError("node_errors: %s" % json.dumps(resp["node_errors"])[:1500])
        if "prompt_id" not in resp:
            raise ComfyError("prompt_id donmedi: %s" % json.dumps(resp)[:500])
        return resp["prompt_id"]

    def interrupt(self):
        try:
            self._req("/interrupt", {}, timeout=10)
        except Exception:  # noqa: BLE001
            pass

    def free(self, unload_models=False):
        try:
            self._req("/free", {"unload_models": bool(unload_models), "free_memory": True}, timeout=30)
        except Exception:  # noqa: BLE001
            pass

    def system_stats(self):
        """ComfyUI `/system_stats` donusu (yoksa None)."""
        try:
            data = self._req("/system_stats", timeout=10)
            return data if isinstance(data, dict) and data else None
        except Exception:  # noqa: BLE001
            return None

    def vram_info(self):
        """Birincil CUDA aygitinin `(vram_free, vram_total)` bayt ciftini doner (yoksa None)."""
        stats = self.system_stats()
        if not stats:
            return None
        devices = stats.get("devices") or []
        if not devices or not isinstance(devices[0], dict):
            return None
        d0 = devices[0]
        free = d0.get("vram_free")
        total = d0.get("vram_total")
        if isinstance(free, (int, float)) and isinstance(total, (int, float)) and total > 0:
            return int(free), int(total)
        return None

    def free_and_wait(self, unload_models=True, timeout_s=15.0, poll_s=0.5, min_free_ratio=0.5):
        """Yaris durumsuz VRAM temizleme (`paintaplate/web/comfy.mjs`): `/free` atar ve VRAM bosalana kadar bekler.

        `/system_stats` desteklenmiyorsa (eski/minimal sunucu) False doner; destekleniyorsa
        `vram_free >= vram_total * min_free_ratio` olunca (en fazla `timeout_s`) True doner.
        """
        if self.vram_info() is None:
            return False
        self.free(unload_models=unload_models)
        deadline = time.time() + float(timeout_s)
        while time.time() <= deadline:
            info = self.vram_info()
            if info is not None:
                vfree, vtotal = info
                if vfree >= vtotal * float(min_free_ratio):
                    return True
            time.sleep(float(poll_s))
        return True

    def wait(self, prompt_id, on_progress=None, poll_s=3.0, timeout_s=2400, stall_s=900):
        """Is bitene kadar bekler, history kaydini dondurur. Hata/zaman asiminda ComfyError."""
        lis = self.listener
        if lis:
            lis.reset(prompt_id)
        deadline = time.time() + timeout_s
        while True:
            try:
                hist = self._req("/history/%s" % prompt_id, timeout=30)
            except Exception as e:  # noqa: BLE001 - gecici baglanti hatasi; sonraki turda tekrar
                hist = {}
                last_err = repr(e)
            else:
                last_err = None
            entry = hist.get(prompt_id)
            if entry:
                status = entry.get("status") or {}
                if status.get("status_str") == "error":
                    raise ComfyError(_error_text(status))
                if status.get("completed"):
                    return entry
                if entry.get("outputs"):
                    # execution_success sonrasi dosyanin diske tam yazilmasi icin kisa 100ms completed yoklamasi
                    for _ in range(5):
                        time.sleep(0.1)
                        try:
                            h2 = self._req("/history/%s" % prompt_id, timeout=10)
                            e2 = h2.get(prompt_id) or entry
                            if (e2.get("status") or {}).get("completed"):
                                return e2
                        except Exception:  # noqa: BLE001
                            break
                    return entry
            if lis and lis.error:
                raise ComfyError("execution_error: %s" % json.dumps(lis.error)[:1500])
            if on_progress and lis and lis.max:
                on_progress(lis.value, lis.max, lis.node)
            now = time.time()
            if lis and lis.active and now - lis.last > stall_s:
                self.interrupt()
                raise ComfyError("%d sn ilerleme yok (takildi); kesildi" % stall_s)
            if now > deadline:
                self.interrupt()
                raise ComfyError("%d sn'de bitmedi; kesildi%s" % (timeout_s, " (son hata: %s)" % last_err if last_err else ""))
            time.sleep(poll_s)

    def output_path(self, entry):
        """History kaydindaki ilk video dosyasinin diskteki yolu."""
        meta = find_output(entry)
        if meta is None:
            raise ComfyError("cikti bulunamadi: %s" % json.dumps(entry.get("outputs"))[:600])
        base = {"output": "output", "temp": "temp", "input": "input"}.get(meta.get("type", "output"), "output")
        path = os.path.join(self.comfy_dir, base, meta.get("subfolder", ""), meta["filename"])
        if not os.path.isfile(path):
            raise ComfyError("cikti dosyasi diskte yok: %s" % path)
        return path


def is_oom_error(err):
    """Hata metni CUDA/VRAM bellek dolmasi (OOM) kaynakli mi?"""
    low = str(err or "").lower()
    return any(tok in low for tok in (
        "out of memory",
        "outofmemoryerror",
        "cuda oom",
        "oom:",
        "cudnn_status_alloc_failed",
        "cublas_status_alloc_failed",
        "allocation on device",
    ))


def is_sage_crash_error(err, comfy_log_path=None):
    """SageAttention / Triton CUDA illegal memory access veya zehirlenmis CUDA/aimdo cokmesi mi?"""
    chunks = [str(err or "")]
    if comfy_log_path and os.path.isfile(comfy_log_path):
        try:
            with open(comfy_log_path, encoding="utf-8", errors="replace") as fh:
                chunks.append("".join(fh.readlines()[-160:]))
        except OSError:
            pass
    low = "\n".join(chunks).lower()
    return any(tok in low for tok in (
        "error running sage attention",
        "illegal memory access",
        "cudaerrorillegaladdress",
        "cuda_error_illegal_address",
        "aimdo memory compile error",
        "triton error [cuda]",
    ))


def _error_text(status):
    for item in status.get("messages") or []:
        if isinstance(item, (list, tuple)) and len(item) == 2 and item[0] == "execution_error":
            d = item[1] or {}
            return "%s: %s (node %s %s)" % (
                d.get("exception_type", "hata"), str(d.get("exception_message", "")).strip()[:1200],
                d.get("node_id"), d.get("node_type"),
            )
    return "ComfyUI hata: %s" % json.dumps(status)[:1200]


def find_output(entry):
    """Is gecmisinden uretilen dosyayi secer.

    LoadVideo / LoadImage gibi dugumler de onizleme icin 'cikti' bildirir (type=input); 2026-11-17'de H3
    kontrol modunda bu yuzden uretilen klip yerine girdi olan derinlik videosu indirildi. Oncelik:
    output klasorundeki video > output klasorundeki herhangi bir dosya > girdi olmayan video > ilk dosya.
    """
    outs = entry.get("outputs") or {}
    items = [item for node_out in outs.values() for key in ("videos", "gifs", "images")
             for item in node_out.get(key) or []]

    def is_video(item):
        return str(item.get("filename", "")).lower().endswith(VIDEO_EXT)

    def kind(item):
        return item.get("type", "output")

    for pick in (lambda i: kind(i) == "output" and is_video(i),
                 lambda i: kind(i) == "output",
                 lambda i: kind(i) != "input" and is_video(i),
                 lambda i: True):
        for item in items:
            if pick(item):
                return item
    return None
