#!/usr/bin/env bash
# Build the desktop app, TradeGamma (spec 16): dist/TradeGamma.app, the backend
# and the built frontend in one window, installed over the last one in
# /Applications. Opening it starts the backend; closing its window or ⌘Q
# stops it. TradeGamma mustn't be running: the build replaces it.
#
#   ./build-app.sh         the next minor version: 0.1, 0.2… (1.3 after 1.2)
#   ./build-app.sh major   the next major version: 1.0 after 0.x, 2.0 after 1.x
#
# Each build is a version: the latest tag v<major>.<minor> says which was
# last, and a build that succeeds tags HEAD with its own (v0.2…), so
# `git tag` lists them and `git checkout v0.2` is the code of 0.2. The
# version shows in the window's title and in Finder's Get Info.
#
# Needs npm and uv, with the frontend's packages installed (npm install). The
# app keeps its .env and recordings in ~/Library/Application Support/TradeGamma,
# and its log in ~/Library/Logs/TradeGamma.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
WORK="$ROOT/.build"
INSTALLED=/Applications/TradeGamma.app

if pgrep -xq TradeGamma; then
  echo "TradeGamma is running: quit it (⌘Q) before building, which replaces it" >&2
  exit 1
fi

last=$(git -C "$ROOT" tag --list 'v[0-9]*.[0-9]*' --sort=-v:refname | head -n 1)
major=0
minor=0
if [ -n "$last" ]; then
  IFS=. read -r major minor <<<"${last#v}"
fi
case "${1:-}" in
  "") version="$major.$((minor + 1))" ;;
  major) version="$((major + 1)).0" ;;
  *)
    echo "usage: $0 [major]" >&2
    exit 1
    ;;
esac
echo "Building TradeGamma $version (the last was ${last:-none})"

(cd "$ROOT/frontend" && npm run build)

mkdir -p "$WORK"
echo "$version" >"$WORK/VERSION"

# The icon, from the favicon: Quick Look renders the SVG, iconutil packs it
ICONSET="$WORK/TradeGamma.iconset"
rm -rf "$ICONSET" && mkdir "$ICONSET"
qlmanage -t -s 1024 -o "$WORK" "$ROOT/frontend/public/favicon.svg" >/dev/null
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" "$WORK/favicon.svg.png" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z "$double" "$double" "$WORK/favicon.svg.png" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$WORK/TradeGamma.icns"

(
  cd "$ROOT/backend"
  TRADEGAMMA_ICON="$WORK/TradeGamma.icns" TRADEGAMMA_VERSION_FILE="$WORK/VERSION" \
    uv run --group desktop pyinstaller \
    --noconfirm --distpath "$ROOT/dist" --workpath "$WORK" TradeGamma.spec
)

# Built from uncommitted changes, the tag says so: its commit lacks them
message="TradeGamma $version"
if [ -n "$(git -C "$ROOT" status --porcelain)" ]; then
  message="$message, built with uncommitted changes"
  echo "warning: uncommitted changes are in $version but not in the commit tagged v$version" >&2
fi
git -C "$ROOT" tag -a "v$version" -m "$message"

# Over the last one, so the Dock, Spotlight and Launchpad open this version;
# ditto keeps the bundle's signature and attributes
rm -rf "$INSTALLED"
ditto "$ROOT/dist/TradeGamma.app" "$INSTALLED"

echo "Built TradeGamma $version (tag v$version), installed in $INSTALLED"
