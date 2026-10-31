#!/usr/bin/env bash
# Build the desktop app (spec 16): dist/trade-gamma.app, the backend and the
# built frontend in one window. Opening it starts the backend; closing its
# window or ⌘Q stops it.
#
#   ./build-app.sh
#
# Needs npm and uv, with the frontend's packages installed (npm install). The
# app keeps its .env, recordings and storage in
# ~/Library/Application Support/trade-gamma, and its log in
# ~/Library/Logs/trade-gamma.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
WORK="$ROOT/.build"

(cd "$ROOT/frontend" && npm run build)

# The icon, from the favicon: Quick Look renders the SVG, iconutil packs it
mkdir -p "$WORK"
ICONSET="$WORK/trade-gamma.iconset"
rm -rf "$ICONSET" && mkdir "$ICONSET"
qlmanage -t -s 1024 -o "$WORK" "$ROOT/frontend/public/favicon.svg" >/dev/null
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$WORK/favicon.svg.png" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z "$double" "$double" "$WORK/favicon.svg.png" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$WORK/trade-gamma.icns"

cd "$ROOT/backend"
TRADE_GAMMA_ICON="$WORK/trade-gamma.icns" uv run --group desktop pyinstaller \
  --noconfirm --distpath "$ROOT/dist" --workpath "$WORK" trade-gamma.spec

echo "Built $ROOT/dist/trade-gamma.app"
