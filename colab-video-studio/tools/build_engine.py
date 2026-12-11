"""Python motorunu tek dosyalik programa cevirir ve Tauri'nin bekledigi yere koyar.

  python tools/build_engine.py            # arayuzu derler, motoru paketler
  python tools/build_engine.py --skip-ui  # ui/dist hazirsa

Cikti: ui/src-tauri/binaries/ altinda studio-engine-<hedef-uclusu>[.exe] ve colab-<hedef-uclusu>[.exe]
Sonra: cd ui && npx tauri build --config src-tauri/tauri.bundle.conf.json
"""
from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / "ui"
WORK = ROOT / "build-engine"
OUT = UI / "src-tauri" / "binaries"

ENTRY = '''\
import sys
from studio.cli import main

if __name__ == "__main__":
    sys.exit(main())
'''

COLAB_ENTRY = '''import sys
from colab_cli.cli import main

if __name__ == "__main__":
    sys.exit(main())
'''


def run(cmd: list[str], cwd: Path) -> None:
    print(">", " ".join(str(c) for c in cmd), flush=True)
    subprocess.run(cmd, cwd=cwd, check=True)


def target_triple() -> str:
    out = subprocess.run(["rustc", "-vV"], capture_output=True, text=True, check=True).stdout
    m = re.search(r"^host:\s*(\S+)", out, re.MULTILINE)
    if not m:
        raise SystemExit("rustc -vV ciktisinda 'host' satiri yok")
    return m.group(1)


def main() -> int:
    src_dir = str(ROOT / "src")
    cur_pp = os.environ.get("PYTHONPATH", "")
    if src_dir not in cur_pp.split(os.pathsep):
        os.environ["PYTHONPATH"] = f"{src_dir}{os.pathsep}{cur_pp}" if cur_pp else src_dir

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--skip-ui", action="store_true", help="arayuzu yeniden derleme (ui/dist kullanilir)")
    a = ap.parse_args()

    npm = shutil.which("npm")
    if not a.skip_ui:
        if not npm:
            raise SystemExit("npm bulunamadi")
        run([npm, "run", "build"], UI)
    dist = UI / "dist"
    if not (dist / "index.html").is_file():
        raise SystemExit(f"derlenmis arayuz yok: {dist}")

    WORK.mkdir(exist_ok=True)
    sep = ";" if sys.platform == "win32" else ":"
    suffix = ".exe" if sys.platform == "win32" else ""
    triple = target_triple()
    OUT.mkdir(parents=True, exist_ok=True)

    def freeze(name: str, entry_code: str, extra: list[str]) -> None:
        entry = WORK / f"{name.replace('-', '_')}_entry.py"
        entry.write_text(entry_code, encoding="utf-8")
        run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--onefile", "--console",
             "--name", name, *extra,
             "--collect-submodules", "keyring.backends",
             "--distpath", str(WORK / "dist"), "--workpath", str(WORK / "work"), "--specpath", str(WORK),
             str(entry)], ROOT)
        final = OUT / f"{name}-{triple}{suffix}"
        shutil.copy2(WORK / "dist" / f"{name}{suffix}", final)
        if sys.platform != "win32":
            final.chmod(final.stat().st_mode | 0o111)
        print(f"hazir: {final} ({final.stat().st_size / 1e6:.1f} MB)")

    freeze("studio-engine", ENTRY, [
        "--paths", str(ROOT / "src"),
        "--collect-data", "studio",                       # manifest.json, blender/*.py, claude/*.md, remote/*
        "--collect-submodules", "studio",
        "--add-data", f"{dist}{sep}studio/ui_dist",       # server.default_ui_dir() burada arar
        # --collect-data .py dosyalarini ALMAZ; sanal makineye gonderilen betikler ve Blender betikleri dosya olarak gerekir.
        "--add-data", f"{ROOT / 'src' / 'studio' / 'remote'}{sep}studio/remote",
        "--add-data", f"{ROOT / 'src' / 'studio' / 'blender'}{sep}studio/blender",
        "--add-data", f"{ROOT / 'src' / 'studio' / 'workflows'}{sep}studio/workflows",
        "--add-data", f"{ROOT / 'src' / 'studio' / 'skills'}{sep}studio/skills",
        "--add-data", f"{ROOT / 'src' / 'studio' / 'assets'}{sep}studio/assets",
    ])
    # Paketlenmis motor kendi verilerini bulabiliyor mu + 100/100 sistem denetiminden geciyor mu?
    run([str(OUT / f"studio-engine-{triple}{suffix}"), "selfcheck", "--need-ui"], ROOT)
    run([str(OUT / f"studio-engine-{triple}{suffix}"), "audit"], ROOT)
    # Colab CLI: motorun yanina `colab(.exe)` olarak kurulur; find_colab_exe() once oraya bakar,
    # boylece kullanicinin ayrica bir sey kurmasi gerekmez.
    freeze("colab", COLAB_ENTRY, [
        "--collect-all", "colab_cli",
        "--collect-all", "jupyter_kernel_client",
        "--copy-metadata", "google-colab-cli",
        "--collect-data", "nbformat",
        "--collect-data", "jsonschema",
        "--collect-data", "jsonschema_specifications",
    ])
    return 0


if __name__ == "__main__":
    sys.exit(main())
