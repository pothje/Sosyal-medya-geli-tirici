"""Assemble a complete, turnkey macOS transfer & build package inside Desktop/soner.

Creates C:/Users/musta/Desktop/soner containing:
  1. Colab Video Studio/               -> Ready Mac workspace (_library w/ 70 assets + villalush_ilk_deneme + custom_puzzle_yasam)
  2. colab-video-studio-mac/           -> Clean source + pre-built ui/dist (LF line endings, zero Windows build artifacts)
  3. colab-video-studio.bundle         -> Full Git bundle (commit history)
  4. Colab_Video_Studio_Mac_Kurulum.zip-> Unix-permission-preserving (0755) archive containing:
       - Colab Video Studio (Hizli Baslat).app  (instant zero-Rust macOS .app bundle with official .icns icon)
       - 1_Mac_Kur_ve_DMG_Derle.command         (1-click workspace sync + native Tauri .app/.dmg compiler)
       - 2_Derlemesiz_Hemen_Calistir.command    (instant Python + prebuilt UI launcher)
       - colab-video-studio-mac/                (full source + prebuilt ui/dist)
  5. Loose copies of 1_Mac_Kur_ve_DMG_Derle.command, 2_Derlemesiz_Hemen_Calistir.command, and BENI_OKU_MAC_KURULUM.txt
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
WS_SRC = Path(r"C:\Users\musta\Documents\Colab Video Studio")
SONER_DIR = Path(r"C:\Users\musta\Desktop\soner")

TEXT_EXTS = {
    ".py", ".sh", ".command", ".md", ".txt", ".json", ".toml", ".plist",
    ".rs", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".css", ".html", ".svg", ".yml", ".yaml",
}

SKIP_REPO_DIRS = {
    ".git", ".venv", "__pycache__", ".pytest_cache", ".mypy_cache",
    "build-engine", "node_modules", "target",
}

WORKSPACE_INCLUDE = (
    "_library",
    "villalush_ilk_deneme",
    "custom_puzzle_yasam",
)

INFO_PLIST = """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDisplayName</key>
    <string>Colab Video Studio</string>
    <key>CFBundleExecutable</key>
    <string>launcher</string>
    <key>CFBundleIconFile</key>
    <string>icon.icns</string>
    <key>CFBundleIdentifier</key>
    <string>studio.colabvideo.portable</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>Colab Video Studio</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>0.1.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>LSMinimumSystemVersion</key>
    <string>11.0</string>
    <key>NSHighResolutionCapable</key>
    <true/>
</dict>
</plist>
"""

CMD_BUILD_MAC = """#!/usr/bin/env bash
# Colab Video Studio — Mac Tek-Tik Veri Kurulumu + Yerel .app / .dmg Derleyici
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE"

echo "================================================================"
echo "  Colab Video Studio — macOS Kurulum & Yerel Uygulama Derleyici"
echo "================================================================"

# 1) Karantina bayraklarini temizle
xattr -cr "$HERE" 2>/dev/null || true

# 2) Kutuphane (70 varlik / 30 VillaLush urunu) ve projeleri ~/Documents/Colab Video Studio icine aktar
DEST_WS="$HOME/Documents/Colab Video Studio"
SRC_WS=""
if [[ -d "$HERE/Colab Video Studio" ]]; then
  SRC_WS="$HERE/Colab Video Studio"
elif [[ -d "$HERE/../Colab Video Studio" ]]; then
  SRC_WS="$(cd "$HERE/../Colab Video Studio" && pwd)"
fi

if [[ -n "$SRC_WS" ]]; then
  echo "==> Calisma alani ve VillaLush kutuphanesi aktariliyor: $DEST_WS"
  mkdir -p "$DEST_WS"
  rsync -a "$SRC_WS/" "$DEST_WS/"
  rm -f "$DEST_WS/_library/.index.sqlite" "$DEST_WS/_library/.index.sqlite-wal" "$DEST_WS/_library/.index.sqlite-shm" 2>/dev/null || true
  echo "    Aktarim tamamlandi."
fi

# 3) PATH zenginlestir (Apple Silicon Homebrew / Intel Homebrew / rustup / uv)
for p in /opt/homebrew/opt/rustup/bin /usr/local/opt/rustup/bin "$HOME/.cargo/bin" /opt/homebrew/bin /usr/local/bin "$HOME/.local/bin"; do
  if [[ -d "$p" && ":$PATH:" != *":$p:"* ]]; then
    export PATH="$p:$PATH"
  fi
done

# 4) Derleme araclari kontrolu ve eksikse otomatik kurulum yardimi
if ! xcode-select -p >/dev/null 2>&1; then
  echo "==> Xcode Command Line Tools gerekli. Kurulum penceresi aciliyor..."
  xcode-select --install || true
  echo "Kurulum tamamlandiktan sonra bu dosyaya tekrar cift tiklayin."
  read -r -p "Kapatmak icin Enter'a basin..."
  exit 1
fi

if ! command -v brew >/dev/null 2>&1; then
  if ! command -v python3 >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    echo "EKSIK: Homebrew (https://brew.sh) uzerinden node ve python@3.12 kurulmalidir:"
    echo '  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
    echo "  brew install node python@3.12 uv"
    read -r -p "Kapatmak icin Enter'a basin..."
    exit 1
  fi
else
  command -v npm >/dev/null 2>&1 || brew install node
  command -v uv >/dev/null 2>&1 || brew install uv || true
fi

if ! command -v rustc >/dev/null 2>&1; then
  echo "==> Rust derleyicisi (Tauri icin) kuruluyor..."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
  export PATH="$HOME/.cargo/bin:$PATH"
fi

# 5) Kaynak dizinini bul ve .app + .dmg derle
SRC_REPO="$HERE/colab-video-studio-mac"
if [[ ! -d "$SRC_REPO" && -f "$HERE/Colab_Video_Studio_Mac_Kurulum.zip" ]]; then
  echo "==> Kaynak arsivi aciliyor..."
  ditto -x -k "$HERE/Colab_Video_Studio_Mac_Kurulum.zip" "$HERE"
fi

cd "$SRC_REPO"
chmod +x tools/build_mac.sh
bash tools/build_mac.sh --skip-tests --skip-ui --install-app

DMG_OUT=$(find "$SRC_REPO/dist" -maxdepth 1 -name "*.dmg" | head -n 1 || true)
if [[ -n "$DMG_OUT" && -f "$DMG_OUT" ]]; then
  cp -f "$DMG_OUT" "$HERE/$(basename "$DMG_OUT")"
  echo "==> DMG hazir: $HERE/$(basename "$DMG_OUT")"
fi

echo ""
echo "================================================================"
echo "  TAMAMLANDI! '/Applications/Colab Video Studio.app' kuruldu."
echo "  Uygulama simdi baslatiliyor..."
echo "================================================================"
open "/Applications/Colab Video Studio.app" || true
"""

CMD_INSTANT_RUN = """#!/usr/bin/env bash
# Colab Video Studio — Derleme Gerektirmeyen Hizli Baslatici (Sadece Python 3 yeterli)
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
for p in /opt/homebrew/bin /usr/local/bin "$HOME/.local/bin"; do
  if [[ -d "$p" && ":$PATH:" != *":$p:"* ]]; then
    export PATH="$p:$PATH"
  fi
done

DEST_WS="$HOME/Documents/Colab Video Studio"
for cand in "$HERE/Colab Video Studio" "$HERE/../Colab Video Studio" "$HERE/../../../Colab Video Studio" "$HERE/../../../../Colab Video Studio"; do
  if [[ -d "$cand" ]]; then
    SRC_WS="$(cd "$cand" && pwd)"
    if [[ ! -d "$DEST_WS/_library" ]]; then
      echo "==> Ilk acilis: VillaLush kutuphanesi ve projeler ~/Documents/Colab Video Studio klasorune kopyalaniyor..."
      mkdir -p "$DEST_WS"
      rsync -a "$SRC_WS/" "$DEST_WS/"
      rm -f "$DEST_WS/_library/.index.sqlite" "$DEST_WS/_library/.index.sqlite-wal" "$DEST_WS/_library/.index.sqlite-shm" 2>/dev/null || true
    fi
    break
  fi
done

SRC_REPO=""
for rc in "$HERE/colab-video-studio-mac" "$HERE/../Resources/colab-video-studio-mac" "$HERE/../../../colab-video-studio-mac"; do
  if [[ -d "$rc/src/studio" ]]; then
    SRC_REPO="$(cd "$rc" && pwd)"
    break
  fi
done

if [[ -z "$SRC_REPO" ]]; then
  echo "HATA: colab-video-studio-mac klasoru bulunamadi." >&2
  exit 1
fi

STUDIO_HOME="$HOME/.colab-video-studio"
VENV_DIR="$STUDIO_HOME/mac-venv"
mkdir -p "$STUDIO_HOME" "$DEST_WS"

if [[ ! -x "$VENV_DIR/bin/python" ]]; then
  echo "==> Ilk acilis Python ortami hazirlaniyor (~15 sn)..."
  if command -v uv >/dev/null 2>&1; then
    uv venv "$VENV_DIR" --python 3.12 || uv venv "$VENV_DIR"
    uv pip install --python "$VENV_DIR/bin/python" -e "$SRC_REPO"
  else
    PY_SYS="$(command -v python3.13 || command -v python3.12 || command -v python3)"
    "$PY_SYS" -m venv "$VENV_DIR"
    "$VENV_DIR/bin/python" -m pip install --upgrade pip -q
    "$VENV_DIR/bin/python" -m pip install -e "$SRC_REPO"
  fi
fi

PORT=$("$VENV_DIR/bin/python" -c "import socket; s=socket.socket(); s.bind(('127.0.0.1',0)); print(s.getsockname()[1]); s.close()")
URL="http://127.0.0.1:$PORT"

echo "==> Colab Video Studio baslatiliyor: $URL"
"$VENV_DIR/bin/python" -m studio.cli serve --workspace "$DEST_WS" --port "$PORT" --ui "$SRC_REPO/ui/dist" >"$STUDIO_HOME/mac-instant.log" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true' EXIT INT TERM

for _ in {1..60}; do
  if curl -fsS "$URL/api/projects" >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done

if [[ -d "/Applications/Google Chrome.app" ]]; then
  open -na "Google Chrome" --args --app="$URL"
elif [[ -d "/Applications/Brave Browser.app" ]]; then
  open -na "Brave Browser" --args --app="$URL"
elif [[ -d "/Applications/Microsoft Edge.app" ]]; then
  open -na "Microsoft Edge" --args --app="$URL"
else
  open "$URL"
fi

echo "Colab Video Studio calisiyor ($URL). Durdurmak icin bu pencereyi kapatabilir veya Ctrl+C basabilirsiniz."
wait "$PID"
"""

README_TR = """========================================================================
  COLAB VIDEO STUDIO — MAC TASIMA & KURULUM PAKETI (SONER)
========================================================================

Bu klasorde hem tum VillaLush Studio varlik kutuphanesi (70 varlik / 30 urun)
ve 'villalush_ilk_deneme' projesi, hem de macOS kurulum araclari hazirdir.

------------------------------------------------------------------------
KLASOR ICERIGI
------------------------------------------------------------------------
1. Colab_Video_Studio_Mac_Kurulum.zip  (ONERILEN — Mac izinlerini korur!)
   USB (ExFAT/FAT32), Google Drive veya AirDrop ile tasirken Mac calistirma
   izinlerinin (+x) kaybolmamasi icin Mac'e gectiginizde once bu ZIP'e cift
   tiklayip ayni klasore cikarin.

2. Colab Video Studio/
   Kisisel projeleriniz ve 70 varliklik _library kutuphaneniz:
   - _library/             (30 VillaLush puzzle + 13 karakter + 11 oda + proplar)
   - villalush_ilk_deneme/ (14 A100 fotograf + 6 LTX-2.5 video + 4 sahne)
   - custom_puzzle_yasam/  (10 yasam alani sahnesi)
   (Kurulum betikleri bu klasoru otomatik olarak Mac'te
    ~/Documents/Colab Video Studio konumuna kopyalar.)

3. 1_Mac_Kur_ve_DMG_Derle.command
   Mac'te tam bagimsiz masaustu uygulamasi (/Applications/Colab Video Studio.app)
   ve kurulum imaji (.dmg) uretir, verileri ~/Documents/Colab Video Studio
   altina yerlestirir ve uygulamayi baslatir.

4. Colab Video Studio (Hizli Baslat).app  &  2_Derlemesiz_Hemen_Calistir.command
   Xcode veya Rust kurmadan yalnizca Python 3 ile 15 saniyede aninda calistirir!

5. colab-video-studio.bundle
   Tam Git gecmisi (gelistirici yedegi).

------------------------------------------------------------------------
MAC'TE 2 DAKIKADA BASLANGIC ADIMLARI
------------------------------------------------------------------------
Adim 1: 'soner' klasorunu Mac masaustune kopyalayin.
Adim 2: 'Colab_Video_Studio_Mac_Kurulum.zip' dosyasina cift tiklayip cikarin.
Adim 3:
  - Hemen kullanmak icin: Cikan 'Colab Video Studio (Hizli Baslat)' uygulamasina
    (veya '2_Derlemesiz_Hemen_Calistir.command' dosyasina) Sag Tik -> Ac deyin.
  - Kalici /Applications uygulamasi ve .dmg uretmek icin:
    '1_Mac_Kur_ve_DMG_Derle.command' dosyasina Sag Tik -> Ac deyin.

Ilk acilista macOS Gatekeeper uyarisi cikarsa Terminal'de su komutu calistirin:
  xattr -cr ~/Desktop/soner
========================================================================
"""


def write_lf(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.replace("\r\n", "\n").encode("utf-8"))


def copy_clean_repo(src_repo: Path, dst_repo: Path) -> None:
    if dst_repo.exists():
        shutil.rmtree(dst_repo)
    for root, dirs, files in os.walk(src_repo):
        rel_root = Path(root).relative_to(src_repo)
        # Filter directories in place
        dirs[:] = [
            d for d in dirs
            if d not in SKIP_REPO_DIRS
            and not (rel_root == Path(".") and d == "dist")
            and not (rel_root == Path("ui/src-tauri") and d == "binaries")
        ]
        target_dir = dst_repo / rel_root
        target_dir.mkdir(parents=True, exist_ok=True)
        for fname in files:
            if fname.endswith((".pyc", ".pyo", ".exe", ".msi", ".nsis")):
                continue
            sp = Path(root) / fname
            dp = target_dir / fname
            if sp.suffix.lower() in TEXT_EXTS:
                raw = sp.read_bytes()
                if b"\x00" not in raw:
                    dp.write_bytes(raw.replace(b"\r\n", b"\n"))
                    continue
            shutil.copy2(sp, dp)
    # Ensure empty ui/src-tauri/binaries directory exists for build_engine.py on Mac
    (dst_repo / "ui" / "src-tauri" / "binaries").mkdir(parents=True, exist_ok=True)


def copy_workspace_subset(src_ws: Path, dst_ws: Path) -> None:
    if dst_ws.exists():
        shutil.rmtree(dst_ws)
    dst_ws.mkdir(parents=True, exist_ok=True)
    for sub in WORKSPACE_INCLUDE:
        s = src_ws / sub
        if not s.is_dir():
            continue
        d = dst_ws / sub
        shutil.copytree(
            s,
            d,
            ignore=shutil.ignore_patterns(
                "__pycache__", ".DS_Store", "*.sqlite-wal", "*.sqlite-shm", ".cache", ".studio.lock", "logs"
            ),
        )
    # Remove SQLite index cache so Mac regenerates a fresh native index on first launch
    idx = dst_ws / "_library" / ".index.sqlite"
    if idx.is_file():
        idx.unlink()


def add_bytes_to_zip(zf: zipfile.ZipFile, arcname: str, data: bytes, executable: bool = False) -> None:
    zi = zipfile.ZipInfo(arcname, date_time=time.localtime()[:6])
    zi.create_system = 3  # Unix! Preserves POSIX permissions on macOS extraction
    zi.compress_type = zipfile.ZIP_DEFLATED
    mode = 0o100755 if executable else 0o100644
    zi.external_attr = (mode & 0xFFFF) << 16
    zf.writestr(zi, data)


def add_tree_to_zip(zf: zipfile.ZipFile, base_dir: Path, arc_prefix: str) -> None:
    for root, dirs, files in os.walk(base_dir):
        dirs.sort()
        files.sort()
        rel_root = Path(root).relative_to(base_dir)
        for fname in files:
            fpath = Path(root) / fname
            arc = f"{arc_prefix}/{(rel_root / fname).as_posix()}" if rel_root != Path(".") else f"{arc_prefix}/{fname}"
            is_exec = fpath.suffix.lower() in (".sh", ".command") or fpath.parent.name == "MacOS"
            add_bytes_to_zip(zf, arc, fpath.read_bytes(), executable=is_exec)


def main() -> None:
    ui_dist = REPO_ROOT / "ui" / "dist" / "index.html"
    if not ui_dist.is_file():
        raise SystemExit("HATA: ui/dist/index.html bulunamadi! Once npm run build calistirin.")

    if SONER_DIR.exists():
        shutil.rmtree(SONER_DIR)
    SONER_DIR.mkdir(parents=True, exist_ok=True)

    print("1/5 Temiz macOS kaynak agaci hazirlaniyor (ui/dist dahil)...")
    mac_repo = SONER_DIR / "colab-video-studio-mac"
    copy_clean_repo(REPO_ROOT, mac_repo)

    print("2/5 Git bundle olusturuluyor...")
    bundle_path = SONER_DIR / "colab-video-studio.bundle"
    subprocess.run(["git", "bundle", "create", str(bundle_path), "--all"], cwd=REPO_ROOT, check=True)

    print("3/5 Mac baslatici betikleri ve tasinabilir .app paketi yaziliyor...")
    write_lf(SONER_DIR / "1_Mac_Kur_ve_DMG_Derle.command", CMD_BUILD_MAC)
    write_lf(SONER_DIR / "2_Derlemesiz_Hemen_Calistir.command", CMD_INSTANT_RUN)
    write_lf(SONER_DIR / "BENI_OKU_MAC_KURULUM.txt", README_TR)

    # Build real macOS .app bundle structure inside staging for the Unix-permission ZIP
    app_stage = SONER_DIR / "_app_stage" / "Colab Video Studio (Hizli Baslat).app"
    (app_stage / "Contents" / "MacOS").mkdir(parents=True, exist_ok=True)
    (app_stage / "Contents" / "Resources").mkdir(parents=True, exist_ok=True)
    write_lf(app_stage / "Contents" / "Info.plist", INFO_PLIST)
    write_lf(app_stage / "Contents" / "MacOS" / "launcher", CMD_INSTANT_RUN)
    icns_src = REPO_ROOT / "ui" / "src-tauri" / "icons" / "icon.icns"
    if icns_src.is_file():
        shutil.copy2(icns_src, app_stage / "Contents" / "Resources" / "icon.icns")

    print("4/5 POSIX (+x) izinlerini koruyan Colab_Video_Studio_Mac_Kurulum.zip olusturuluyor...")
    zip_path = SONER_DIR / "Colab_Video_Studio_Mac_Kurulum.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        add_bytes_to_zip(zf, "1_Mac_Kur_ve_DMG_Derle.command", CMD_BUILD_MAC.replace("\r\n", "\n").encode("utf-8"), executable=True)
        add_bytes_to_zip(zf, "2_Derlemesiz_Hemen_Calistir.command", CMD_INSTANT_RUN.replace("\r\n", "\n").encode("utf-8"), executable=True)
        add_bytes_to_zip(zf, "BENI_OKU_MAC_KURULUM.txt", README_TR.replace("\r\n", "\n").encode("utf-8"), executable=False)
        add_tree_to_zip(zf, app_stage, "Colab Video Studio (Hizli Baslat).app")
        add_tree_to_zip(zf, mac_repo, "colab-video-studio-mac")

    # Also move the .app folder directly to SONER_DIR root and remove _app_stage
    shutil.move(str(app_stage), str(SONER_DIR / "Colab Video Studio (Hizli Baslat).app"))
    shutil.rmtree(SONER_DIR / "_app_stage")

    print("5/5 VillaLush kutuphanesi (70 varlik) ve projeler kopyalaniyor...")
    copy_workspace_subset(WS_SRC, SONER_DIR / "Colab Video Studio")

    total_mb = sum(f.stat().st_size for f in SONER_DIR.rglob("*") if f.is_file()) / (1024 * 1024)
    print(f"\nTAMAMLANDI! Konum: {SONER_DIR} (Toplam: {total_mb:.1f} MB)")
    for item in sorted(SONER_DIR.iterdir()):
        sz = (
            sum(f.stat().st_size for f in item.rglob("*") if f.is_file())
            if item.is_dir()
            else item.stat().st_size
        ) / (1024 * 1024)
        print(f"  - {item.name:44s} {sz:7.1f} MB")


if __name__ == "__main__":
    main()
