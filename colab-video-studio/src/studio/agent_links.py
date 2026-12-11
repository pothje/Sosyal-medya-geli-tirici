"""Çoklu yapay zeka ajanı (Claude Code, Codex, Antigravity) için MCP ve modüler Skill bağlayıcısı."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from importlib import resources
from pathlib import Path
from typing import Callable, Iterable, Optional

from .claude_link import MCP_NAME, mcp_command

SKILL_NAMES: tuple[str, ...] = (
    "colab-video-studio",
    "colab-video-director",
    "colab-photo-studio",
    "colab-tiktok-ugc",
)
SUPPORTED_AGENTS: tuple[str, ...] = ("claude", "codex", "antigravity")

_TOML_BLOCK_BEGIN = f"# BEGIN {MCP_NAME} MCP"
_TOML_BLOCK_END = f"# END {MCP_NAME} MCP"


def bundled_skills() -> dict[str, str]:
    """Paket içindeki modüler SKILL.md metinlerini döndürür."""
    root = resources.files("studio").joinpath("skills")
    out: dict[str, str] = {}
    for name in SKILL_NAMES:
        out[name] = root.joinpath(name).joinpath("SKILL.md").read_text(encoding="utf-8")
    return out


def upsert_claude_desktop_mcp(config_path: Path, spec: dict) -> None:
    """Claude Desktop (macOS) claude_desktop_config.json dosyasına MCP girişini güvenli ekler."""
    _upsert_antigravity_mcp(config_path, spec)


def mcp_spec(workspace: Path) -> dict:
    """MCP sunucusu için {command, args, env} tanımı.

    Kaynak modunda (frozen değilse) PYTHONPATH=src eklenir ki macOS Desktop/iCloud
    UF_HIDDEN .pth kısıtlamasından etkilenmeden her ajan studio paketini bulabilsin.
    """
    ws = Path(workspace).expanduser().resolve()
    cmd = mcp_command(ws)
    env: dict[str, str] = {}
    if not getattr(sys, "frozen", False):
        src_dir = str(Path(__file__).resolve().parents[1])
        env["PYTHONPATH"] = src_dir
    return {"command": cmd[0], "args": cmd[1:], "env": env}


def _install_skills_into(skills_root: Path, skills: dict[str, str]) -> list[str]:
    written: list[str] = []
    for name, content in skills.items():
        dest = skills_root / name / "SKILL.md"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(content, encoding="utf-8")
        written.append(str(dest))
    return written


def _skills_status(skills_root: Path, skills: dict[str, str]) -> tuple[bool, list[str]]:
    installed: list[str] = []
    all_ok = True
    for name, content in skills.items():
        p = skills_root / name / "SKILL.md"
        if p.is_file() and p.read_text(encoding="utf-8") == content:
            installed.append(name)
        else:
            all_ok = False
    return all_ok, installed


def _toml_str(s: str) -> str:
    return json.dumps(s, ensure_ascii=False)


def _format_codex_mcp_block(spec: dict) -> str:
    args_toml = ", ".join(_toml_str(a) for a in spec["args"])
    lines = [
        _TOML_BLOCK_BEGIN,
        f"[mcp_servers.{MCP_NAME}]",
        f"command = {_toml_str(spec['command'])}",
        f"args = [{args_toml}]",
    ]
    if spec.get("env"):
        env_pairs = ", ".join(f"{k} = {_toml_str(v)}" for k, v in spec["env"].items())
        lines.append(f"env = {{ {env_pairs} }}")
    lines.append(_TOML_BLOCK_END)
    return "\n".join(lines) + "\n"


def _upsert_codex_toml(config_path: Path, spec: dict) -> None:
    config_path.parent.mkdir(parents=True, exist_ok=True)
    existing = config_path.read_text(encoding="utf-8") if config_path.is_file() else ""
    block = _format_codex_mcp_block(spec)
    marker_re = re.compile(
        rf"(?ms)^{re.escape(_TOML_BLOCK_BEGIN)}\n.*?^{re.escape(_TOML_BLOCK_END)}\n?"
    )
    if marker_re.search(existing):
        updated = marker_re.sub(block, existing)
    else:
        # Daha once isaretsiz elle eklenmis [mcp_servers.colab-video-studio] varsa temizle
        bare_re = re.compile(
            rf"(?ms)^\[mcp_servers\.{re.escape(MCP_NAME)}\]\n(?:(?!^\[).*\n?)*"
        )
        cleaned = bare_re.sub("", existing).rstrip()
        updated = (cleaned + "\n\n" if cleaned else "") + block
    config_path.write_text(updated, encoding="utf-8")


def _upsert_antigravity_mcp(config_path: Path, spec: dict) -> None:
    config_path.parent.mkdir(parents=True, exist_ok=True)
    data: dict = {}
    if config_path.is_file():
        raw = config_path.read_text(encoding="utf-8").strip()
        if raw:
            data = json.loads(raw)
    if not isinstance(data, dict):
        data = {}
    servers = data.setdefault("mcpServers", {})
    if not isinstance(servers, dict):
        servers = {}
        data["mcpServers"] = servers
    entry: dict = {"command": spec["command"], "args": spec["args"]}
    if spec.get("env"):
        entry["env"] = dict(spec["env"])
    servers[MCP_NAME] = entry
    config_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


class AgentLinks:
    """Claude Code, Codex ve Antigravity için ortak MCP + 3 Skill yöneticisi."""

    def __init__(
        self,
        workspace: Path,
        home: Optional[Path] = None,
        run: Optional[Callable] = None,
    ):
        self.workspace = Path(workspace).expanduser().resolve()
        self.home = (home or Path.home()).expanduser().resolve()
        self.run = run or (
            lambda cmd, timeout: subprocess.run(
                cmd, capture_output=True, text=True, timeout=timeout, encoding="utf-8", errors="replace"
            )
        )

    def _paths(self, agent: str) -> tuple[Path, Path]:
        if agent == "claude":
            return self.home / ".claude" / "skills", self.home / ".claude.json"
        if agent == "codex":
            return self.home / ".codex" / "skills", self.home / ".codex" / "config.toml"
        if agent == "antigravity":
            return self.home / ".gemini" / "config" / "skills", self.home / ".gemini" / "antigravity" / "mcp_config.json"
        raise ValueError(f"Desteklenmeyen ajan: {agent} (geçerliler: {', '.join(SUPPORTED_AGENTS)})")

    def status(self, agents: Optional[Iterable[str]] = None) -> dict:
        skills = bundled_skills()
        targets = list(agents) if agents else list(SUPPORTED_AGENTS)
        out: dict[str, dict] = {}
        for agent in targets:
            skills_root, cfg_path = self._paths(agent)
            skills_ok, installed_skills = _skills_status(skills_root, skills)
            if agent == "claude":
                exe = shutil.which("claude")
                mcp_ok = False
                if exe:
                    try:
                        mcp_ok = self.run([exe, "mcp", "get", MCP_NAME], 15).returncode == 0
                    except (OSError, subprocess.SubprocessError):
                        mcp_ok = False
                out[agent] = {
                    "installed": bool(exe or (self.home / ".claude").is_dir()),
                    "mcp_registered": mcp_ok,
                    "skills_synced": skills_ok,
                    "skills": installed_skills,
                    "skills_dir": str(skills_root),
                    "config_path": str(cfg_path),
                }
            elif agent == "codex":
                raw = cfg_path.read_text(encoding="utf-8") if cfg_path.is_file() else ""
                mcp_ok = f"[mcp_servers.{MCP_NAME}]" in raw
                out[agent] = {
                    "installed": (self.home / ".codex").is_dir() or bool(shutil.which("codex")),
                    "mcp_registered": mcp_ok,
                    "skills_synced": skills_ok,
                    "skills": installed_skills,
                    "skills_dir": str(skills_root),
                    "config_path": str(cfg_path),
                }
            elif agent == "antigravity":
                mcp_ok = False
                if cfg_path.is_file():
                    try:
                        data = json.loads(cfg_path.read_text(encoding="utf-8"))
                        mcp_ok = isinstance(data, dict) and MCP_NAME in (data.get("mcpServers") or {})
                    except (OSError, ValueError):
                        mcp_ok = False
                out[agent] = {
                    "installed": (self.home / ".gemini" / "antigravity").is_dir(),
                    "mcp_registered": mcp_ok,
                    "skills_synced": skills_ok,
                    "skills": installed_skills,
                    "skills_dir": str(skills_root),
                    "config_path": str(cfg_path),
                }
        return {"mcp_name": MCP_NAME, "workspace": str(self.workspace), "skills": list(SKILL_NAMES), "agents": out}

    def connect(self, agents: Optional[Iterable[str]] = None) -> dict:
        skills = bundled_skills()
        spec = mcp_spec(self.workspace)
        targets = list(agents) if agents else list(SUPPORTED_AGENTS)
        results: dict[str, dict] = {}
        for agent in targets:
            skills_root, cfg_path = self._paths(agent)
            written = _install_skills_into(skills_root, skills)
            note = ""
            mcp_ok = False
            if agent == "claude":
                exe = shutil.which("claude")
                if exe:
                    try:
                        self.run([exe, "mcp", "remove", "-s", "user", MCP_NAME], 20)
                        add_cmd = [exe, "mcp", "add", "-s", "user", MCP_NAME]
                        for k, v in (spec.get("env") or {}).items():
                            add_cmd.extend(["-e", f"{k}={v}"])
                        add_cmd.extend(["--", spec["command"], *spec["args"]])
                        cp = self.run(add_cmd, 45)
                        mcp_ok = cp.returncode == 0
                        if not mcp_ok:
                            note = (cp.stdout + cp.stderr).strip()[-300:]
                    except (OSError, subprocess.SubprocessError) as e:
                        note = str(e)
                else:
                    note = "claude CLI bulunamadı; skiller kuruldu, MCP için Claude Code kurulunca tekrar çalıştırın."
            elif agent == "codex":
                _upsert_codex_toml(cfg_path, spec)
                mcp_ok = True
            elif agent == "antigravity":
                _upsert_antigravity_mcp(cfg_path, spec)
                mcp_ok = True
            results[agent] = {
                "mcp_registered": mcp_ok,
                "skills_written": written,
                "config_path": str(cfg_path),
                "note": note,
            }
        return {"mcp_name": MCP_NAME, "workspace": str(self.workspace), "results": results}
