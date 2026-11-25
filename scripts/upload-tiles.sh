#!/usr/bin/env bash
set -euo pipefail

# Upload .pmtiles archives to one environment's R2 bucket.
#
# Usage:
#   ./scripts/upload-tiles.sh dev         The test archives → the dev bucket
#   ./scripts/upload-tiles.sh production  The real archives → the production bucket
#   ./scripts/upload-tiles.sh dev --dry-run   Extra arguments go to rclone
#
# Dev holds only the test data and production never does, so the two buckets
# never share a file. Which archives belong where comes from regions.yaml:
#   dev         squiggly.v1.base-test and every test region's terrain and contours
#   production  squiggly.v1.base and every other region's terrain and contours
# Nothing else in tiles/ is uploaded, whatever its name: not a test region's
# archive to production, nor an archive from before the regions existed.
# There is no default environment. See docs/DEVELOPING.md.
#
# Every upload is multipart (--s3-upload-cutoff 0), however small the archive,
# so dev's test archives get the same <hash>-<parts> ETag form as production's.
# The tile version code is taken from that ETag. Keep the 64 MB part size: a
# multipart ETag depends on it.
#
# Prerequisites:
#   1. brew install rclone
#   2. Create an R2 API token in the Cloudflare dashboard:
#      → R2 → Manage R2 API Tokens → Create API Token
#      → Permissions: Object Read & Write
#      → Copy the Access Key ID and Secret Access Key
#   3. Configure rclone:
#      rclone config
#      → n (New remote)
#      → name: r2
#      → Storage: s3
#      → provider: Cloudflare
#      → access_key_id: <from step 2>
#      → secret_access_key: <from step 2>
#      → endpoint: https://<account-id>.r2.cloudflarestorage.com
#      → Leave everything else as default
#
# Configuration (.env, see .env.example):
#   R2_REMOTE, R2_BUCKET_DEV, R2_BUCKET_PRODUCTION, DEV_URL, PRODUCTION_URL

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
TILES_DIR="$PROJECT_DIR/tiles"

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
    sed -n '/^# Usage:/,/^$/p' "$0" | sed 's/^# \{0,1\}//'
    exit 0
fi

source "$SCRIPT_DIR/environment.sh" "${1:-}"
shift
RCLONE_ARGS=("$@")

# Keep the Mac awake while this runs: big uploads take the better part of an
# hour, and a sleeping Mac stalls them part-way (2026-11-26: 40 of 79 GiB). A
# multipart upload can't resume, so a stall means starting again.
if command -v caffeinate >/dev/null 2>&1; then caffeinate -is -w $$ & fi

# ── Find files to upload ─────────────────────────────────────────────────

source "$SCRIPT_DIR/regions.sh"
read_lines WANTED node "$SCRIPT_DIR/regions.ts" archives "$ENVIRONMENT"

files=()
missing=()
for name in "${WANTED[@]}"; do
    if [[ -f "$TILES_DIR/${name}.pmtiles" ]]; then
        files+=("$TILES_DIR/${name}.pmtiles")
    else
        missing+=("$name")
    fi
done

for name in ${missing[@]+"${missing[@]}"}; do
    echo "  · ${name}.pmtiles isn't in tiles/ — not uploaded"
done
if [[ ${#files[@]} -eq 0 ]]; then
    echo "No archives for ${ENVIRONMENT} in $TILES_DIR"
    exit 0
fi

echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "  Uploading tiles to R2 — ${ENVIRONMENT}"
echo "════════════════════════════════════════════════════════════════════"
echo ""
echo "  Remote:  ${R2_REMOTE}:${TARGET_BUCKET}"
echo "  Files:   ${#files[@]}"
echo ""

for f in "${files[@]}"; do
    name="$(basename "$f")"
    size="$(du -h "$f" | cut -f1 | tr -d ' ')"
    echo "  ↑ ${name} (${size})..."
    # --s3-no-check-bucket: the buckets already exist, and an R2 token scoped to
    # objects may not create them, which rclone otherwise tries first.
    # ${a[@]+...} because bash 3.2 treats an empty array as unbound under set -u
    rclone copyto "$f" "${R2_REMOTE}:${TARGET_BUCKET}/${name}" --progress --s3-no-check-bucket \
        --s3-upload-cutoff 0 --s3-chunk-size 64M ${RCLONE_ARGS[@]+"${RCLONE_ARGS[@]}"}
    echo "  ✓ ${name}"
    echo ""
done

echo "════════════════════════════════════════════════════════════════════"
echo "  Done"
echo "════════════════════════════════════════════════════════════════════"
echo ""
echo "  Served by the ${ENVIRONMENT} worker as:"
for f in "${files[@]}"; do
    name="$(basename "$f" .pmtiles)"
    echo "    ${TARGET_URL}/${name}.json"
done
echo ""
echo "  Tile URLs carry a version taken from the archive's ETag, so this upload"
echo "  moves tiles to new URLs — no purge needed. Clients pick them up on their"
echo "  next TileJSON fetch (5 min TTL). See docs/CACHING.md."
echo ""
