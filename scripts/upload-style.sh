#!/usr/bin/env bash
set -euo pipefail

# Publish the squiggly-outdoor style, the coverage file and the sprite to one
# environment.
#
# Usage:
#   ./scripts/upload-style.sh dev         The test regions' set, on DEV_URL
#   ./scripts/upload-style.sh production  Every other region's set, on PRODUCTION_URL
#   ./scripts/upload-style.sh dev --dry-run   Extra arguments go to rclone
#
# Generates the environment's set with generate-styles.ts (build/<environment>/):
# the style from the template in styles/, with one terrain and contour source per
# region and the "no map here" mask, plus coverage.geojson and the squiggly
# sprite. Before uploading anything, it checks that the environment's worker
# already serves every archive the style reads, and stops if one doesn't: a
# style published ahead of its archives would draw nothing there.
#
# Uploads to the environment's bucket at the paths its worker serves:
#   styles/squiggly-outdoor.json, coverage.geojson, sprites/squiggly{,@2x}.{json,png}
# Other generated styles are left in build/, not published. See docs/REGIONS.md.
#
# Configuration (.env, see .env.example):
#   R2_REMOTE, R2_BUCKET_DEV, R2_BUCKET_PRODUCTION, DEV_URL, PRODUCTION_URL

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
    sed -n '/^# Usage:/,/^$/p' "$0" | sed 's/^# \{0,1\}//'
    exit 0
fi

source "$SCRIPT_DIR/environment.sh" "${1:-}"
shift
RCLONE_ARGS=("$@")

source "$SCRIPT_DIR/regions.sh"
SET_DIR="$PROJECT_DIR/build/$ENVIRONMENT"
STYLE="styles/squiggly-outdoor.json"
PUBLISHED=(
    "$STYLE"
    coverage.geojson
    sprites/squiggly.json
    sprites/squiggly.png
    sprites/squiggly@2x.json
    sprites/squiggly@2x.png
)

echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "  Publishing the style to R2 — ${ENVIRONMENT}"
echo "════════════════════════════════════════════════════════════════════"
echo ""

# ── Generate the set ─────────────────────────────────────────────────────

node "$SCRIPT_DIR/generate-styles.ts" "$ENVIRONMENT" --host "$TARGET_URL" | sed 's/^/  /'
echo ""

# ── Check the worker serves every archive the style reads ────────────────

read_lines SOURCE_URLS node -e '
    const style = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
    for (const source of Object.values(style.sources)) if (source.url) console.log(source.url);
' "$SET_DIR/$STYLE"

echo "  Checking ${TARGET_URL} serves each archive the style reads:"
unserved=()
for url in "${SOURCE_URLS[@]}"; do
    status="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$url" || true)"
    echo "    ${status}  ${url}"
    [[ "$status" == "200" ]] || unserved+=("$(basename "$url" .json)")
done
if ((${#unserved[@]} > 0)); then
    echo ""
    echo "Error: ${TARGET_URL} doesn't serve ${unserved[*]}."
    echo "  Upload the archives first (./scripts/upload-tiles.sh ${ENVIRONMENT}) and deploy the"
    echo "  worker (./scripts/deploy-worker.sh ${ENVIRONMENT}). Nothing was uploaded."
    exit 1
fi
echo ""

# ── Upload ───────────────────────────────────────────────────────────────

content_type() {
    case "$1" in
        *.geojson) echo "application/geo+json" ;;
        *.json) echo "application/json" ;;
        *.png) echo "image/png" ;;
    esac
}

# The worker serves each object at the same path and sets its own type and
# cache headers; the content type stored with it is for anything else reading
# the bucket.
for path in "${PUBLISHED[@]}"; do
    echo "  ↑ ${path}"
    # ${a[@]+...} because bash 3.2 treats an empty array as unbound under set -u
    # --s3-no-check-bucket: the bucket exists, and an object-scoped token can't create it.
    rclone copyto "$SET_DIR/$path" "${R2_REMOTE}:${TARGET_BUCKET}/${path}" --s3-no-check-bucket \
        --header-upload "Content-Type: $(content_type "$path")" ${RCLONE_ARGS[@]+"${RCLONE_ARGS[@]}"}
done

echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "  Done"
echo "════════════════════════════════════════════════════════════════════"
echo ""
echo "  Style URL: ${TARGET_URL}/${STYLE}"
echo "  Coverage:  ${TARGET_URL}/coverage.geojson"
echo ""
echo "  Usage:"
echo "    const map = new maplibregl.Map({"
echo "      style: '${TARGET_URL}/${STYLE}'"
echo "    });"
echo ""
