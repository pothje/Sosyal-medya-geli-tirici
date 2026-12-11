"""Uctan uca calistirma: plan -> oturum -> paket -> VM isi -> ciktilari indir -> oturumu kapat.

Bir ya da birden fazla proje calistirilabilir. Ayni modeli (ve agirlik profilini) kullanan projeler
TEK oturumda sirayla islenir: agirliklar bir kez iner, model bellekte kalir. Farkli modeller ayri
oturum gruplari olarak pes pese calisir.

Yeniden calistirma guvenlidir: ozeti (digest) degismemis ve ciktisi duran shot'lar atlanir.
Her cikis yolunda oturum kapatilir (kredi korumasi). Tek istisna: is HATASIZ bittiyse ve keep_session_s > 0 ise
oturum o kadar sure acik bekletilir (SessionKeeper); siradaki ayni kart + model + profilli is ayni makinede,
yeniden kurulum ve agirlik indirmesi olmadan baslar. Sure dolunca, baska bir oturum gerekince ya da program
kapaninca bekleyen oturum kapatilir; VM tarafinda ayrica kisa bir olu-adam zamanlayicisi vardir.
"""
from __future__ import annotations

import atexit
import json
import re
import shutil
import tempfile
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional

from . import estimate as estimate_mod
from . import settings as settings_mod
from . import spec_store
from .bundle import (Plan, PlannedJob, draft_project, file_sha256, make_plan, merge_configs, plan_files,
                     write_bundle_cfg)
from .colab import CliDriver, ColabError
from . import photo as photo_mod
from .project import DRAFT_DIR, LOG_DIR, RENDER_DIR, Project, ensure_layout, load_project

REMOTE_ROOT = "content/studio"          # CLI yollari '/' kokune gore
REMOTE_BUNDLE = "content/studio_bundle.tgz"
# Colab'in /api/contents proxy'si base64 JSON PUT govdesini ~100 MB uzerinde TLS EOF ile keser.
# 18 MiB parca (~24 MB base64 JSON) hem hizli hem de her boyuttaki projede guvenlidir.
BUNDLE_CHUNK_BYTES = 18 * 1024 * 1024
INDEX_FILE = "index.json"
ACTIVE_SESSION_FILE = "active_session.json"        # geriye donuk okuma uyumu (eski tekil dosya)
ACTIVE_SESSIONS_FILE = "active_sessions.json"      # Faz 2: dict[session_name, record]
NO_CAPACITY = "musait degil"            # CliDriver.new'in "bos kart yok" iletisindeki ayirt edici ifade
GPU_REJECTED = "yetkili degil veya kabul edilmedi"
_FALLBACK_TRIGGERS = (NO_CAPACITY, GPU_REJECTED, "Backend rejected accelerator", "Allocation refused")

_ACTIVE_SESSIONS_LOCK = threading.Lock()
_OPEN_SESSIONS: set[str] = set()
_SESSION_CONCURRENT_PEAK: dict[str, int] = {}


def register_open_session(name: str) -> int:
    """Acik bir Colab oturumunu paralel sayaca kaydeder ve o anki es zamanli oturum sayisini doner."""
    with _ACTIVE_SESSIONS_LOCK:
        _OPEN_SESSIONS.add(name)
        count = len(_OPEN_SESSIONS)
        for s in _OPEN_SESSIONS:
            _SESSION_CONCURRENT_PEAK[s] = max(_SESSION_CONCURRENT_PEAK.get(s, 1), count)
        return count


def is_session_concurrent(name: str) -> bool:
    """Bu oturum yasam suresi boyunca baska bir yerel oturumla es zamanli calisti mi?"""
    with _ACTIVE_SESSIONS_LOCK:
        return _SESSION_CONCURRENT_PEAK.get(name, 1) > 1 or len(_OPEN_SESSIONS) > 1


def unregister_open_session(name: str) -> int:
    """Kapanan oturumu sayactan cikarir ve yasam boyu gordugu azami es zamanlilik sayisini doner."""
    with _ACTIVE_SESSIONS_LOCK:
        _OPEN_SESSIONS.discard(name)
        return _SESSION_CONCURRENT_PEAK.pop(name, 1)


def active_open_session_count() -> int:
    with _ACTIVE_SESSIONS_LOCK:
        return len(_OPEN_SESSIONS)


def compute_session_cu(
    elapsed_s: float,
    gpu: str,
    before,
    after,
    *,
    peak_concurrent: int = 1,
    reused: bool = False,
    handed: bool = False,
) -> tuple[float, float, bool]:
    """Oturum kredi harcamasini hesaplar: (used_cu, budget_delta, isolated).

    Tek oturum calisiyorsa Colab bakiye farki (>=0.01 CU) esas alinir; 2+ oturum es zamanli
    aciksa ortak bakiye farki cift yazilmasin diye her oturumun kendi `acik_sure x GPU_hizi`
    (A100/G4: 9.0, L4: 3.0, T4: 1.2 CU/sa) hesabi izole dondurulur.
    """
    other_before = bool(before is not None and getattr(before, "active", 0) >= (2 if reused else 1))
    other_after = bool(after is not None and getattr(after, "active", 0) > (1 if handed else 0))
    isolated = (peak_concurrent > 1) or other_before or other_after
    if isolated:
        raw = estimate_mod.spent(elapsed_s, gpu, 0.0) if elapsed_s > 0 else 0.0
        return round(raw, 2), raw, True
    live_rate = float(getattr(after, "rate_per_hour", 0.0) or 0.0) if after is not None else 0.0
    raw_est = estimate_mod.spent(elapsed_s, gpu, live_rate) if elapsed_s > 0 else 0.0
    est = round(raw_est, 2)
    balance_drop = (
        max(0.0, float(before.balance) - float(after.balance))
        if (before is not None and after is not None)
        else 0.0
    )
    used = round(balance_drop, 2) if balance_drop >= 0.01 else est
    return used, max(balance_drop, raw_est), False


def _active_session_path() -> Path:
    return settings_mod.config_dir() / ACTIVE_SESSION_FILE


def _active_sessions_path() -> Path:
    return settings_mod.config_dir() / ACTIVE_SESSIONS_FILE


def _read_active_sessions_unlocked() -> dict[str, dict]:
    out: dict[str, dict] = {}
    p_multi = _active_sessions_path()
    if p_multi.is_file():
        try:
            raw = json.loads(p_multi.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                for k, v in raw.items():
                    if isinstance(v, dict) and v.get("session"):
                        out[str(v["session"])] = v
                    elif isinstance(v, dict) and k:
                        out[str(k)] = {**v, "session": str(k)}
        except (OSError, ValueError):
            pass
    # Eski tekil dosya varsa ve henuz coklu kayitta yoksa ekle
    p_legacy = _active_session_path()
    if p_legacy.is_file():
        try:
            leg = json.loads(p_legacy.read_text(encoding="utf-8"))
            if isinstance(leg, dict) and leg.get("session") and str(leg["session"]) not in out:
                out[str(leg["session"])] = leg
        except (OSError, ValueError):
            pass
    return out


def _write_active_sessions_unlocked(data: dict[str, dict]) -> None:
    p = _active_sessions_path()
    if not data:
        p.unlink(missing_ok=True)
        return
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(p)


def _save_active_session(record: dict) -> None:
    sname = str((record or {}).get("session") or "").strip()
    if not sname:
        return
    with _ACTIVE_SESSIONS_LOCK:
        try:
            cur = _read_active_sessions_unlocked()
            cur[sname] = dict(record)
            _write_active_sessions_unlocked(cur)
        except OSError:
            pass


def _clear_active_session(name: Optional[str] = None) -> None:
    with _ACTIVE_SESSIONS_LOCK:
        try:
            p_legacy = _active_session_path()
            if name is None:
                _active_sessions_path().unlink(missing_ok=True)
                p_legacy.unlink(missing_ok=True)
                return
            cur = _read_active_sessions_unlocked()
            cur.pop(str(name), None)
            _write_active_sessions_unlocked(cur)
            if p_legacy.is_file():
                try:
                    leg = json.loads(p_legacy.read_text(encoding="utf-8"))
                    if not isinstance(leg, dict) or not leg.get("session") or leg.get("session") == name:
                        p_legacy.unlink(missing_ok=True)
                except (OSError, ValueError):
                    p_legacy.unlink(missing_ok=True)
        except (OSError, ValueError):
            pass


def get_active_sessions() -> list[dict]:
    """Yarida kalmis olabilecek tum acik Colab oturum kayitlarini (en yeni ilk) doner."""
    with _ACTIVE_SESSIONS_LOCK:
        cur = _read_active_sessions_unlocked()
    rows = list(cur.values())
    rows.sort(key=lambda r: float(r.get("started_at") or 0), reverse=True)
    return rows


def get_active_session(name: Optional[str] = None) -> Optional[dict]:
    """Yarida kalmis olabilecek acik Colab oturum kaydini okur; name verilirse o oturumu doner."""
    rows = get_active_sessions()
    if not rows:
        return None
    if name:
        return next((r for r in rows if r.get("session") == name), None)
    return rows[0]

LAUNCHER = '''\
import glob, os, shutil, subprocess, sys, tarfile
root = "/content/studio"
os.makedirs(root, exist_ok=True)
lock = os.path.join(root, "run.lock")
if os.path.exists(os.path.join(root, "kept.json")):
    # Acik tutulan oturum: onceki is bitti ve cikti. Eski durum dosyalarini temizle, yeni is ayni makinede baslar.
    for f in ("run.lock", "status.json", "events.jsonl", "main.log", "stop_now", "keep_now", "run.json", "kept.json"):
        try:
            os.remove(os.path.join(root, f))
        except OSError:
            pass
    for d in ("out", "inputs"):
        shutil.rmtree(os.path.join(root, d), ignore_errors=True)
if os.path.exists(lock):
    print("STUDIO_ALREADY_RUNNING", flush=True)
else:
    with open(lock, "w") as f:
        f.write(str(os.getpid()))
    parts = sorted(glob.glob("/content/studio_bundle.tgz.part*"))
    if parts:
        with open("/content/studio_bundle.tgz", "wb") as dst:
            for pf in parts:
                with open(pf, "rb") as src:
                    shutil.copyfileobj(src, dst)
                os.remove(pf)
    with tarfile.open("/content/studio_bundle.tgz") as t:
        t.extractall(root, filter="data")
    p = subprocess.Popen([sys.executable, "-u", root + "/remote/main.py", root],
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    for line in p.stdout:
        print(line, end="", flush=True)
    print("STUDIO_EXIT", p.wait(), flush=True)
'''


@dataclass
class Kept:
    driver: object
    name: str
    key: tuple
    info: object
    expires: float


class SessionKeeper:
    """Isi biten ama acik bekletilen Colab oturumlari havuzu (dict[session_name, Kept]).

    Paralel modda farkli model/GPU ciftlerine ait birden fazla sicak oturumu ayni anda tutabilir;
    her oturumun kendi zamanlayicisi vardir ve sure dolunca kendiliginden kapanir.
    """

    MAX_KEPT = 3

    def __init__(self):
        self._lock = threading.Lock()
        self._kept: dict[str, Kept] = {}
        self._timers: dict[str, threading.Timer] = {}

    def _cancel_timer_unlocked(self, name: str) -> None:
        t = self._timers.pop(name, None)
        if t is not None:
            t.cancel()

    def _pop_one(self, key=None, name=None) -> Optional[Kept]:
        with self._lock:
            target: Optional[str] = None
            if name is not None:
                if name in self._kept:
                    target = name
            elif key is not None:
                for sname, k in self._kept.items():
                    if k.key == key:
                        target = sname
                        break
            elif self._kept:
                target = min(self._kept.keys(), key=lambda s: self._kept[s].expires)
            if target is None:
                return None
            self._cancel_timer_unlocked(target)
            return self._kept.pop(target, None)

    def _stop_kept(self, k: Kept, say: Optional[Callable[[str], None]] = None) -> None:
        try:
            ok = k.driver.stop(k.name)
        except Exception:  # noqa: BLE001 - kapatma hatasi cagirani dusurmez; VM'deki olu-adam devrede
            ok = False
        if say:
            say(f"bekleyen oturum kapatildi ({k.name})." if ok else f"UYARI: bekleyen oturum kapatilamadi ({k.name})! `colab sessions` ile kontrol et.")

    def put(self, driver, name: str, key: tuple, info, idle_s: float) -> None:
        evicted: list[Kept] = []
        with self._lock:
            # Ayni ad veya ayni (gpu, model, profil) anahtarinda eski bekleyen varsa degistir
            dup_names = [s for s, k in self._kept.items() if s == name or k.key == key]
            for s in dup_names:
                self._cancel_timer_unlocked(s)
                old = self._kept.pop(s, None)
                if old is not None and old.name != name:
                    evicted.append(old)
            while len(self._kept) >= self.MAX_KEPT:
                oldest = min(self._kept.keys(), key=lambda s: self._kept[s].expires)
                self._cancel_timer_unlocked(oldest)
                old = self._kept.pop(oldest, None)
                if old is not None:
                    evicted.append(old)
            self._kept[name] = Kept(driver, name, key, info, time.time() + idle_s)
            t = threading.Timer(idle_s, self._expire, args=(name,))
            t.daemon = True
            t.start()
            self._timers[name] = t
        for old in evicted:
            self._stop_kept(old)

    def take(self, key: tuple) -> Optional[Kept]:
        """Ayni kart + model + profil icin bekleyen oturumu verir (artik cagiranin sorumlulugunda)."""
        return self._pop_one(key=key)

    def count(self) -> int:
        with self._lock:
            return len(self._kept)

    def peek_all(self) -> list[dict]:
        with self._lock:
            rows = [
                {
                    "name": k.name,
                    "gpu": k.key[0],
                    "model": k.key[1],
                    "profile": k.key[2] if len(k.key) > 2 else None,
                    "expires": k.expires,
                }
                for k in self._kept.values()
            ]
        rows.sort(key=lambda r: r["expires"])
        return rows

    def peek(self) -> Optional[dict]:
        rows = self.peek_all()
        return rows[0] if rows else None

    def release(self, say: Optional[Callable[[str], None]] = None, name: Optional[str] = None) -> bool:
        """Bekleyen oturumu (name=None ise tumunu) kapatir. Hic bekleyen yoksa False."""
        if name is not None:
            k = self._pop_one(name=name)
            if k is None:
                return False
            self._stop_kept(k, say=say)
            return True
        with self._lock:
            items = list(self._kept.values())
            for s in list(self._timers.keys()):
                self._cancel_timer_unlocked(s)
            self._kept.clear()
        if not items:
            return False
        for k in items:
            self._stop_kept(k, say=say)
        return True

    def release_if_needed(self, max_concurrent: Optional[int] = None, active_open: Optional[int] = None,
                          say: Optional[Callable[[str], None]] = None) -> int:
        """Yeni bir oturum acilmadan once es zamanli oturum sinirini asmamak icin gerekiyorsa en eski bekleyeni kapatir."""
        if max_concurrent is None:
            try:
                max_concurrent = int(settings_mod.load().get("max_concurrent_sessions") or 1)
            except Exception:  # noqa: BLE001
                max_concurrent = 1
        cap = max(1, int(max_concurrent))
        open_now = active_open_session_count() if active_open is None else max(0, int(active_open))
        released = 0
        while open_now + 1 + self.count() > cap:
            k = self._pop_one()
            if k is None:
                break
            self._stop_kept(k, say=say)
            released += 1
        return released

    def _expire(self, name: str) -> None:
        self.release(name=name)


KEEPER = SessionKeeper()
atexit.register(KEEPER.release)


HANDOVER_WAIT_S = 45.0                 # VM'in "bekliyorum" onayi icin en fazla bu kadar beklenir


def _hand_over(driver, name: str, key: tuple, info, idle_s: float, say, wait_s: Optional[float] = None) -> bool:
    """Biten isin oturumunu acik bekletir. VM'deki surec 'kept.json' ile onaylamazsa False (oturum kapatilir)."""
    wait_s = HANDOVER_WAIT_S if wait_s is None else wait_s
    try:
        with tempfile.TemporaryDirectory(prefix="studio_keep_") as td:
            p = Path(td) / "keep_now"
            p.write_text(json.dumps({"idle_s": int(idle_s)}), encoding="utf-8")
            driver.upload(name, p, f"{REMOTE_ROOT}/keep_now")
        end = time.time() + wait_s
        while True:
            if driver.read_json(name, f"{REMOTE_ROOT}/kept.json"):
                break
            if time.time() >= end:
                return False
            time.sleep(min(3.0, wait_s))
    except (ColabError, OSError):
        return False
    KEEPER.put(driver, name, key, info, idle_s)
    say(f"oturum acik birakildi (en fazla {int(idle_s)} sn): siradaki ayni modelli is yeniden kurulum yapmadan baslar.")
    return True


class RunError(RuntimeError):
    pass


def load_index(project_dir: Path, out_dir: str = RENDER_DIR) -> dict:
    return spec_store.read_index(project_dir, out_dir)


def save_index(project_dir: Path, index: dict, out_dir: str = RENDER_DIR) -> None:
    root = Path(project_dir).resolve()
    p = root / out_dir / INDEX_FILE
    with spec_store.project_lock(root):
        spec_store.atomic_write_json(p, index, indent=1)


def _input_shas_match(project_dir: Path, rec: dict) -> bool:
    saved = rec.get("input_shas")
    if not isinstance(saved, dict) or not saved:
        return True
    for dep_id, sha in saved.items():
        dep_file = project_dir / photo_mod.OUT_DIR / f"{dep_id}.png"
        if not dep_file.is_file():
            return False
        if file_sha256(dep_file) != sha:
            return False
    return True


def pending_jobs(project_dir: Path, plan: Plan, force: bool = False, out_dir: str = RENDER_DIR) -> list:
    """Ciktisi olmayan ya da ozeti degismis shot'lar (guncel BYOK Bulut API ciktilari korunur)."""
    if force:
        return list(plan.jobs)
    index = load_index(project_dir, out_dir)
    out = []
    for j in plan.jobs:
        rec = index.get(j.id)
        file_ok = bool(rec and rec.get("file") and (project_dir / out_dir / rec["file"]).is_file())
        shas_ok = _input_shas_match(project_dir, rec) if (file_ok and out_dir == photo_mod.OUT_DIR) else True
        ok = file_ok and shas_ok and (rec.get("digest") == j.digest or bool(rec.get("byok")))
        if not ok:
            out.append(j)
    return out


def session_name(project: str) -> str:
    safe = re.sub(r"[^a-z0-9]+", "-", project.lower()).strip("-")[:24] or "run"
    return f"studio-{safe}-{int(time.time()) % 100000}"


def _fmt_jobs(st: dict) -> str:
    parts = []
    for j in st.get("jobs", []):
        if j["state"] == "running":
            parts.append(f"{j['id']} %{int(j.get('progress', 0) * 100)}")
        elif j["state"] in ("done", "error"):
            parts.append(f"{j['id']} {'ok' if j['state'] == 'done' else 'HATA'}")
    return ", ".join(parts)


def driver_error(driver) -> str:
    return (getattr(driver, "last_error", "") or "bilinmeyen hata").strip().splitlines()[-1][:300]


def _sleep_interruptible(seconds: float, should_stop: Optional[Callable[[], bool]] = None) -> None:
    """Iptal ya da kapanis istendiginde yoklama araliginin (10 sn) bitmesini beklemeden cikar."""
    if seconds <= 0:
        return
    if not should_stop:
        time.sleep(seconds)
        return
    end = time.time() + seconds
    while True:
        if should_stop():
            return
        left = end - time.time()
        if left <= 0:
            return
        time.sleep(min(0.25, left))


def _upload_bundle(driver, name: str, bundle: Path, say, emit, should_stop=None,
                   chunk_bytes: int = BUNDLE_CHUNK_BYTES) -> None:
    """Paketi VM'e yukler; BUNDLE_CHUNK_BYTES'tan buyukse Colab proxy limitine takilmamak icin parcalar."""
    size = bundle.stat().st_size
    if size <= chunk_bytes:
        driver.upload(name, bundle, REMOTE_BUNDLE)
        return
    n_parts = (size + chunk_bytes - 1) // chunk_bytes
    say(f"buyuk paket ({size / 1e6:.1f} MB) {n_parts} parca halinde gonderiliyor...")
    with open(bundle, "rb") as src:
        for i in range(n_parts):
            if should_stop and should_stop():
                raise RunError("kullanici iptal etti")
            part = bundle.with_name(f"bundle.part{i:03d}")
            remaining = chunk_bytes
            with open(part, "wb") as dst:
                while remaining > 0:
                    buf = src.read(min(1 << 20, remaining))
                    if not buf:
                        break
                    dst.write(buf)
                    remaining -= len(buf)
            emit("upload", f"Proje paketi gönderiliyor ({size / 1e6:.1f} MB — parça {i + 1}/{n_parts})")
            say(f"  parca {i + 1}/{n_parts} ({part.stat().st_size / 1e6:.1f} MB)...")
            try:
                driver.upload(name, part, f"{REMOTE_BUNDLE}.part{i:03d}")
            finally:
                part.unlink(missing_ok=True)


# Yedek GPU VRAM kova siralamasi: A100/G4/H100 (>=40 GB) birbirinin guvenli yedegidir;
# yuksek VRAM isteyen is asla daha dusuk VRAM kovasina (orn. A100 -> L4/T4) dusurulmez.
_GPU_BUCKET_RANK: dict[str, int] = {"T4": 16, "L4": 24, "A100": 40, "G4": 40, "H100": 40}


def eligible_fallback_gpus(primary: str, fallbacks: Optional[list[str]]) -> list[str]:
    """Birincil GPU icin VRAM acisindan guvenli ve tekil yedek kart listesini dondurur."""
    p = (primary or "").strip().upper()
    p_rank = _GPU_BUCKET_RANK.get(p, 0)
    out: list[str] = []
    for raw in fallbacks or []:
        cand = (raw or "").strip().upper()
        if not cand or cand == p or cand in out:
            continue
        if _GPU_BUCKET_RANK.get(cand, 0) < p_rank:
            continue
        out.append(cand)
    return out


def open_session(driver, name: str, gpu: str, high_mem: bool, say, emit, should_stop=None,
                 wait_capacity_s: float = 0, retry_every_s: float = 120,
                 fallback_gpus: Optional[list[str]] = None):
    """Oturumu acar; bos kart yoksa once uygun yedek kartlari dener, sonra wait_capacity_s boyunca bekler."""
    candidates = [gpu, *eligible_fallback_gpus(gpu, fallback_gpus)]
    start = time.time()
    attempt = 0
    while True:
        attempt += 1
        last_err: Optional[ColabError] = None
        any_transient = False
        for idx, cand in enumerate(candidates):
            if should_stop and should_stop():
                raise RunError("kullanici iptal etti") from None
            if idx == 0:
                emit("session", f"Colab oturumu açılıyor ({cand})" + (f", deneme {attempt}" if attempt > 1 else ""))
            else:
                prev = candidates[idx - 1]
                say(f"{prev} su an acilamadi; yedek kart {cand} deneniyor...")
                emit("session", f"{prev} uygun değil; yedek kart {cand} deneniyor" + (f" (deneme {attempt})" if attempt > 1 else ""))
            try:
                info = driver.new(name, gpu=cand, high_mem=high_mem)
                try:
                    setattr(info, "requested_gpu", cand)
                except (AttributeError, TypeError):
                    pass
                if idx > 0:
                    say(f"yedek kart baglandi: {cand} ({gpu} uygun degildi)")
                    emit("session", f"Yedek kart bağlandı: {cand} ({gpu} uygun değildi)")
                return info
            except ColabError as e:
                emsg = str(e)
                if not any(tok in emsg for tok in _FALLBACK_TRIGGERS):
                    raise
                if NO_CAPACITY in emsg or "Allocation refused" in emsg:
                    any_transient = True
                last_err = e
        left = wait_capacity_s - (time.time() - start)
        if not any_transient or left <= 0:
            assert last_err is not None
            raise last_err
        wait = min(retry_every_s, left)
        tried = " / ".join(candidates)
        say(f"{tried} su an bos degil; {int(wait)} sn sonra yeniden denenecek (kalan bekleme {int(left / 60)} dk)")
        emit("waiting_capacity", f"Boş {tried} bekleniyor; {int(left / 60)} dk daha denenecek")
        end = time.time() + wait
        while time.time() < end:
            if should_stop and should_stop():
                raise RunError("kullanici iptal etti") from None
            time.sleep(min(1.0, max(0.0, end - time.time())))


@dataclass
class Unit:
    """Bir projenin bu calistirmadaki payi."""
    dir: Path
    project: Project
    plan: Plan
    todo: list[PlannedJob]
    skipped: list[str]
    done: list[str] = field(default_factory=list)
    failed: list[dict] = field(default_factory=list)
    out_dir: str = RENDER_DIR                 # taslak uretiminde DRAFT_DIR

    @property
    def name(self) -> str:
        return self.project.project


def run_projects(
    project_dirs: list[str | Path],
    driver: Optional[CliDriver] = None,
    only: Optional[dict[str, list[str]]] = None,
    force: bool = False,
    gpu: str = "A100",
    limits: Optional[dict] = None,
    poll_s: float = 10.0,
    deliver_grace_s: float = 600.0,
    say: Callable[[str], None] = print,
    on_status: Optional[Callable[[dict], None]] = None,
    should_stop: Optional[Callable[[], bool]] = None,
    secrets: Optional[dict[str, str]] = None,
    on_delivered: Optional[Callable[[Path, Path], None]] = None,
    wait_capacity_s: float = 0,
    max_cu: float = 0,
    budget_every_s: float = 120.0,
    draft: bool = False,
    seeds: Optional[list[int]] = None,
    keep_session_s: float = 0,
    kind: str = "video",
    fallback_gpus: Optional[list[str]] = None,
) -> dict:
    """Projeleri calistirir. only: {proje_adi: [shot kimlikleri]}. secrets: uzak kernel ortam degiskenleri.

    kind="photo": shot'lar yerine projenin `photos` listesi uretilir (fotograf modeli); kareler 04_assets/keyframes/
    altina iner. only o zaman fotograf kimlikleridir.

    draft=True: shot'lar modelin taslak kalitesinde uretilir ve 05_outputs/drafts/ altina '<shot>__s<seed>.mp4'
    olarak iner; tam klipler ve proje dosyasi degismez. seeds: her shot bu seed'lerle ayri ayri uretilir.

    max_cu > 0 ise is basina kredi siniridir: harcama (oturum suresi x hiz, ya da bakiye farki; buyuk olan)
    sinira ulasinca oturum kapatilir. O ana kadar inen klipler projede kalir.
    """
    dirs = [Path(d).resolve() for d in project_dirs]
    multi = len(dirs) > 1
    units: list[Unit] = []
    for d in dirs:
        project = load_project(d)
        ensure_layout(d)
        # Not: agirlik profili su an her iki VRAM kovasi icin ayni. Kovaya gore farkli profil gelince
        # plan, oturum acilip VRAM olculdukten SONRA yapilmali.
        wanted = (only or {}).get(project.project)
        out_dir = RENDER_DIR
        if kind == "photo":
            if draft:
                project = photo_mod.draft_photos(project, wanted, seeds)
                wanted, out_dir = None, DRAFT_DIR
            elif seeds:
                raise RunError("seed taramasi yalniz taslak uretiminde yapilir")
            else:
                out_dir = photo_mod.OUT_DIR
            photo_bucket = photo_mod.bucket_for_gpu(gpu)
            ad = photo_mod.photo_adapter(project)
            run_prof = ad.profile_for(photo_bucket, None)
            if not draft and not force:
                idx_now = load_index(d, out_dir)
                req_ids = [p.id for p in project.photos]
                if wanted is not None:
                    unknown = sorted(set(wanted) - set(req_ids))
                    if unknown:
                        raise RunError(f"bilinmeyen fotograf: {', '.join(unknown)}")
                    req_ids = [pid for pid in req_ids if pid in wanted]
                fresh_map = photo_mod.photo_freshness(d, project, idx_now, default_gpu=gpu)
                pending_ids = [pid for pid in req_ids if not fresh_map.get(pid, {}).get("fresh")]
                if not pending_ids:
                    plan = Plan(project=project, adapter_name=ad.NAME, profile=run_prof, jobs=[],
                                run_id=time.strftime("%Y%m%d-%H%M%S-000000"))
                    todo = []
                    skipped = list(req_ids)
                else:
                    emitted_set = {p.id for p in photo_mod._ordered(project, pending_ids, d)}
                    def _run_resolve(ph, _ad=ad, _run_prof=run_prof, _em=emitted_set, _fm=fresh_map):
                        if ph.id in _em:
                            return _ad, _run_prof
                        rec_p = (_fm.get(ph.id) or {}).get("profile")
                        return _ad, (rec_p if rec_p in _ad.MANIFEST["profiles"] else _run_prof)
                    plan = photo_mod.make_plan(
                        d, project, bucket=photo_bucket, only=pending_ids,
                        prefix=f"{project.project}__" if multi else "",
                        resolve=_run_resolve, write_cache=True,
                    )
                    todo = list(plan.jobs)
                    skipped = [pid for pid in req_ids if pid not in {j.id for j in todo}]
            else:
                plan = photo_mod.make_plan(d, project, bucket=photo_bucket, only=wanted,
                                           prefix=f"{project.project}__" if multi else "")
                todo = pending_jobs(d, plan, force, out_dir)
                skipped = [j.id for j in plan.jobs if j not in todo]
        elif draft:
            project = draft_project(project, wanted, seeds)
            wanted, out_dir = None, DRAFT_DIR
        elif seeds:
            raise RunError("seed taramasi yalniz taslak uretiminde yapilir")
        if kind != "photo":
            plan = make_plan(d, project, only=wanted, prefix=f"{project.project}__" if multi else "")
            todo = pending_jobs(d, plan, force, out_dir)
            skipped = [j.id for j in plan.jobs if j not in todo]
        if skipped:
            say(f"atlandi (ciktisi guncel): {', '.join((project.project + '/' if multi else '') + s for s in skipped)}")
        units.append(Unit(d, project, plan, todo, skipped, out_dir=out_dir))
    if len({u.name for u in units}) != len(units):
        raise RunError("ayni adli iki proje ayni calistirmada olamaz")

    run_id = units[0].plan.run_id
    result: dict = {"run_id": run_id, "done": [], "failed": [], "skipped": [], "sessions": []}
    active = [u for u in units if u.todo]
    if not active:
        say("yapilacak is yok.")
    else:
        groups: dict[tuple[str, str], list[Unit]] = {}
        for u in active:
            groups.setdefault((u.plan.adapter_name, u.plan.profile), []).append(u)
        driver = driver or CliDriver()
        budget = {"used": 0.0}
        for n, group in enumerate(groups.values(), 1):
            if len(groups) > 1:
                say(f"oturum {n}/{len(groups)}: {group[0].plan.adapter_name} ({', '.join(u.name for u in group)})")
            last = n == len(groups)                  # yalniz son grubun oturumu bekletilir (sonraki grup baska model)
            _run_group(group, driver, run_id, gpu, limits, poll_s, deliver_grace_s, say, on_status, should_stop,
                       secrets, on_delivered, wait_capacity_s, result, multi, max_cu, budget_every_s,
                       keep_session_s if last else 0, budget=budget, fallback_gpus=fallback_gpus)

    def label(u: Unit, sid: str) -> str:
        return f"{u.name}/{sid}" if multi else sid

    for u in units:
        result["done"] += [label(u, s) for s in u.done]
        result["skipped"] += [label(u, s) for s in u.skipped]
        result["failed"] += [{**f, "id": label(u, f["id"])} for f in u.failed]
    if multi:
        result["projects"] = {u.name: {"done": u.done, "failed": u.failed, "skipped": u.skipped} for u in units}
    for u in active:
        log_dir = u.dir / LOG_DIR / run_id
        log_dir.mkdir(parents=True, exist_ok=True)
        (log_dir / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    return result


def _run_group(group: list[Unit], driver, run_id: str, gpu: str, limits, poll_s, deliver_grace_s, say, on_status,
               should_stop, secrets, on_delivered, wait_capacity_s, result: dict, multi: bool,
               max_cu: float = 0, budget_every_s: float = 120.0, keep_session_s: float = 0,
               budget: Optional[dict[str, float]] = None,
               fallback_gpus: Optional[list[str]] = None) -> None:
    budget = budget if budget is not None else {"used": float(result.get("cu_spent", 0))}
    if max_cu and budget["used"] >= max_cu:
        raise RunError(f"butce asildi: bu is icin sinir {max_cu:g} CU, onceki oturum harcamasi ~{budget['used']:.1f} CU. "
                       "Siradaki oturum acilmadi.")
    for u in group:
        u.plan.jobs = u.todo
    cfg = merge_configs([u.plan.run_config(limits) for u in group])
    cfg["run_id"] = run_id
    files: dict[str, Path] = {}
    for u in group:
        files.update(plan_files(u.plan))
    by_vm: dict[str, tuple[Unit, PlannedJob]] = {j.vm_id: (u, j) for u in group for j in u.todo}

    first = group[0]
    log_dir = first.dir / LOG_DIR / run_id
    log_dir.mkdir(parents=True, exist_ok=True)
    exec_log = open(log_dir / "exec.log", "a", encoding="utf-8")
    key = (gpu, first.plan.adapter_name, first.plan.profile)
    kept = KEEPER.take(key)
    if kept is None:
        KEEPER.release_if_needed(say=say)            # siniri asacaksa en eski bekleyen oturumu kapatir
    else:
        try:
            alive = driver.status(kept.name) is not None
        except ColabError:
            alive = False
        if not alive:
            say("bekleyen oturum kapanmis; yenisi acilacak.")
            try:
                driver.stop(kept.name)
            except ColabError:
                pass
            kept = None
    name = kept.name if kept else session_name(first.name if len(group) == 1 else "batch")
    result.setdefault("session", name)
    result["sessions"].append(name)
    t_start = time.time()
    deadline = t_start + cfg["limits"]["max_session_s"] + 300 + wait_capacity_s

    def emit(phase: str, message: str) -> None:
        if on_status:
            on_status({"phase": phase, "message": message, "local": True})

    opening = "acik oturum yeniden kullaniliyor" if kept else "oturum aciliyor"
    try:
        before = driver.usage()
        say(f"bakiye {before.balance:.2f} CU; {opening} ({gpu}, yuksek RAM)...")
    except ColabError:
        before = None
        say(f"{opening} ({gpu}, yuksek RAM)...")

    st: Optional[dict] = None
    session_open = session_tried = False
    reused_kept = kept is not None
    t_open: Optional[float] = None
    keep = False
    info = kept.info if kept else None
    actual_gpu = gpu
    try:
        session_tried = True
        if kept:
            emit("session", f"Açık oturum yeniden kullanılıyor ({gpu})")
        else:
            info = open_session(driver, name, gpu, True, say, emit, should_stop, wait_capacity_s, fallback_gpus=fallback_gpus)
            actual_gpu = getattr(info, "requested_gpu", None) or gpu
            key = (actual_gpu, first.plan.adapter_name, first.plan.profile)
        session_open = True
        register_open_session(name)
        t_open = time.time()
        gpu_rate = estimate_mod.rate_for(actual_gpu)
        if on_status:
            on_status({
                "phase": "session",
                "message": f"Oturum hazır ({actual_gpu})",
                "session_name": name,
                "session_started_at": t_open,
                "gpu_rate": gpu_rate,
                "cu_live": 0.0,
            })
        _save_active_session({
            "session": name,
            "run_id": run_id,
            "gpu": actual_gpu,
            "model": first.plan.adapter_name,
            "profile": first.plan.profile,
            "projects": [u.name for u in group],
            "started_at": t_open,
            "vm_map": {
                j.vm_id: {
                    "project_dir": str(u.dir),
                    "project_name": u.name,
                    "id": j.id,
                    "out_dir": u.out_dir,
                    "digest": j.digest,
                    "profile": u.plan.profile,
                    "model": u.plan.adapter_name,
                }
                for u in group for j in u.todo
            },
        })
        # Onceki oturumlarin harcamasi (bakiye gecikmeli guncellense bile sure alt siniriyla) dusulur.
        budget_left = max(0.0, max_cu - max(budget["used"], result.get("cu_spent", 0))) if max_cu else 0
        next_budget = t_open + budget_every_s
        say(f"oturum hazir: {info.hardware} / {info.shape}"
            + (f" (kredi siniri {budget_left:.1f} CU)" if max_cu else ""))

        with tempfile.TemporaryDirectory(prefix="studio_") as td:
            bundle = write_bundle_cfg(cfg, files, Path(td) / "bundle.tgz")
            total = len(by_vm)
            emit("upload", f"Proje paketi gönderiliyor ({bundle.stat().st_size / 1e6:.1f} MB)")
            say(f"paket gonderiliyor ({bundle.stat().st_size / 1e6:.1f} MB, {total} shot"
                + (f", {len(group)} proje" if len(group) > 1 else "") + ")...")
            _upload_bundle(driver, name, bundle, say, emit, should_stop=should_stop)
            launcher = Path(td) / "launcher.py"
            launcher.write_text(LAUNCHER, encoding="utf-8")

            def on_line(line: str) -> None:
                exec_log.write(line + "\n")
                exec_log.flush()

            def start_exec():
                # secrets yalniz verildiyse gecirilir (sahte/eski suruculerle uyum).
                return driver.exec_file(name, launcher, on_line, env=secrets) if secrets else driver.exec_file(name, launcher, on_line)

            emit("starting", "Sanal makinede kurulum başlatılıyor")
            handle = start_exec()
            exec_started = time.time()
            start_timeout = cfg["limits"].get("start_timeout_s", 150)
            starts = 1
            delivered: set[str] = set()
            attempts: dict[str, int] = {}
            finished_at: Optional[float] = None
            last_line = ""
            misses = 0
            while True:
                _sleep_interruptible(poll_s, should_stop)
                if should_stop and should_stop():
                    raise RunError("kullanici iptal etti")
                fresh = driver.read_json(name, f"{REMOTE_ROOT}/status.json")
                if fresh and (fresh.get("info") or {}).get("run_id") not in (None, run_id):
                    fresh = None                     # yeniden kullanilan oturumda onceki isin durum dosyasi
                misses = 0 if fresh else misses + 1
                st = fresh or st
                if fresh and on_status:
                    payload = dict(fresh)
                    payload["session_name"] = name
                    payload["session_started_at"] = t_open
                    payload["gpu_rate"] = gpu_rate
                    payload["cu_live"] = round(estimate_mod.spent(time.time() - t_open, actual_gpu, 0.0), 3)
                    on_status(payload)
                if should_stop and should_stop():
                    raise RunError("kullanici iptal etti")
                if max_cu and time.time() >= next_budget:
                    used = _session_spend(driver, before, time.time() - t_open, actual_gpu, isolated=is_session_concurrent(name))
                    # Sinira yaklastikca daha sik bak (2026-11-17: sabit 2 dk aralik 0,3 CU'luk siniri ~2 dk gec yakaladi).
                    to_limit_s = max(0.0, budget_left - used) / estimate_mod.rate_for(actual_gpu) * 3600
                    next_budget = time.time() + min(budget_every_s, max(min(20.0, budget_every_s), to_limit_s))
                    if used >= budget_left:
                        raise RunError(f"butce asildi: bu is icin sinir {max_cu:g} CU, harcama ~{used:.1f} CU. "
                                       "Oturum kapatiliyor; o ana kadar inen klipler projede.")
                if misses and misses % 12 == 0 and driver.status(name) is None:
                    raise RunError("oturum beklenmedik sekilde kapandi (durum okunamiyor, oturum listede yok)")
                if st is None:
                    # Is hic baslamamis olabilir. 2026-11-16: exec "Connection was lost" yazip CIKMADAN asili
                    # kaldi; yeniden baslatma yalniz "surec bitti" kosuluna bagli oldugu icin oturum 24 dk bosta
                    # acik durdu. Artik: surec bittiyse, baglantiyi kaybettiyse ya da durum dosyasi
                    # start_timeout icinde olusmadiysa exec oldurulup yeniden baslatilir (kilit cift calismayi onler).
                    waited = time.time() - exec_started
                    dead = (not handle.running and time.time() - t_start > 45) or waited > start_timeout \
                        or (getattr(handle, "lost", False) and waited > 20)
                    if dead and starts < 4:
                        say(f"VM isi baslamadi (exec: {'bitti' if not handle.running else 'yanit yok'}); yeniden deneniyor ({starts + 1})")
                        getattr(handle, "kill", lambda: None)()
                        handle = start_exec()
                        exec_started = time.time()
                        starts += 1
                    elif dead:
                        raise RunError("VM isi 4 denemede baslatilamadi:\n" + handle.text()[-800:])
                else:
                    line = f"[{st['phase']}] {st.get('message', '')}"
                    jobs_txt = _fmt_jobs(st)
                    if jobs_txt:
                        line += f" | {jobs_txt}"
                    if line != last_line:
                        say(line)
                        last_line = line
                    # Bir indirme hatasi calistirmayi DUSURMEZ: dosya VM'de durur, sonraki turda
                    # yeniden denenir. (2026-11-16: tek klibin indirilememesi 3 shot'i kaybettirdi.)
                    for j in st.get("jobs", []):
                        if j["state"] == "done" and j["id"] not in delivered and j["id"] in by_vm:
                            unit, pj = by_vm[j["id"]]
                            shown = f"{unit.name}/{pj.id}" if multi else pj.id
                            try:
                                dst = _deliver(driver, name, unit, pj, j, st, run_id, say, multi)
                            except RunError as e:
                                attempts[j["id"]] = attempts.get(j["id"], 0) + 1
                                say(f"indirme basarisiz ({shown}, deneme {attempts[j['id']]}): {e}; yeniden denenecek")
                                continue
                            delivered.add(j["id"])
                            unit.done.append(pj.id)
                            if on_delivered:
                                try:
                                    on_delivered(unit.dir, dst)
                                except Exception as e:  # noqa: BLE001 - yedekleme hatasi uretimi dusurmez
                                    say(f"yedekleme basarisiz ({dst.name}): {e}")
                    if st["phase"] in ("done", "error"):
                        finished_at = finished_at or time.time()
                        waiting = [j["id"] for j in st.get("jobs", [])
                                   if j["state"] == "done" and j["id"] not in delivered and j["id"] in by_vm]
                        gave_up = waiting and time.time() - finished_at >= deliver_grace_s and all(attempts.get(i, 0) >= 3 for i in waiting)
                        if not waiting or gave_up:
                            for j in st.get("jobs", []):
                                if j["id"] in by_vm and j["state"] != "done":
                                    unit, pj = by_vm[j["id"]]
                                    unit.failed.append({"id": pj.id, "error": j.get("error")})
                            for i in waiting:
                                unit, pj = by_vm[i]
                                unit.failed.append({"id": pj.id, "error": f"uretildi ama indirilemedi: {driver_error(driver)}"})
                            break
                if time.time() > deadline:
                    raise RunError("azami oturum suresi asildi")

            emit("closing", "Günlükler alınıyor, oturum kapatılıyor")
            for fname in ("status.json", "events.jsonl", "main.log", "comfyui.log"):
                driver.download(name, f"{REMOTE_ROOT}/{fname}", log_dir / fname, timeout=120, retries=0)
            if st["phase"] == "error":
                result["error"] = st.get("error")
                say(f"VM hatasi: {st.get('error')}")
                reported = {f["id"] for u in group for f in u.failed} | {s for u in group for s in u.done}
                for u in group:                      # kurulum asamasinda duran calistirmada hic baslamayan isler
                    u.failed += [{"id": j.id, "error": st.get("error")} for j in u.todo
                                 if j.id not in reported and not any(x["id"] == j.vm_id for x in st.get("jobs", []))]
            # Yalniz hatasiz ve iptal edilmemis is, oturumu siradaki icin acik birakabilir.
            # keep_session_s cagrilabilirse (model adi -> saniye) karar IS BITTIGI ANDA verilir: sirada ayni
            # modelle is var mi diye o an bakilir.
            if callable(keep_session_s):
                keep_session_s = float(keep_session_s(first.plan.adapter_name) or 0)
            keep = keep_session_s > 0 and st["phase"] == "done" and not (should_stop and should_stop())
    finally:
        handed = False
        if keep and session_open:
            handed = _hand_over(driver, name, key, info, keep_session_s, say)
        if "handle" in locals():
            getattr(handle, "kill", lambda: None)()          # asili kalmis exec surecini birakma
        exec_log.close()
        if session_tried and not handed:
            # Acma hata verse bile oturum olusmus olabilir: kredi korumasi icin her durumda kapatmayi dene.
            ok = driver.stop(name)
            if session_open or not ok:
                say("oturum kapatildi." if ok else "UYARI: oturum kapatilamadi! `colab sessions` ile kontrol et.")
        _clear_active_session(name)
        peak_conc = unregister_open_session(name) if session_open else 1
        result["seconds"] = result.get("seconds", 0) + round(time.time() - t_start)
        result["gpu"] = (st or {}).get("gpu") or result.get("gpu")
        elapsed_open = (time.time() - t_open) if (session_open and t_open is not None) else 0.0
        after = None
        try:
            after = driver.usage()
            result["active_assignments"] = after.active
        except ColabError:
            after = None
        used_session_cu, budget_delta, isolated = compute_session_cu(
            elapsed_open, actual_gpu, before, after,
            peak_concurrent=peak_conc, reused=reused_kept, handed=handed,
        )
        if used_session_cu > 0 or (before is not None and after is not None):
            result["cu_spent"] = round(result.get("cu_spent", 0) + used_session_cu, 2)
        if isolated:
            result["cu_isolated"] = True
        if after is not None:
            say(f"harcanan: {result.get('cu_spent', '?')} CU"
                + (" (izole)" if isolated else "")
                + f"; aktif oturum: {after.active}"
                + (" (bekletilen)" if handed else ""))
        budget["used"] += budget_delta


def _session_spend(driver, before, elapsed_s: float, gpu: str, *, isolated: bool = False) -> float:
    """Bu oturumun harcamasi: tek oturumda sure x hiz ile bakiye farkindan buyuk olani;
    paralel oturumda yalniz bu oturumun kendi `sure x GPU_hizi` (izole)."""
    if isolated:
        return estimate_mod.spent(elapsed_s, gpu, 0.0)
    live_rate = balance_drop = 0.0
    try:
        now = driver.usage()
        live_rate = now.rate_per_hour
        if before:
            balance_drop = max(0.0, before.balance - now.balance)
    except ColabError:
        pass
    return max(estimate_mod.spent(elapsed_s, gpu, live_rate), balance_drop)


def run_project(
    project_dir: str | Path,
    driver: Optional[CliDriver] = None,
    only: Optional[list[str]] = None,
    force: bool = False,
    gpu: str = "A100",
    limits: Optional[dict] = None,
    poll_s: float = 10.0,
    deliver_grace_s: float = 600.0,
    say: Callable[[str], None] = print,
    on_status: Optional[Callable[[dict], None]] = None,
    should_stop: Optional[Callable[[], bool]] = None,
    secrets: Optional[dict[str, str]] = None,
    on_delivered: Optional[Callable[[Path, Path], None]] = None,
    wait_capacity_s: float = 0,
    max_cu: float = 0,
    budget_every_s: float = 120.0,
    draft: bool = False,
    seeds: Optional[list[int]] = None,
    keep_session_s: float = 0,
    fallback_gpus: Optional[list[str]] = None,
) -> dict:
    """Tek proje (run_projects'in ince sarmalayicisi)."""
    d = Path(project_dir).resolve()
    name = load_project(d).project
    return run_projects([d], driver=driver, only={name: only} if only else None, force=force, gpu=gpu, limits=limits,
                        poll_s=poll_s, deliver_grace_s=deliver_grace_s, say=say, on_status=on_status,
                        should_stop=should_stop, secrets=secrets, on_delivered=on_delivered,
                        wait_capacity_s=wait_capacity_s, max_cu=max_cu, budget_every_s=budget_every_s,
                        draft=draft, seeds=seeds, keep_session_s=keep_session_s, fallback_gpus=fallback_gpus)


def _deliver(driver: CliDriver, name: str, unit: Unit, pj: PlannedJob, job: dict, st: dict, run_id: str, say,
             multi: bool = False) -> Path:
    out = job["output"]                              # VM'deki ad: <vm_id>.mp4
    ext = Path(out["name"]).suffix
    renders = unit.dir / unit.out_dir
    renders.mkdir(parents=True, exist_ok=True)
    dst = renders / f"{pj.id}{ext}"
    tmp = renders / (dst.name + ".incoming")
    if not driver.download(name, f"{REMOTE_ROOT}/out/{out['name']}", tmp, timeout=600, retries=0):
        raise RunError(f"cikti indirilemedi: {out['name']} ({driver_error(driver)})")
    if tmp.stat().st_size != out["bytes"] or file_sha256(tmp) != out["sha256"]:
        tmp.unlink(missing_ok=True)
        raise RunError(f"cikti bozuk indi (boyut/hash uyusmuyor): {out['name']}")
    if dst.exists():
        old = renders / "_old"
        old.mkdir(exist_ok=True)
        shutil.move(str(dst), str(old / f"{dst.stem}_{int(dst.stat().st_mtime)}{dst.suffix}"))
    tmp.replace(dst)
    rec_entry = {
        "file": dst.name, "digest": pj.digest, "sha256": out["sha256"], "bytes": out["bytes"],
        "seconds": job.get("seconds"), "run_id": run_id, "profile": unit.plan.profile,
        "gpu": (st.get("gpu") or {}).get("name"), "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    if unit.out_dir == photo_mod.OUT_DIR:
        ph_obj = next((x for x in unit.project.photos if x.id == pj.id), None)
        if ph_obj is not None:
            dep_shas = photo_mod.current_dep_shas(unit.dir, unit.project, ph_obj, load_index(unit.dir, unit.out_dir))
            if dep_shas:
                rec_entry["input_shas"] = dep_shas
    spec_store.update_index(unit.dir, unit.out_dir, {pj.id: rec_entry})
    if unit.out_dir == RENDER_DIR and ext.lower() == ".mp4":
        try:
            from .history import record_video_history
            record_video_history(
                unit.dir, unit.project, pj.id, dst,
                run_id=run_id, model=unit.plan.adapter_name, profile=unit.plan.profile,
                digest=pj.digest, sha256=out["sha256"], seconds=job.get("seconds"),
                gpu=(st.get("gpu") or {}).get("name"), graph=pj.graph, inputs=pj.inputs,
            )
        except Exception:  # noqa: BLE001 - gecmis arsivleme teslimi dusurmesin
            pass
    elif unit.out_dir == photo_mod.OUT_DIR and ext.lower() in (".png", ".jpg", ".jpeg", ".webp"):
        try:
            from .history import record_photo_history
            record_photo_history(
                unit.dir, unit.project, pj.id, dst,
                run_id=run_id, model=unit.plan.adapter_name, profile=unit.plan.profile,
                digest=pj.digest, sha256=out["sha256"], seconds=job.get("seconds"),
                gpu=(st.get("gpu") or {}).get("name"), graph=pj.graph, inputs=pj.inputs,
            )
        except Exception:  # noqa: BLE001 - gecmis arsivleme teslimi dusurmesin
            pass
    say(f"indi: {(unit.name + '/') if multi else ''}{dst.name} ({out['bytes'] / 1e6:.1f} MB, uretim {job.get('seconds')} sn)")
    return dst


def resume_active_session(
    driver: Optional[CliDriver] = None,
    *,
    session_name: Optional[str] = None,
    poll_s: float = 5.0,
    say: Callable[[str], None] = print,
    on_status: Optional[Callable[[dict], None]] = None,
    should_stop: Optional[Callable[[], bool]] = None,
    on_delivered: Optional[Callable[[Path, Path], None]] = None,
    stop_when_done: bool = True,
) -> dict:
    """Program kapanmasi/baglanti kopmasi sonrasi acik kalmis Colab oturumuna baglanir, biten ciktilari indirir ve kapatir."""
    rec = get_active_session(session_name)
    if not rec:
        raise RunError("yeniden baglanilacak yarida kalmis oturum kaydi yok")

    name = str(rec["session"])
    run_id = str(rec.get("run_id") or f"resume_{int(time.time())}")
    vm_map: dict[str, dict] = rec.get("vm_map") or {}
    driver = driver or CliDriver()

    st_info = driver.status(name)
    if st_info is None:
        _clear_active_session(name)
        raise RunError(f"oturum '{name}' Colab'da artik acik degil (kayit temizlendi)")

    say(f"acik Colab oturumuna yeniden baglanildi: {name} ({st_info.hardware} / {st_info.shape})")
    delivered: set[str] = set()
    done_ids: list[str] = []
    failed: list[dict] = []
    t_start = time.time()
    last_line = ""
    misses = 0

    try:
        while True:
            if should_stop and should_stop():
                raise RunError("kullanici iptal etti")
            st = driver.read_json(name, f"{REMOTE_ROOT}/status.json")
            if st is None:
                misses += 1
                if misses >= 6:
                    if driver.status(name) is None:
                        raise RunError("oturum beklenmedik sekilde kapandi")
                    raise RunError("oturumda durum dosyasi okunamadi (is henuz baslamamis olabilir)")
                _sleep_interruptible(poll_s, should_stop)
                continue
            misses = 0
            if on_status:
                on_status(st)
            line = f"[{st.get('phase')}] {st.get('message', '')}"
            if line != last_line:
                say(line)
                last_line = line

            for j in st.get("jobs", []):
                vid = j.get("id")
                if j.get("state") == "done" and vid not in delivered and vid in vm_map:
                    info_m = vm_map[vid]
                    pdir = Path(info_m["project_dir"])
                    out = j.get("output") or {}
                    ext = Path(out.get("name", ".mp4")).suffix or ".mp4"
                    out_dir = info_m.get("out_dir") or RENDER_DIR
                    renders = pdir / out_dir
                    renders.mkdir(parents=True, exist_ok=True)
                    dst = renders / f"{info_m['id']}{ext}"
                    tmp = renders / (dst.name + ".incoming")
                    if driver.download(name, f"{REMOTE_ROOT}/out/{out['name']}", tmp, timeout=600, retries=1):
                        if tmp.stat().st_size == out.get("bytes") and file_sha256(tmp) == out.get("sha256"):
                            tmp.replace(dst)
                            spec_store.update_index(pdir, out_dir, {
                                info_m["id"]: {
                                    "file": dst.name,
                                    "digest": info_m.get("digest", ""),
                                    "sha256": out["sha256"],
                                    "bytes": out["bytes"],
                                    "seconds": j.get("seconds"),
                                    "run_id": run_id,
                                    "profile": info_m.get("profile"),
                                    "gpu": (st.get("gpu") or {}).get("name"),
                                    "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                                }
                            })
                            delivered.add(vid)
                            done_ids.append(f"{info_m['project_name']}:{info_m['id']}")
                            say(f"kurtarildi: {info_m['project_name']}/{dst.name}")
                            if on_delivered:
                                try:
                                    on_delivered(pdir, dst)
                                except Exception:  # noqa: BLE001
                                    pass
                        else:
                            tmp.unlink(missing_ok=True)
            if st.get("phase") in ("done", "error"):
                for j in st.get("jobs", []):
                    if j.get("id") in vm_map and j.get("state") != "done":
                        failed.append({"id": vm_map[j["id"]]["id"], "error": j.get("error")})
                break
            _sleep_interruptible(poll_s, should_stop)
    finally:
        if stop_when_done:
            ok = driver.stop(name)
            say("kurtarilan oturum kapatildi." if ok else "UYARI: oturum kapatilamadi!")
            _clear_active_session(name)

    return {
        "session": name,
        "run_id": run_id,
        "done": done_ids,
        "failed": failed,
        "seconds": round(time.time() - t_start),
    }
