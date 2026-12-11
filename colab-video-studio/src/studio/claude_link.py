"""Claude Code MCP baglantisi ve basliksiz shot yeniden-degerlendirme akisi."""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Callable, Optional

from . import feedback
from .lint import ApiError
from .orchestrator import RunError

MCP_NAME = "colab-video-studio"
REVIEW_TOOLS = ("get_rules", "get_project", "list_feedback", "update_shot", "resolve_feedback")
REVIEW_TIMEOUT_S = 600


def claude_exe() -> Optional[str]:
    return shutil.which("claude")


def _resolve_claude_exe() -> Optional[str]:
    # Testlerde `monkeypatch.setattr(studio.server, "claude_exe", ...)` cagrilariyla tam uyum.
    srv = sys.modules.get("studio.server")
    fn = getattr(srv, "claude_exe", None) if srv is not None else None
    return fn() if callable(fn) else claude_exe()


def mcp_command(workspace: Path) -> list[str]:
    """Claude'un MCP sunucusunu baslatacagi komut (bu kurulumun Python'u ile)."""
    if getattr(sys, "frozen", False):          # paketlenmis motor: sys.executable programin kendisi, -m calismaz
        return [sys.executable, "mcp", "--workspace", str(workspace)]
    return [sys.executable, "-m", "studio.mcp_server", "--workspace", str(workspace)]


def review_prompt(project: str, shot: str) -> str:
    return (
        f"Colab Video Studio'da '{project}' projesinin '{shot}' shot'ı için kullanıcı yeniden değerlendirme istedi.\n"
        f"{MCP_NAME} MCP araçlarını kullan: önce get_rules, sonra get_project (project=\"{project}\").\n"
        f"'{shot}' shot'ına ait, durumu review_requested olan notları oku ve kurallardaki "
        "\"Not değerlendirme\" adımlarını uygula. Yalnız bu shot'ı değiştir; üretim başlatma.\n"
        "Bitince ne değiştirdiğini ve nedenini Türkçe, iki üç cümleyle yaz."
    )


def run_review(project_dir: Path, params: dict, say, on_status, should_stop) -> dict:
    """Claude'u (Claude Code CLI) basliksiz calistirir: yalniz MCP araclari, yalniz bu proje."""
    exe = _resolve_claude_exe()
    shot = params.get("shot") or ""
    if not exe:
        raise RunError("Claude komut satırı aracı bulunamadı (claude). Kurulum sayfasındaki adımı tamamla.")
    on_status({"phase": "review", "message": f"Claude '{shot}' notlarını değerlendiriyor"})
    with tempfile.TemporaryDirectory(prefix="studio_review_") as td:
        cfg = Path(td) / "mcp.json"
        cmd0 = mcp_command(project_dir.parent)
        cfg.write_text(json.dumps({"mcpServers": {MCP_NAME: {"command": cmd0[0], "args": cmd0[1:]}}}), encoding="utf-8")
        cmd = [exe, "-p", "--output-format", "text", "--mcp-config", str(cfg), "--strict-mcp-config",
               "--allowedTools", *[f"mcp__{MCP_NAME}__{t}" for t in REVIEW_TOOLS]]
        say(f"Claude çalıştırılıyor (yalnız {len(REVIEW_TOOLS)} proje aracı açık)...")
        proc = subprocess.Popen(cmd, cwd=td, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, encoding="utf-8", errors="replace")
        out: list[str] = []

        def pump() -> None:
            for line in proc.stdout:                  # type: ignore[union-attr]
                out.append(line.rstrip("\n"))
                say(line.rstrip("\n"))

        t = threading.Thread(target=pump, daemon=True)
        t.start()
        try:
            proc.stdin.write(review_prompt(project_dir.name, shot))   # type: ignore[union-attr]
            proc.stdin.close()                                        # type: ignore[union-attr]
        except OSError:
            pass
        start = time.time()
        while proc.poll() is None:
            if should_stop():
                proc.kill()
                raise RunError("kullanici iptal etti")
            if time.time() - start > REVIEW_TIMEOUT_S:
                proc.kill()
                raise RunError(f"Claude {REVIEW_TIMEOUT_S} sn içinde bitirmedi")
            time.sleep(0.3)
        t.join(timeout=5)
    still = [n["id"] for n in feedback.pending(project_dir, shot) if n["status"] == "review_requested"]
    res = {"done": [shot] if proc.returncode == 0 else [], "failed": [], "summary": "\n".join(out).strip()[-4000:],
           "open_notes": still}
    if proc.returncode != 0:
        res["error"] = f"Claude hata koduyla bitti ({proc.returncode})"
    return res


class ClaudeLink:
    """Claude Code baglantisi: MCP kaydi + skill dosyasi. Degistiren islemler yalniz kullanici tiklayinca calisir."""

    def __init__(self, workspace: Path, home: Optional[Path] = None, run: Optional[Callable] = None):
        self.workspace = workspace
        self.home = home or Path.home()
        self.run = run or (lambda cmd, timeout: subprocess.run(cmd, capture_output=True, text=True, timeout=timeout,
                                                                encoding="utf-8", errors="replace"))
        self.registered: Optional[bool] = None

    @property
    def skill_path(self) -> Path:
        return self.home / ".claude" / "skills" / MCP_NAME / "SKILL.md"

    def _skill_source(self) -> str:
        from importlib import resources
        return resources.files("studio").joinpath("skills/colab-video-studio/SKILL.md").read_text(encoding="utf-8")

    def status(self, fresh: bool = False) -> dict:
        exe = _resolve_claude_exe()
        if exe and (fresh or self.registered is None):
            try:
                self.registered = self.run([exe, "mcp", "get", MCP_NAME], 30).returncode == 0
            except (OSError, subprocess.SubprocessError):
                self.registered = False
        cmd = mcp_command(self.workspace)
        skill_ok = self.skill_path.is_file() and self.skill_path.read_text(encoding="utf-8") == self._skill_source()
        return {"found": bool(exe), "exe": exe, "registered": bool(exe and self.registered), "skill_installed": skill_ok,
                "skill_path": str(self.skill_path), "mcp_name": MCP_NAME,
                "manual_command": "claude mcp add -s user " + MCP_NAME + " -- " + " ".join(f'"{c}"' if " " in c else c for c in cmd)}

    def connect(self) -> dict:
        from .agent_links import bundled_skills, _install_skills_into
        exe = _resolve_claude_exe()
        if not exe:
            raise ApiError(400, "Claude komut satırı aracı (claude) bulunamadı. Önce Claude Code'u kur.")
        _install_skills_into(self.home / ".claude" / "skills", bundled_skills())
        try:
            self.run([exe, "mcp", "remove", "-s", "user", MCP_NAME], 30)        # varsa eskiyi kaldir (yoksa hata verir, onemsiz)
            cp = self.run([exe, "mcp", "add", "-s", "user", MCP_NAME, "--", *mcp_command(self.workspace)], 60)
        except (OSError, subprocess.SubprocessError) as e:
            raise ApiError(500, f"Claude'a bağlanılamadı: {e}") from None
        if cp.returncode != 0:
            raise ApiError(500, "Claude MCP kaydı başarısız", [(cp.stdout + cp.stderr).strip()[-600:]])
        self.registered = True
        return self.status()
