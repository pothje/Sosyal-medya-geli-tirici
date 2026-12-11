#!/usr/bin/env bash
# Colab Video Studio — macOS (.app + .dmg) tek komutluk derleyici
# Kullanim:
#   bash tools/build_mac.sh
#   bash tools/build_mac.sh --skip-tests
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

SKIP_TESTS=0
SKIP_UI=0
INSTALL_APP=0
for arg in "$@"; do
  case "$arg" in
    --skip-tests) SKIP_TESTS=1 ;;
    --skip-ui) SKIP_UI=1 ;;
    --install-app) INSTALL_APP=1 ;;
  esac
done

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "HATA: Bu betik yalniz macOS uzerinde calisir (su an: $(uname -s))." >&2
  exit 1
fi

need_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "EKSIK ARAC: '$1' bulunamadi. Kurulum: $2" >&2
    exit 1
  fi
}

# Homebrew rustup (keg-only), rustup.rs, Homebrew ve uv varsayilan PATH'e ekle
for p in /opt/homebrew/opt/rustup/bin /usr/local/opt/rustup/bin "$HOME/.cargo/bin" /opt/homebrew/bin /usr/local/bin "$HOME/.local/bin"; do
  if [[ -d "$p" && ":$PATH:" != *":$p:"* ]]; then
    export PATH="$p:$PATH"
  fi
done

echo "==> 1/6 On kontroller (macOS $(uname -m))"
xcode-select -p >/dev/null 2>&1 || { echo "EKSIK: Xcode Command Line Tools -> xcode-select --install" >&2; exit 1; }
need_cmd rustc "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
if [[ "$SKIP_UI" -eq 0 || ! -f "$ROOT/ui/dist/index.html" ]]; then
  need_cmd npm "brew install node"
fi

PY_BIN=""
if command -v uv >/dev/null 2>&1; then
  echo "==> 2/6 Python .venv hazirlaniyor (uv)"
  [[ -d ".venv" ]] || uv venv .venv --python 3.12
  uv pip install --python .venv/bin/python -e ".[dev,desktop]"
  PY_BIN="$ROOT/.venv/bin/python"
else
  need_cmd python3 "brew install python@3.12"
  echo "==> 2/6 Python .venv hazirlaniyor (python3)"
  [[ -d ".venv" ]] || python3 -m venv .venv
  .venv/bin/python -m pip install --upgrade pip
  .venv/bin/python -m pip install -e ".[dev,desktop]"
  PY_BIN="$ROOT/.venv/bin/python"
fi
export PYTHONPATH="$ROOT/src${PYTHONPATH:+:$PYTHONPATH}"

if [[ "$SKIP_UI" -eq 1 && -f "$ROOT/ui/dist/index.html" ]]; then
  echo "==> 3/6 Onceden derlenmis React arayuzu kullaniliyor (ui/dist)"
else
  echo "==> 3/6 React arayuzu kuruluyor ve derleniyor"
  (cd "$ROOT/ui" && npm install && npm run build)
fi

if [[ "$SKIP_TESTS" -eq 0 ]]; then
  echo "==> 4/6 Python test paketi calistiriliyor"
  "$PY_BIN" -m pytest -q
else
  echo "==> 4/6 Testler atlandi (--skip-tests)"
fi

echo "==> 5/6 Python motoru + Colab CLI paketleniyor (PyInstaller)"
"$PY_BIN" "$ROOT/tools/build_engine.py" --skip-ui

echo "==> 6/6 Tauri macOS (.app + .dmg) derleniyor"
# iCloud Desktop altinda codesign xattr detritus hatasi vermemesi icin Tauri hedefi /tmp altinda derlenir.
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-/tmp/colab-video-studio-tauri-target}"
xattr -cr "$ROOT/ui/src-tauri/icons" "$ROOT/ui/src-tauri/binaries" 2>/dev/null || true
if command -v npx >/dev/null 2>&1 && [[ -d "$ROOT/ui/node_modules/@tauri-apps/cli" ]]; then
  (cd "$ROOT/ui" && npx tauri build --config src-tauri/tauri.bundle.conf.json)
elif command -v cargo-tauri >/dev/null 2>&1; then
  (cd "$ROOT/ui" && cargo tauri build --config src-tauri/tauri.bundle.conf.json)
else
  need_cmd npm "brew install node"
  (cd "$ROOT/ui" && npm install && npx tauri build --config src-tauri/tauri.bundle.conf.json)
fi

mkdir -p "$ROOT/dist" "$ROOT/ui/src-tauri/target/release/bundle/macos" "$ROOT/ui/src-tauri/target/release/bundle/dmg"
DMG_FOUND=$(find "$CARGO_TARGET_DIR/release/bundle/dmg" -maxdepth 1 -name "*.dmg" | head -n 1 || true)
if [[ -n "$DMG_FOUND" && -f "$DMG_FOUND" ]]; then
  cp -f "$DMG_FOUND" "$ROOT/ui/src-tauri/target/release/bundle/dmg/$(basename "$DMG_FOUND")"
fi
APP_SRC="$CARGO_TARGET_DIR/release/bundle/macos/Colab Video Studio.app"
APP_FOUND="$ROOT/ui/src-tauri/target/release/bundle/macos/Colab Video Studio.app"
if [[ -d "$APP_SRC" ]]; then
  rm -rf "$APP_FOUND"
  cp -R "$APP_SRC" "$APP_FOUND"
fi

if [[ -d "$APP_FOUND" ]]; then
  xattr -cr "$APP_FOUND" || true
  if [[ "$INSTALL_APP" -eq 1 ]]; then
    echo "==> Uygulama /Applications klasorune kopyalaniyor..."
    rm -rf "/Applications/Colab Video Studio.app"
    cp -R "$APP_FOUND" "/Applications/Colab Video Studio.app"
    xattr -cr "/Applications/Colab Video Studio.app" || true
  fi
fi

echo ""
echo "================================================================"
echo "DERLEME TAMAMLANDI!"
if [[ -n "$DMG_FOUND" && -f "$DMG_FOUND" ]]; then
  cp -f "$DMG_FOUND" "$ROOT/dist/$(basename "$DMG_FOUND")"
  echo "DMG : $ROOT/dist/$(basename "$DMG_FOUND")"
fi
if [[ -d "$APP_FOUND" ]]; then
  echo "APP : $APP_FOUND"
fi
echo ""
echo "Ilk acilista kendinden imzali uygulama uyarisi cikarsa:"
echo '  xattr -cr "/Applications/Colab Video Studio.app"'
echo "================================================================"
