#!/usr/bin/env bash
set -euo pipefail

# Publish the squiggly-outdoor style to one environment.
#
# Usage:
#   ./scripts/upload-style.sh dev         Style over the test archives, on DEV_URL
#   ./scripts/upload-style.sh production  Style over the real archives, on PRODUCTION_URL
#   ./scripts/upload-style.sh dev --dry-run   Extra arguments go to rclone
#
# The style's source URLs point at the tile worker, which serves TileJSON and
# tiles out of the PMTiles archives. This rewrites their host to the
# environment's URL and uploads to styles/squiggly-outdoor.json in that
# environment's bucket, where its worker serves it at
# {URL}/styles/squiggly-outdoor.json. Dev holds only the test data, so for dev
# each archive is also swapped for its -test counterpart.
#
# Configuration (.env, see .env.example):
#   R2_REMOTE, R2_BUCKET_DEV, R2_BUCKET_PRODUCTION, DEV_URL, PRODUCTION_URL

# Host baked into styles/*.json; replaced with the environment's URL on upload.
STYLE_DEFAULT_HOST="https://maps.tweed.nz"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
STYLES_DIR="$PROJECT_DIR/styles"

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
    sed -n '/^# Usage:/,/^$/p' "$0" | sed 's/^# \{0,1\}//'
    exit 0
fi

source "$SCRIPT_DIR/environment.sh" "${1:-}"
shift
RCLONE_ARGS=("$@")

# ── Build and upload ─────────────────────────────────────────────────────

echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "  Uploading style to R2 — ${ENVIRONMENT}"
echo "════════════════════════════════════════════════════════════════════"
echo ""

STYLE_SRC="$STYLES_DIR/squiggly-outdoor.json"
STYLE_OUT=$(mktemp)
trap 'rm -f "$STYLE_OUT"' EXIT

# Point the style's sources at the environment's worker. Dev serves only the
# test archives, so its style names them: squiggly.v1.base.json becomes
# squiggly.v1.base-test.json, and so on.
if [[ "$ENVIRONMENT" == "dev" ]]; then
    sed -e "s|${STYLE_DEFAULT_HOST}/\(squiggly\.v1\.[a-z]*\)\.json|${TARGET_URL}/\1-test.json|g" \
        -e "s|${STYLE_DEFAULT_HOST}|${TARGET_URL}|g" "$STYLE_SRC" > "$STYLE_OUT"
else
    sed "s|${STYLE_DEFAULT_HOST}|${TARGET_URL}|g" "$STYLE_SRC" > "$STYLE_OUT"
fi

echo "  Sources:"
grep -o '"url": "[^"]*"' "$STYLE_OUT" | sort -u | sed 's/^/    /'
echo ""

# The worker serves the object at the same path and sets its own type and
# cache headers, so nothing else needs storing with it.
name="styles/squiggly-outdoor.json"
echo "  ↑ ${name}..."
# ${a[@]+...} because bash 3.2 treats an empty array as unbound under set -u
# --s3-no-check-bucket: the bucket exists, and an object-scoped token can't create it.
rclone copyto "$STYLE_OUT" "${R2_REMOTE}:${TARGET_BUCKET}/${name}" --s3-no-check-bucket \
    --header-upload "Content-Type: application/json" ${RCLONE_ARGS[@]+"${RCLONE_ARGS[@]}"}
echo "  ✓ ${name}"
echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "  Done"
echo "════════════════════════════════════════════════════════════════════"
echo ""
echo "  Style URL: ${TARGET_URL}/${name}"
echo ""
echo "  Usage:"
echo "    const map = new maplibregl.Map({"
echo "      style: '${TARGET_URL}/${name}'"
echo "    });"
echo ""
