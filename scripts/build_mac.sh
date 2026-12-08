#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> Generating assets/logo.icns from assets/logo.png..."
ICONSET_DIR="$(mktemp -d)/TreasuryRadar.iconset"
mkdir -p "$ICONSET_DIR"
sips -z 16 16     assets/logo.png --out "$ICONSET_DIR/icon_16x16.png" >/dev/null
sips -z 32 32     assets/logo.png --out "$ICONSET_DIR/icon_16x16@2x.png" >/dev/null
sips -z 32 32     assets/logo.png --out "$ICONSET_DIR/icon_32x32.png" >/dev/null
sips -z 64 64     assets/logo.png --out "$ICONSET_DIR/icon_32x32@2x.png" >/dev/null
sips -z 128 128   assets/logo.png --out "$ICONSET_DIR/icon_128x128.png" >/dev/null
sips -z 256 256   assets/logo.png --out "$ICONSET_DIR/icon_128x128@2x.png" >/dev/null
sips -z 256 256   assets/logo.png --out "$ICONSET_DIR/icon_256x256.png" >/dev/null
sips -z 512 512   assets/logo.png --out "$ICONSET_DIR/icon_256x256@2x.png" >/dev/null
sips -z 512 512   assets/logo.png --out "$ICONSET_DIR/icon_512x512.png" >/dev/null
sips -z 1024 1024 assets/logo.png --out "$ICONSET_DIR/icon_512x512@2x.png" >/dev/null
iconutil -c icns "$ICONSET_DIR" -o assets/logo.icns

echo "==> Building TreasuryRadar.app with PyInstaller..."
pyinstaller --clean --noconfirm TreasuryRadar.spec

echo "==> Ad-hoc signing TreasuryRadar.app..."
codesign --force --deep --sign - dist/TreasuryRadar.app

echo "==> Packaging DMG..."
ARCH="$(uname -m)"
DMG_NAME="TreasuryRadar-macOS-${ARCH}.dmg"
STAGE_DIR="$(mktemp -d)"
cp -R dist/TreasuryRadar.app "$STAGE_DIR/"
ln -s /Applications "$STAGE_DIR/Applications"
rm -f "dist/${DMG_NAME}"
hdiutil create -volname "TreasuryRadar" -srcfolder "$STAGE_DIR" -ov -format UDZO "dist/${DMG_NAME}"

echo "==> Done: dist/${DMG_NAME}"
