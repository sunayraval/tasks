#!/usr/bin/env bash
set -euo pipefail

KITE_URL="${1:-}"
KITE_TOKEN="${2:-}"

if [ -z "$KITE_URL" ] || [ -z "$KITE_TOKEN" ]; then
  echo "Usage: bash macos-widgets/install.sh \"https://your-kite-url\" \"kite_w_your_token\""
  exit 1
fi

WIDGETS_DIR="$HOME/Library/Application Support/Übersicht/widgets"
TARGET_DIR="$WIDGETS_DIR/kite-desktop.widget"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

mkdir -p "$TARGET_DIR"
cp "$SCRIPT_DIR/kite-desktop.widget/index.jsx" "$TARGET_DIR/index.jsx"

cat > "$TARGET_DIR/config.js" <<EOF
export const KITE_URL = "${KITE_URL%/}";
export const KITE_TOKEN = "${KITE_TOKEN}";
EOF

echo "✅ Installed Kite macOS Desktop Widget to:"
echo "   $TARGET_DIR"
echo "👉 Open Übersicht (https://tracesof.net/uebersicht/) and your live Kite widget will appear on your desktop!"
