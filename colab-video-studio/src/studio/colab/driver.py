"""Colab kontrol kanali: resmi `google-colab-cli` uzerinden surucu.

Phase 0 olcumlerine gore (docs/phase0-kontrol-kanali.md):
- her cagriya zaman asimi + yeniden deneme (CLI ara sira takiliyor / "Connection was lost"),
- uzak yollar '/' kokune gore -> hep 'content/...' kullan,
- kernel tek is yurutur; durum ikinci bir exec ile degil dosya indirerek okunur.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

Runner = Callable[..., subprocess.CompletedProcess]


class ColabError(RuntimeError):
    pass


@dataclass
class SessionStatus:
    name: str
    endpoint: str
    hardware: str
    shape: str
    busy: bool
    raw: str
    requested_gpu: Optional[str] = None


@dataclass
class Usage:
    balance: float
    rate_per_hour: float
    active: int


def find_colab_exe() -> str:
    env = os.environ.get("STUDIO_COLAB_EXE")
    if env:
        return env
    # Programla birlikte kurulan kopya (ayri kurulum adimi gerekmesin)
    here = Path(sys.executable).parent
    for name in ("colab.exe", "colab"):
        if (here / name).is_file():
            return str(here / name)
    found = shutil.which("colab")
    if found:
        return found
    home = Path.home() / ".local" / "bin"
    for name in ("colab.exe", "colab"):
        if (home / name).is_file():
            return str(home / name)
    raise ColabError(
        "Colab CLI bulunamadi. Kurulum: uv tool install google-colab-cli "
        "(Windows'ta once UV_TOOL_DIR=%USERPROFILE%\\.local\\share\\uv\\tools ayarla)."
    )


_STATUS_RE = re.compile(
    r"\[(?P<name>[^\]]+)\]\s+(?P<endpoint>\S+)\s+\|\s+Hardware:\s*(?P<hw>[^|]+?)\s+\|\s+"
    r"Shape:\s*(?P<shape>[^|]+?)\s+\|\s+Variant:\s*(?P<variant>[^|]+?)(?:\s+\|\s+Status:\s*(?P<status>.+))?$",
    re.MULTILINE,
)


def parse_status(text: str) -> list[SessionStatus]:
    out = []
    for m in _STATUS_RE.finditer(text):
        status = (m.group("status") or "").strip()
        out.append(SessionStatus(
            name=m.group("name"), endpoint=m.group("endpoint"), hardware=m.group("hw").strip(),
            shape=m.group("shape").strip(), busy=status.upper().startswith("BUSY"), raw=m.group(0),
        ))
    return out


def parse_usage(text: str) -> Usage:
    def num(pattern: str) -> float:
        m = re.search(pattern, text)
        if not m:
            raise ColabError(f"usage ciktisi cozulemedi: {text.strip()[:200]}")
        return float(m.group(1))

    return Usage(
        balance=num(r"Current balance:\s*([\d.]+)"),
        rate_per_hour=num(r"Usage rate:\s*([\d.]+)"),
        active=int(num(r"Active assignments:\s*(\d+)")),
    )


def kill_tree(proc: subprocess.Popen) -> None:
    """Sureci alt surecleriyle birlikte sonlandirir.

    `colab.exe` bir baslaticidir (baslatici -> python -> python); yalniz ustteki oldurulurse asil
    surec yasamaya ve borulari acik tutmaya devam eder.
    """
    if proc.poll() is not None:
        return
    try:
        if sys.platform == "win32":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True, timeout=30)
        else:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    except (OSError, subprocess.SubprocessError):
        try:
            proc.kill()
        except OSError:
            pass


def run_bounded(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=None, env=None,
                stdin=subprocess.DEVNULL) -> subprocess.CompletedProcess:
    """subprocess.run gibi, ama zaman asiminda surec agacini oldurur ve borularin kapanmasini sinirli bekler.

    subprocess.run zaman asiminda yalniz ust sureci oldurup cikti borusunun kapanmasini SINIRSIZ bekler;
    torun surec boruyu tuttugu surece cagri hic donmez.
    """
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=stdin, text=text,
                            encoding=encoding, errors=errors, env=env, start_new_session=(sys.platform != "win32"))
    try:
        out, err = proc.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        kill_tree(proc)
        try:
            proc.communicate(timeout=10)
        except subprocess.TimeoutExpired:
            pass
        raise
    return subprocess.CompletedProcess(cmd, proc.returncode, out, err)


class ExecHandle:
    """Arka planda calisan `colab exec`; ciktisi satir satir toplanir."""

    def __init__(self, proc: subprocess.Popen, on_line: Optional[Callable[[str], None]] = None):
        self.proc = proc
        self.lines: list[str] = []
        self._on_line = on_line
        self._t = threading.Thread(target=self._pump, daemon=True)
        self._t.start()

    def _pump(self) -> None:
        assert self.proc.stdout is not None
        for line in self.proc.stdout:
            line = line.rstrip("\r\n")
            self.lines.append(line)
            if self._on_line:
                try:
                    self._on_line(line)
                except Exception:  # noqa: BLE001 - gunluk yazimi akisi durdurmamali
                    pass

    @property
    def running(self) -> bool:
        return self.proc.poll() is None

    @property
    def returncode(self) -> Optional[int]:
        return self.proc.poll()

    def kill(self) -> None:
        kill_tree(self.proc)

    @property
    def lost(self) -> bool:
        """CLI baglantiyi kaybetti mi? (Bu durumda surec bazen cikmadan asili kaliyor.)"""
        return any("Connection was lost" in l for l in self.lines[-60:])

    def text(self) -> str:
        return "\n".join(self.lines)


class CliDriver:
    def __init__(self, exe: Optional[str] = None, runner: Optional[Runner] = None, retry_wait: float = 3.0):
        self.exe = exe or find_colab_exe()
        self._runner = runner or run_bounded
        self.retry_wait = retry_wait
        self.last_error = ""   # son basarisiz indirmenin CLI ciktisi (teshis icin)
        self.env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8", NO_COLOR="1")

    # -- dusuk seviye ---------------------------------------------------------
    def _run(self, args: list[str], timeout: float, retries: int = 2, check: bool = True) -> str:
        last = ""
        for attempt in range(retries + 1):
            try:
                cp = self._runner(
                    [self.exe, *args], capture_output=True, text=True, encoding="utf-8",
                    errors="replace", timeout=timeout, env=self.env, stdin=subprocess.DEVNULL,
                )
                out = (cp.stdout or "") + (cp.stderr or "")
                if cp.returncode == 0 or not check:
                    return out
                last = f"exit {cp.returncode}: {out.strip()[-600:]}"
            except subprocess.TimeoutExpired:
                last = f"{timeout:.0f} sn'de donmedi"
            if attempt < retries:
                time.sleep(self.retry_wait)
        raise ColabError(f"colab {' '.join(args[:2])} basarisiz ({retries + 1} deneme): {last}")

    # -- oturum ---------------------------------------------------------------
    def usage(self) -> Usage:
        return parse_usage(self._run(["usage"], timeout=60))

    def sessions(self) -> list[SessionStatus]:
        return parse_status(self._run(["sessions"], timeout=60))

    def status(self, name: str) -> Optional[SessionStatus]:
        out = self._run(["status", "-s", name], timeout=60, check=False)
        found = [s for s in parse_status(out) if s.name == name]
        return found[0] if found else None

    # Tek makine seklinde (zaten yuksek RAM) sunulan kartlar: `google-colab-cli` yalniz L4/TPU'yu
    # muaf tutuyor; G4 ve H100'de `--high-mem` (`shape=hm`) gonderilince Colab 400 Bad Request doner.
    _SINGLE_SHAPE_GPUS = frozenset({"G4", "L4", "H100"})

    def new(self, name: str, gpu: str = "A100", high_mem: bool = True) -> SessionStatus:
        cpu = gpu.lower() in ("cpu", "none")   # yalniz zincir testi icin (GPU'suz, ucuz)
        use_high_mem = high_mem and not cpu and gpu.upper() not in self._SINGLE_SHAPE_GPUS
        args = ["new", "-s", name] + ([] if cpu else ["--gpu", gpu]) + (["--high-mem"] if use_high_mem else [])
        try:
            self._run(args, timeout=240, retries=0)
        except ColabError as e:
            # Bazi kartlar/hesaplar `shape=hm` parametresini 400 ile reddedebilir: high_mem olmadan 1 kez dene.
            if use_high_mem and "Backend rejected accelerator" in str(e):
                retry_args = ["new", "-s", name, "--gpu", gpu]
                try:
                    self._run(retry_args, timeout=240, retries=0)
                    e = None
                except ColabError as e2:
                    e = e2
            if e is not None:
                # Zaman asiminda oturum aslinda acilmis olabilir; ikinci kez acma.
                st = self.status(name)
                if st is None:
                    msg = str(e)
                    if "Service Unavailable" in msg or "Allocation refused" in msg:
                        # 2026-11-16: bosta kart yokken CLI 503/412 doner; oturum acilmaz, 0 CU.
                        raise ColabError(
                            f"{gpu} su an musait degil (Colab 'Service Unavailable' dondurdu). "
                            "Bu asama icin oturum acilmadi; biraz sonra yeniden dene veya onay ekranindan baska bir GPU sec."
                        ) from None
                    if "Backend rejected accelerator" in msg:
                        raise ColabError(
                            f"{gpu} bu Colab hesabinda yetkili degil veya kabul edilmedi "
                            "(Colab 'Backend rejected accelerator' dondurdu). "
                            "Onay ekranindan baska bir GPU sec (orn. A100 veya L4)."
                        ) from None
                    raise ColabError(f"oturum acilamadi ({gpu}, high_mem={use_high_mem}): {e}") from None
                st.requested_gpu = gpu
                return st
        # `new` basarili dondu: oturum VAR. Durum sorgusu gecici olarak bos donebilir (2026-11-16'da
        # bu yuzden hata firlatilmis, oturum kapatilmadan acik kalmisti). Birkac kez dene; yine
        # okunamazsa oturumu acik kabul et -- cagiran taraf her durumda kapatir.
        for _ in range(4):
            st = self.status(name)
            if st is not None:
                st.requested_gpu = gpu
                return st
            time.sleep(self.retry_wait)
        return SessionStatus(name, "", gpu, "High-RAM" if high_mem and not cpu else "Standard", False, "(durum okunamadi)", requested_gpu=gpu)

    def stop(self, name: str) -> bool:
        """Oturumu kapatir. Zaten yoksa da True."""
        try:
            self._run(["stop", "-s", name], timeout=120, retries=2)
            return True
        except ColabError:
            return self.status(name) is None

    # -- dosya ----------------------------------------------------------------
    def upload(self, name: str, local: str | Path, remote: str) -> None:
        self._run(["upload", "-s", name, str(local), remote], timeout=900, retries=2)

    def download(self, name: str, remote: str, local: str | Path, timeout: float = 900, retries: int = 2) -> bool:
        """Dosyayi indirir. Uzakta yoksa False (hata firlatmaz)."""
        local = Path(local)
        local.parent.mkdir(parents=True, exist_ok=True)
        tmp = local.with_name(local.name + ".part")
        tmp.unlink(missing_ok=True)
        try:
            out = self._run(["download", "-s", name, remote, str(tmp)], timeout=timeout, retries=retries, check=False)
        except ColabError as e:
            self.last_error = str(e)
            tmp.unlink(missing_ok=True)
            return False
        if not tmp.is_file() or "Download failed" in out:
            self.last_error = out.strip()[-400:] or "dosya olusmadi"
            tmp.unlink(missing_ok=True)
            return False
        os.replace(tmp, local)
        return True

    def read_json(self, name: str, remote: str) -> Optional[dict]:
        """Uzak JSON dosyasini okur; yoksa/okunamazsa None."""
        with tempfile.TemporaryDirectory(prefix="studio_") as td:
            dst = Path(td) / "f.json"
            if not self.download(name, remote, dst, timeout=90, retries=0):
                return None
            try:
                return json.loads(dst.read_text(encoding="utf-8"))
            except (json.JSONDecodeError, OSError):
                return None  # yazilirken yakalanmis olabilir; sonraki turda tekrar okunur

    def probe_telemetry(self, name: str, *, allow_exec: bool = True) -> Optional[dict]:
        """Zaten acik olan bir Colab VM'inden canli GPU/VRAM/isi/CPU/RAM/disk olcer (asla yeni oturum acmaz).

        Once dosya kanalindan `status.json` -> `telemetry` okur (kernel mesgulken de guvenlidir).
        Taze degilse ve oturum bosta ise tek atimlik hafif bir python olcumu calistirir.
        """
        st = self.read_json(name, "content/studio/status.json")
        if isinstance(st, dict) and isinstance(st.get("telemetry"), dict):
            t_val = st["telemetry"].get("t")
            if isinstance(t_val, (int, float)) and time.time() - float(t_val) < 20:
                return st["telemetry"]
        if not allow_exec:
            return st.get("telemetry") if isinstance(st, dict) else None
        # Kernel mesgulken ikinci exec gonderme (Colab tek is yurutur)
        cur = self.status(name)
        if cur is None or cur.busy:
            return st.get("telemetry") if isinstance(st, dict) else None
        probe_py = (
            "import json,os,shutil,subprocess,time\n"
            "def ct():\n"
            "  try:\n"
            "    v=[int(x) for x in open('/proc/stat').readline().split()[1:]]\n"
            "    return sum(v),v[3]+(v[4] if len(v)>4 else 0)\n"
            "  except Exception: return None\n"
            "c0=ct(); time.sleep(0.25); c1=ct()\n"
            "cpu=round(100.0*((c1[0]-c0[0])-(c1[1]-c0[1]))/(c1[0]-c0[0]),1) if c0 and c1 and c1[0]>c0[0] else None\n"
            "ru=rt=None\n"
            "try:\n"
            "  m={k:int(v.split()[0]) for k,_,v in (l.partition(':') for l in open('/proc/meminfo')) if v.strip()}\n"
            "  rt=round(m['MemTotal']/1e6,1); ru=round(rt-m.get('MemAvailable',0)/1e6,1)\n"
            "except Exception: pass\n"
            "du=dt=None\n"
            "try:\n"
            "  d=shutil.disk_usage('/content'); du=round(d.used/1e9,1); dt=round(d.total/1e9,1)\n"
            "except Exception: pass\n"
            "gpu=None\n"
            "try:\n"
            "  o=subprocess.run(['nvidia-smi','--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,power.limit','--format=csv,noheader,nounits'],capture_output=True,text=True,timeout=8).stdout.strip().splitlines()\n"
            "  if o:\n"
            "    p=[x.strip() for x in o[0].split(',')]\n"
            "    gpu={'name':p[0],'util':int(float(p[1])),'vram_used':round(float(p[2])/1024,1),'vram_total':round(float(p[3])/1024,1),'temp':int(float(p[4]))}\n"
            "    for k,idx in (('power_w',5),('power_limit_w',6)):\n"
            "      if len(p)>idx and p[idx].upper() not in ('','N/A','[N/A]','[NOT SUPPORTED]'):\n"
            "        try: gpu[k]=round(float(p[idx]),1)\n"
            "        except Exception: pass\n"
            "except Exception: pass\n"
            "print('__TELEM__' + json.dumps({'t':round(time.time(),1),'cpu':cpu,'cpu_cores':os.cpu_count(),'ram_used':ru,'ram_total':rt,'disk_used':du,'disk_total':dt,'gpu':gpu}))\n"
        )
        try:
            cp = self._runner(
                [self.exe, "exec", "-s", name, "--timeout", "20", "-c", probe_py],
                capture_output=True, text=True, encoding="utf-8", errors="replace",
                timeout=25, env=self.env, stdin=subprocess.DEVNULL,
            )
            out = (cp.stdout or "") + "\n" + (cp.stderr or "")
            for line in reversed(out.splitlines()):
                if "__TELEM__" in line:
                    payload = line.split("__TELEM__", 1)[1].strip()
                    return json.loads(payload)
        except Exception:  # noqa: BLE001
            pass
        return st.get("telemetry") if isinstance(st, dict) else None

    # -- calistirma -----------------------------------------------------------
    def exec_file(self, name: str, script: str | Path, on_line: Optional[Callable[[str], None]] = None,
                  env: Optional[dict[str, str]] = None) -> ExecHandle:
        """env: uzak kernel'de ayarlanacak degiskenler (orn. HF_TOKEN); dosyaya ya da gunluge yazilmaz.

        Sir komut satirina (--env) konmaz: o zaman `ps` ile ya da cokme raporlarinda gorunur. Bunun yerine
        betik stdin'den gonderilir ve basina os.environ satirlari eklenir (colab CLI'in --env'i de ayni seyi yapar).
        """
        cmd = [self.exe, "exec", "-s", name, "--timeout", "0"]
        code: Optional[str] = None
        if env:
            prelude = "import os\n" + "".join(f"os.environ[{k!r}] = {v!r}\n" for k, v in env.items())
            code = prelude + Path(script).read_text(encoding="utf-8")
        else:
            cmd += ["-f", str(script)]
        proc = subprocess.Popen(
            # --timeout 0: kernel sessiz kalsa da (agirlik indirme, model yukleme) akisi kesme.
            cmd,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            stdin=subprocess.PIPE if code is not None else subprocess.DEVNULL,
            text=True, encoding="utf-8", errors="replace", env=self.env,
            start_new_session=(sys.platform != "win32"),
        )
        if code is not None:
            assert proc.stdin is not None
            try:
                proc.stdin.write(code)
            finally:
                proc.stdin.close()
        return ExecHandle(proc, on_line)
