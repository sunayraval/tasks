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
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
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
  <key>CFBundleURLTypes</key>
  <array>
    <dict>
      <key>CFBundleURLName</key>
      <string>com.sunayraval.kite.widget</string>
      <key>CFBundleURLSchemes</key>
      <array>
        <string>kitewidget</string>
      </array>
    </dict>
  </array>
</dict>
</plist>
EOF

cat > "$RES_DIR/config.json" <<EOF
{
  "origin": "${KITE_ORIGIN%/}",
  "token": "${KITE_TOKEN}"
}
EOF

# Generate crisp native Kite AppIcon.icns for /Applications & Spotlight
ICON_TMP="$(mktemp -d)"
ICONSET_DIR="$ICON_TMP/AppIcon.iconset"
mkdir -p "$ICONSET_DIR"
swift - "$ICONSET_DIR/icon_512x512@2x.png" <<'SWIFTICON'
import Cocoa
let outPath = CommandLine.arguments[1]
let size = NSSize(width: 1024, height: 1024)
let img = NSImage(size: size)
img.lockFocus()
let rect = NSRect(origin: .zero, size: size)
let bg = NSBezierPath(roundedRect: rect.insetBy(dx: 70, dy: 70), xRadius: 210, yRadius: 210)
let grad = NSGradient(colors: [
    NSColor(red: 0.05, green: 0.07, blue: 0.12, alpha: 1.0),
    NSColor(red: 0.09, green: 0.13, blue: 0.22, alpha: 1.0)
])!
grad.draw(in: bg, angle: -45)
NSColor(white: 1.0, alpha: 0.14).setStroke()
bg.lineWidth = 10
bg.stroke()

let kite = NSBezierPath()
kite.move(to: NSPoint(x: 560, y: 810))
kite.line(to: NSPoint(x: 780, y: 560))
kite.line(to: NSPoint(x: 470, y: 310))
kite.line(to: NSPoint(x: 280, y: 580))
kite.close()
let kiteGrad = NSGradient(colors: [
    NSColor(red: 0.22, green: 0.74, blue: 0.97, alpha: 1.0),
    NSColor(red: 0.20, green: 0.83, blue: 0.60, alpha: 1.0)
])!
kiteGrad.draw(in: kite, angle: -35)
NSColor.white.withAlphaComponent(0.9).setStroke()
kite.lineWidth = 18
kite.lineJoinStyle = .round
kite.stroke()

let spar = NSBezierPath()
spar.move(to: NSPoint(x: 560, y: 810))
spar.line(to: NSPoint(x: 470, y: 310))
spar.move(to: NSPoint(x: 280, y: 580))
spar.line(to: NSPoint(x: 780, y: 560))
NSColor.white.withAlphaComponent(0.45).setStroke()
spar.lineWidth = 10
spar.stroke()

let tail = NSBezierPath()
tail.move(to: NSPoint(x: 470, y: 310))
tail.curve(to: NSPoint(x: 235, y: 175), controlPoint1: NSPoint(x: 430, y: 205), controlPoint2: NSPoint(x: 325, y: 265))
NSColor(red: 0.56, green: 0.86, blue: 0.99, alpha: 0.95).setStroke()
tail.lineWidth = 20
tail.lineCapStyle = .round
tail.stroke()

img.unlockFocus()
if let tiff = img.tiffRepresentation,
   let rep = NSBitmapImageRep(data: tiff),
   let png = rep.representation(using: .png, properties: [:]) {
    try? png.write(to: URL(fileURLWithPath: outPath))
}
SWIFTICON

for sz in 16 32 128 256 512; do
  sips -z $sz $sz "$ICONSET_DIR/icon_512x512@2x.png" --out "$ICONSET_DIR/icon_${sz}x${sz}.png" >/dev/null 2>&1 || true
done
cp "$ICONSET_DIR/icon_32x32.png" "$ICONSET_DIR/icon_16x16@2x.png" 2>/dev/null || true
cp "$ICONSET_DIR/icon_256x256.png" "$ICONSET_DIR/icon_128x128@2x.png" 2>/dev/null || true
cp "$ICONSET_DIR/icon_512x512.png" "$ICONSET_DIR/icon_256x256@2x.png" 2>/dev/null || true
iconutil -c icns "$ICONSET_DIR" -o "$RES_DIR/AppIcon.icns" 2>/dev/null || true
rm -rf "$ICON_TMP"

# Stop Übersicht if running so you don't waste battery running two widget engines
killall "Übersicht" 2>/dev/null || true
killall "KiteWidget" 2>/dev/null || true

open "$APP_DIR"

echo "✅ Built & launched: $APP_DIR"
echo "   • Look in your top-right macOS Menu Bar for '✦ Kite'!"
echo "   • Click it to switch between 'Pin to Desktop' and 'Float Above All Apps (HUD)'."
