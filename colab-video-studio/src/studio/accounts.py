"""Hesap baglantilari: Google/Colab girisi, Hugging Face anahtari, Claude oturumu.

Hicbir sey kullaniciya ozel degildir: her kullanici kendi hesaplariyla giris yapar.
- Colab: resmi CLI'nin kopyala-yapistir OAuth akisi uygulamanin icinden surulur (URL gosterilir,
  kullanici Google'in verdigi kodu arayuze yapistirir; kod yalniz CLI'nin stdin'ine yazilir, saklanmaz).
- Hugging Face: kullanicinin girdigi anahtar HF'de dogrulanir ve isletim sisteminin anahtarliginda saklanir.
- Claude: `claude auth status` okunur; giris icin kullanicinin terminalinde `claude auth login` acilir.
"""
from __future__ import annotations

import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Callable, Optional

from .colab.driver import ColabError, find_colab_exe, kill_tree, parse_usage

KEYRING_SERVICE = "colab-video-studio"
HF_USER = "huggingface-token"
HF_API = "https://huggingface.co/api"
HF_TOKEN_PAGE = "https://huggingface.co/settings/tokens"
AUTH_URL_RE = re.compile(r"https://accounts\.google\.com/\S+")
TOKEN_RE = re.compile(r"^hf_[A-Za-z0-9]{20,}$")


class AccountError(Exception):
    pass


# ------------------------------------------------------------------ Hugging Face
def _keyring():
    import keyring
    return keyring


def _http_json(url: str, token: Optional[str] = None, timeout: float = 20) -> tuple[int, dict]:
    req = urllib.request.Request(url, headers={"User-Agent": "colab-video-studio"})
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read().decode("utf-8", "replace")
            try:
                body = json.loads(raw or "{}")
            except ValueError:                  # orn. auth-check 200'de JSON olmayan kisa bir govde dondurur
                body = {}
            return r.status, body if isinstance(body, dict) else {}
    except urllib.error.HTTPError as e:
        try:
            body = json.loads(e.read().decode("utf-8") or "{}")
        except (ValueError, OSError):
            body = {}
        return e.code, body
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise AccountError(f"Hugging Face'e ulaşılamadı: {e}") from None


class HuggingFace:
    def __init__(self, fetch: Callable[..., tuple[int, dict]] = _http_json, store=None):
        self.fetch = fetch
        self.store = store                      # test icin; None ise OS anahtarligi
        self._cache: Optional[tuple[float, dict]] = None
        # Anahtar zinciri yalniz bir kez okunur: her okuma macOS'ta izin penceresi acabilir.
        # Anahtari yalniz bu sinif yazar/siler, bu yuzden bellekteki kopya guncel kalir.
        self._token: Optional[str] = None
        self._token_loaded = False
        self._token_lock = threading.Lock()

    def _kr(self):
        return self.store or _keyring()

    def token(self) -> Optional[str]:
        with self._token_lock:
            if not self._token_loaded:
                try:
                    self._token = self._kr().get_password(KEYRING_SERVICE, HF_USER) or None
                    self._token_loaded = True
                except Exception:  # noqa: BLE001 - anahtarlik yoksa/izin verilmediyse "bagli degil" say, sonra yeniden dene
                    self._token = None
            return self._token

    def _remember(self, token: Optional[str]) -> None:
        with self._token_lock:
            self._token, self._token_loaded = token, True

    def whoami(self, token: str) -> dict:
        status, body = self.fetch(f"{HF_API}/whoami-v2", token)
        if status == 401:
            raise AccountError("Anahtar geçersiz ya da süresi dolmuş (Hugging Face 401 döndürdü).")
        if status != 200:
            raise AccountError(f"Hugging Face doğrulaması başarısız ({status}).")
        access = ((body.get("auth") or {}).get("accessToken") or {})
        return {"name": body.get("name"), "role": access.get("role"), "token_name": access.get("displayName")}

    def connect(self, token: str) -> dict:
        token = (token or "").strip()
        if not TOKEN_RE.match(token):
            raise AccountError("Bu bir Hugging Face anahtarına benzemiyor ('hf_' ile başlamalı).")
        who = self.whoami(token)
        try:
            self._kr().set_password(KEYRING_SERVICE, HF_USER, token)
        except Exception as e:  # noqa: BLE001
            raise AccountError(f"Anahtar bu bilgisayarın anahtarlığına kaydedilemedi: {e}") from None
        self._remember(token)
        self._cache = None
        return self.status()

    def disconnect(self) -> dict:
        try:
            self._kr().delete_password(KEYRING_SERVICE, HF_USER)
        except Exception:  # noqa: BLE001 - zaten yoksa sorun degil
            pass
        self._remember(None)
        self._cache = None
        return self.status()

    def status(self, repos: Optional[list[str]] = None, fresh: bool = False) -> dict:
        if self._cache and not fresh and time.time() - self._cache[0] < 300 and not repos:
            return self._cache[1]
        token = self.token()
        out: dict = {"connected": False, "name": None, "role": None, "token_name": None, "error": None,
                     "token_page": HF_TOKEN_PAGE, "repos": []}
        if token:
            try:
                out.update(self.whoami(token), connected=True)
            except AccountError as e:
                out["error"] = str(e)
        for repo in repos or []:
            out["repos"].append(self.repo_access(repo, token if out["connected"] else None))
        if not repos:
            self._cache = (time.time(), out)
        return out

    def repo_access(self, repo: str, token: Optional[str]) -> dict:
        """Depoya erisim var mi? Kapali (gated) depoda sartlarin kabul edilecegi sayfayi da dondurur."""
        info = {"repo": repo, "ok": False, "gated": False, "url": f"https://huggingface.co/{repo}", "error": None}
        try:
            status, body = self.fetch(f"{HF_API}/models/{repo}", token)
        except AccountError as e:
            info["error"] = str(e)
            return info
        info["gated"] = bool(body.get("gated")) or status in (401, 403)
        if status == 200:
            if not body.get("gated"):
                info["ok"] = True
            elif not token:
                info["error"] = "Bu depo kapalı: önce Hugging Face anahtarını bağla."
            else:
                # Kapali depoda 200 yalniz metadata icindir; dosya erisimini auth-check soyler
                # (sartlar kabul edilmediyse 403).
                try:
                    check, _ = self.fetch(f"{HF_API}/models/{repo}/auth-check", token)
                except AccountError as e:
                    info["error"] = str(e)
                    return info
                info["ok"] = check == 200
                if check in (401, 403):
                    info["error"] = "Anahtar bağlı ama bu deponun şartları kabul edilmemiş: depo sayfasında kabul et."
                elif check != 200:
                    info["error"] = f"Erişim denetlenemedi (Hugging Face {check} döndürdü)."
        elif status in (401, 403):
            info["error"] = "Bu depo kapalı: Hugging Face hesabınla sayfasında şartları kabul etmelisin."
        elif status == 404:
            info["error"] = "Depo bulunamadı (ya da hesabının erişimi yok)."
        else:
            info["error"] = f"Hugging Face {status} döndürdü."
        return info


# ------------------------------------------------------------------ Colab cikisi
# google-colab-cli girisi isletim sistemi anahtarliginda bu adla saklar (colab_cli/auth.py); aracta "cikis" komutu yok.
COLAB_KEYRING = ("google-colab-cli", "oauth_token")
COLAB_LEGACY_TOKEN = Path.home() / ".config" / "colab-cli" / "token.json"


def colab_logout(store=None, legacy: Optional[Path] = None) -> bool:
    """Bu bilgisayardaki Colab girisini siler (baska bir Google hesabiyla girebilmek icin). Bir kayit silindiyse True."""
    removed = False
    try:
        kr = store or _keyring()
        if kr.get_password(*COLAB_KEYRING):
            kr.delete_password(*COLAB_KEYRING)
            removed = True
    except Exception as e:  # noqa: BLE001
        raise AccountError(f"Giriş kaydı anahtarlıktan silinemedi: {e}") from None
    old = legacy or COLAB_LEGACY_TOKEN
    if old.is_file():
        old.unlink()
        removed = True
    return removed


# ------------------------------------------------------------------ Colab girisi
class ColabLogin:
    """`colab usage` surecini surer: giris gerekiyorsa URL'yi yakalar, kullanicinin kodunu iletir.

    Durumlar: idle -> starting -> need_code -> verifying -> done | failed | cancelled
    """

    TIMEOUT_S = 600

    def __init__(self, exe_finder: Callable[[], str] = find_colab_exe, popen: Callable = subprocess.Popen):
        self.exe_finder, self.popen = exe_finder, popen
        self.lock = threading.Lock()
        self.proc: Optional[subprocess.Popen] = None
        self.state = "idle"
        self.url: Optional[str] = None
        self.error: Optional[str] = None
        self.balance: Optional[float] = None
        self._buf = ""
        self._started = 0.0

    def snapshot(self) -> dict:
        with self.lock:
            if self.state in ("need_code", "starting") and time.time() - self._started > self.TIMEOUT_S:
                self._kill("failed", "Giriş 10 dakika içinde tamamlanmadı; yeniden başlat.")
            return {"state": self.state, "url": self.url, "error": self.error, "balance": self.balance}

    def start(self) -> dict:
        with self.lock:
            if self.state in ("starting", "need_code", "verifying"):
                return {"state": self.state, "url": self.url, "error": None, "balance": None}
            try:
                exe = self.exe_finder()
            except ColabError as e:
                self.state, self.error = "failed", str(e)
                return {"state": self.state, "url": None, "error": self.error, "balance": None}
            self.state, self.url, self.error, self.balance, self._buf = "starting", None, None, None, ""
            self._started = time.time()
            env = dict(os.environ, PYTHONUNBUFFERED="1", PYTHONUTF8="1", PYTHONIOENCODING="utf-8", NO_COLOR="1")
            kw = {"stdin": subprocess.PIPE, "stdout": subprocess.PIPE, "stderr": subprocess.STDOUT, "env": env}
            if sys.platform != "win32":
                kw["start_new_session"] = True
            self.proc = self.popen([exe, "usage"], **kw)
            threading.Thread(target=self._pump, args=(self.proc,), name="studio-colab-login", daemon=True).start()
        end = time.time() + 20                      # URL ya da sonuc gelene kadar kisa bekleme
        while time.time() < end and self.state == "starting":
            time.sleep(0.1)
        return self.snapshot()

    def _pump(self, proc) -> None:
        """Ciktiyi karakter karakter okur: istem satiri satir sonu olmadan biter."""
        while True:
            chunk = proc.stdout.read(1)
            if not chunk:
                break
            with self.lock:
                if self.proc is not proc:
                    return
                self._buf += chunk.decode("utf-8", "replace")
                if self.state == "starting":
                    m = AUTH_URL_RE.search(self._buf)
                    if m and self._buf.rstrip().endswith(":") and "authorization code" in self._buf.lower():
                        self.url, self.state = m.group(0), "need_code"
        rc = proc.wait()
        with self.lock:
            if self.proc is not proc or self.state == "cancelled":
                return
            if rc == 0 and "Current balance" in self._buf:
                try:
                    self.balance = parse_usage(self._buf).balance
                except Exception:  # noqa: BLE001
                    self.balance = None
                self.state = "done"
            else:
                tail = self._buf.strip().splitlines()[-1][:300] if self._buf.strip() else f"çıkış kodu {rc}"
                self.state = "failed"
                self.error = ("Kod kabul edilmedi ya da giriş tamamlanamadı: " if self.url else "Colab aracı hata verdi: ") + tail
            self.proc = None

    def submit(self, code: str) -> dict:
        code = (code or "").strip()
        if not code or any(c.isspace() for c in code) or len(code) > 512:
            raise AccountError("Google'ın verdiği kodu boşluksuz, tek parça yapıştır.")
        with self.lock:
            if self.state != "need_code" or not self.proc:
                raise AccountError("Şu an kod beklenmiyor; girişi yeniden başlat.")
            proc = self.proc
            self.state = "verifying"
            try:
                proc.stdin.write((code + "\n").encode("utf-8"))
                proc.stdin.flush()
                proc.stdin.close()
            except OSError as e:
                self.state, self.error = "failed", f"kod iletilemedi: {e}"
        end = time.time() + 90
        while time.time() < end and self.state == "verifying":
            time.sleep(0.2)
        with self.lock:
            if self.state == "verifying":
                self._kill("failed", "Google doğrulaması 90 saniyede bitmedi; yeniden dene.")
        return self.snapshot()

    def cancel(self) -> dict:
        with self.lock:
            self._kill("cancelled", None)
        return self.snapshot()

    def _kill(self, state: str, error: Optional[str]) -> None:
        proc, self.proc = self.proc, None
        self.state, self.error = state, error
        if proc and proc.poll() is None:
            kill_tree(proc)


# ------------------------------------------------------------------ Claude
def claude_account(run: Optional[Callable] = None) -> dict:
    """Claude Code oturum durumu. E-posta/kurum bilgisi bilerek dondurulmez."""
    exe = shutil.which("claude")
    out = {"found": bool(exe), "logged_in": False, "plan": None, "method": None, "error": None}
    if not exe:
        return out
    run = run or (lambda cmd, timeout: subprocess.run(cmd, capture_output=True, text=True, timeout=timeout,
                                                      encoding="utf-8", errors="replace", stdin=subprocess.DEVNULL))
    try:
        cp = run([exe, "auth", "status"], 30)
        data = json.loads(cp.stdout or "{}")
        out.update(logged_in=bool(data.get("loggedIn")), plan=data.get("subscriptionType"), method=data.get("authMethod"))
    except (OSError, subprocess.SubprocessError, ValueError) as e:
        out["error"] = f"durum okunamadı: {e}"
    return out


def claude_login_terminal(popen: Callable = subprocess.Popen) -> dict:
    """Kullanicinin kendi terminal penceresinde `claude auth login` acar (tarayicida onay kullaniciya aittir)."""
    exe = shutil.which("claude")
    if not exe:
        raise AccountError("Claude komut satırı aracı (Claude Code) kurulu değil.")
    if sys.platform == "win32":
        popen(["cmd", "/c", "start", "Claude girisi", "cmd", "/k", exe, "auth", "login"])
    elif sys.platform == "darwin":
        script = f"{shlex.quote(exe)} auth login".replace("\\", "\\\\").replace('"', '\\"')
        popen(["osascript", "-e", f'tell application "Terminal" to do script "{script}"',
               "-e", 'tell application "Terminal" to activate'])
    else:
        term = next((t for t in ("x-terminal-emulator", "gnome-terminal", "konsole", "xterm") if shutil.which(t)), None)
        if not term:
            raise AccountError("Terminal bulunamadı; elle çalıştır: claude auth login")
        popen([term, "-e", f"{exe} auth login"])
    return {"started": True}


def ffmpeg_install_command() -> Optional[list[str]]:
    """Bu isletim sisteminde ffmpeg'i kuran paket yoneticisi komutu; uygun yonetici yoksa None."""
    if sys.platform == "win32" and shutil.which("winget"):
        return ["winget", "install", "--id", "Gyan.FFmpeg", "-e", "--source", "winget"]
    if sys.platform == "darwin" and shutil.which("brew"):
        return ["brew", "install", "ffmpeg"]
    if sys.platform.startswith("linux") and shutil.which("apt-get"):
        return ["sudo", "apt-get", "install", "-y", "ffmpeg"]
    return None


def ffmpeg_install_terminal(popen: Callable = subprocess.Popen) -> dict:
    """ffmpeg kurulumunu kullanicinin kendi terminal penceresinde baslatir (program ffmpeg dagitmaz).

    Kurulum bitince program yeniden baslatilmalidir: PATH degisikligi calisan surece yansimaz.
    """
    cmd = ffmpeg_install_command()
    if not cmd:
        raise AccountError("Otomatik kurulum için paket yöneticisi bulunamadı. ffmpeg.org adresinden kur ve PATH'e ekle.")
    line = " ".join(cmd)
    if sys.platform == "win32":
        popen(["cmd", "/c", "start", "ffmpeg kurulumu", "cmd", "/k", *cmd])
    elif sys.platform == "darwin":
        popen(["osascript", "-e", f'tell application "Terminal" to do script "{line}"',
               "-e", 'tell application "Terminal" to activate'])
    else:
        term = next((t for t in ("x-terminal-emulator", "gnome-terminal", "konsole", "xterm") if shutil.which(t)), None)
        if not term:
            raise AccountError(f"Terminal bulunamadı; elle çalıştır: {line}")
        popen([term, "-e", line])
    return {"started": True, "command": line}


def open_in_browser(url: str) -> bool:
    """Yalniz bildigimiz giris/yonlendirme adreslerini acar."""
    if not re.match(
        r"^https://(accounts\.google\.com|huggingface\.co|colab\.research\.google\.com|claude\.ai|claude\.com|fal\.ai|aistudio\.google\.com|platform\.openai\.com)/",
        url or "",
    ):
        raise AccountError("bu adres açılamaz")
    import webbrowser
    return webbrowser.open(url)
