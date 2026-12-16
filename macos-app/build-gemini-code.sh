#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="/Applications/Gemini Code.app"
if [ ! -w "/Applications" ]; then
  APP_DIR="$HOME/Applications/Gemini Code.app"
fi

CONTENTS_DIR="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RES_DIR="$CONTENTS_DIR/Resources"

echo "🔨 Compiling native macOS app: Gemini Code.app..."
mkdir -p "$MACOS_DIR" "$RES_DIR"

swiftc -O \
  -parse-as-library \
  -framework Cocoa \
  -framework SwiftUI \
  -framework UniformTypeIdentifiers \
  "$SCRIPT_DIR/GeminiCode.swift" \
  -o "$MACOS_DIR/GeminiCode"

cat > "$CONTENTS_DIR/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>GeminiCode</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>com.sunayraval.geminicode</string>
  <key>CFBundleName</key>
  <string>Gemini Code</string>
  <key>CFBundleDisplayName</key>
  <string>Gemini Code</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleVersion</key>
  <string>1.0.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
EOF

# Generate crisp Retina AppIcon.icns (Obsidian Squircle + Gemini Spark + Code Prompt)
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
let card = NSBezierPath(roundedRect: rect.insetBy(dx: 74, dy: 74), xRadius: 210, yRadius: 210)
let bgGrad = NSGradient(colors: [
    NSColor(red: 0.04, green: 0.05, blue: 0.09, alpha: 1.0),
    NSColor(red: 0.08, green: 0.10, blue: 0.17, alpha: 1.0)
])!
bgGrad.draw(in: card, angle: -55)

NSColor(white: 1.0, alpha: 0.15).setStroke()
card.lineWidth = 10
card.stroke()

// Subtle radial aura
let auraRect = NSRect(x: 240, y: 260, width: 540, height: 540)
let aura = NSBezierPath(ovalIn: auraRect)
let auraGrad = NSGradient(colors: [
    NSColor(red: 0.28, green: 0.56, blue: 0.98, alpha: 0.24),
    NSColor(red: 0.58, green: 0.36, blue: 0.98, alpha: 0.0)
])!
auraGrad.draw(in: aura, relativeCenterPosition: .zero)

// 4-point Gemini Star
let cx: CGFloat = 565
let cy: CGFloat = 565
let rOuter: CGFloat = 240
let rInner: CGFloat = 56

let star = NSBezierPath()
star.move(to: NSPoint(x: cx, y: cy + rOuter))
star.curve(to: NSPoint(x: cx + rOuter, y: cy),
           controlPoint1: NSPoint(x: cx + 18, y: cy + rInner),
           controlPoint2: NSPoint(x: cx + rInner, y: cy + 18))
star.curve(to: NSPoint(x: cx, y: cy - rOuter),
           controlPoint1: NSPoint(x: cx + rInner, y: cy - 18),
           controlPoint2: NSPoint(x: cx + 18, y: cy - rInner))
star.curve(to: NSPoint(x: cx - rOuter, y: cy),
           controlPoint1: NSPoint(x: cx - 18, y: cy - rInner),
           controlPoint2: NSPoint(x: cx - rInner, y: cy - 18))
star.curve(to: NSPoint(x: cx, y: cy + rOuter),
           controlPoint1: NSPoint(x: cx - rInner, y: cy + 18),
           controlPoint2: NSPoint(x: cx - 18, y: cy + rInner))
star.close()

let starGrad = NSGradient(colors: [
    NSColor(red: 0.34, green: 0.72, blue: 1.0, alpha: 1.0),
    NSColor(red: 0.66, green: 0.45, blue: 1.0, alpha: 1.0)
])!
starGrad.draw(in: star, angle: -45)

// Crisp terminal chevron `>_` in bottom-left corner
let chevron = NSBezierPath()
chevron.move(to: NSPoint(x: 225, y: 360))
chevron.line(to: NSPoint(x: 315, y: 290))
chevron.line(to: NSPoint(x: 225, y: 220))
chevron.lineWidth = 34
chevron.lineCapStyle = .round
chevron.lineJoinStyle = .round
NSColor.white.withAlphaComponent(0.92).setStroke()
chevron.stroke()

let cursorBar = NSBezierPath()
cursorBar.move(to: NSPoint(x: 355, y: 225))
cursorBar.line(to: NSPoint(x: 455, y: 225))
cursorBar.lineWidth = 34
cursorBar.lineCapStyle = .round
NSColor(red: 0.38, green: 0.78, blue: 1.0, alpha: 0.95).setStroke()
cursorBar.stroke()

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

codesign --force --deep --sign - "$APP_DIR" >/dev/null 2>&1 || true
killall "GeminiCode" 2>/dev/null || true
sleep 0.5
open "$APP_DIR"

echo "✅ Installed & launched: $APP_DIR"
