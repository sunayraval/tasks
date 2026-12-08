#!/usr/bin/env bash
set -euo pipefail

KITE_ORIGIN="${1:-https://kite.sunayraval.com}"
KITE_TOKEN="${2:-}"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="/Applications/KiteWidget.app"
if [ ! -w "/Applications" ]; then
  APP_DIR="$HOME/Applications/KiteWidget.app"
fi

CONTENTS_DIR="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RES_DIR="$CONTENTS_DIR/Resources"

echo "🔨 Compiling native Apple Silicon KiteWidget.app..."
mkdir -p "$MACOS_DIR" "$RES_DIR"

swiftc -O \
  -framework Cocoa \
  -framework WebKit \
  "$SCRIPT_DIR/KiteWidget.swift" \
  -o "$MACOS_DIR/KiteWidget"

cat > "$CONTENTS_DIR/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>KiteWidget</string>
  <key>CFBundleIdentifier</key>
  <string>com.sunayraval.kite.widget</string>
  <key>CFBundleName</key>
  <string>KiteWidget</string>
  <key>CFBundleDisplayName</key>
  <string>Kite Widget</string>
  <key>CFBundleVersion</key>
  <string>1.0.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
EOF

cat > "$RES_DIR/config.json" <<EOF
{
  "origin": "${KITE_ORIGIN%/}",
  "token": "${KITE_TOKEN}"
}
EOF

# Stop Übersicht if running so you don't waste battery running two widget engines
killall "Übersicht" 2>/dev/null || true
killall "KiteWidget" 2>/dev/null || true

open "$APP_DIR"

echo "✅ Built & launched: $APP_DIR"
echo "   • Look in your top-right macOS Menu Bar for '✦ Kite'!"
echo "   • Click it to switch between 'Pin to Desktop' and 'Float Above All Apps (HUD)'."
