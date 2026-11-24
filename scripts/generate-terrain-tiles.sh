#!/usr/bin/env bash
set -euo pipefail

# Generate RGB-encoded terrain tiles from the Copernicus DEM virtual raster.
# These tiles serve double duty in MapLibre:
#   1. Hillshade — client-side light/shadow rendering from decoded elevation
#   2. 3D terrain — mesh displacement using the same elevation data
#
# The "terrarium" encoding packs elevation into RGB channels:
#   elevation = (R × 256 + G + B / 256) - 32768
#
# Uses the gdal, rgbify and pmtiles Docker services.
#
# Usage:
#   ./scripts/generate-terrain-tiles.sh                  Every production region (regions.yaml)
#   ./scripts/generate-terrain-tiles.sh --region <id>    One region
#   ./scripts/generate-terrain-tiles.sh --test           The test regions
#
# For each selected region:
#   Input:    datasets/sources/<region>-terrain.vrt (built by build-vrts.sh)
#   Output:   tiles/squiggly.v1.terrain.<region>.pmtiles
# covering the region's outer box. Cells in the box outside its rectangles, and
# open ocean, encode as 0 m, which draws no hillshade (docs/REGIONS.md).
#
# Environment:
#   RGBIFY_WORKERS  rio-rgbify worker processes (default: CPUs available to Docker)

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

source "$SCRIPT_DIR/regions.sh"
parse_selection "$@"
if ((${#EXTRA_ARGS[@]} > 0)); then
    case "${EXTRA_ARGS[0]}" in
        -h|--help) sed -n '/^# Usage:/,/^$/p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) echo "Error: unknown argument '${EXTRA_ARGS[0]}'."; exit 1 ;;
    esac
fi
read_lines REGION_IDS regions ids

MIN_ZOOM=0
MAX_ZOOM=12

# Written into the archive metadata. rio-rgbify sets none of this itself, so
# without it TileJSON has no attribution, an empty name and whole-world bounds.
# Copernicus requires attribution; this matches the contour archive's.
ARCHIVE_DESCRIPTION="Copernicus GLO-30 DEM, terrarium-encoded"
ATTRIBUTION="© Copernicus DEM"

# rio-rgbify encodes tiles in a pool of worker processes and defaults to 4.
# Use every CPU Docker has unless told otherwise.
if [[ -z "${RGBIFY_WORKERS:-}" ]]; then
    RGBIFY_WORKERS="$(docker info --format '{{.NCPU}}' 2>/dev/null || true)"
    [[ "$RGBIFY_WORKERS" =~ ^[0-9]+$ ]] || RGBIFY_WORKERS=4
fi

# Run inside the rgbify container (it has Python, sqlite3 and rasterio).
# Reads the clean GeoTIFF's extent and writes it, with name and attribution,
# into the MBTiles metadata table. Written to run on Python 2 or 3.
SET_METADATA_PY='
import sqlite3, sys
import rasterio

args = [a.decode("utf-8") if isinstance(a, bytes) else a for a in sys.argv[1:8]]
tif, mbtiles, name, description, attribution, minzoom, maxzoom = args

with rasterio.open(tif) as src:
    b = src.bounds
west, east = b.left, b.right
south, north = max(b.bottom, -85.0511), min(b.top, 85.0511)

meta = {
    "name": name,
    "description": description,
    "attribution": attribution,
    "bounds": "%.6f,%.6f,%.6f,%.6f" % (west, south, east, north),
    "center": "%.6f,%.6f,%d" % ((west + east) / 2, (south + north) / 2, min(int(maxzoom), 5)),
    "minzoom": minzoom,
    "maxzoom": maxzoom,
}

db = sqlite3.connect(mbtiles)
for key in sorted(meta):
    db.execute("DELETE FROM metadata WHERE name = ?", (key,))
    db.execute("INSERT INTO metadata (name, value) VALUES (?, ?)", (key, meta[key]))
    print("  set " + key)
db.commit()
db.close()
'

# ── Preflight checks ──────────────────────────────────────────────────────
# Every selected region's VRT, before building any of them.

for region in "${REGION_IDS[@]}"; do
    if [[ ! -f "$PROJECT_DIR/datasets/sources/${region}-terrain.vrt" ]]; then
        echo "Error: VRT not found at datasets/sources/${region}-terrain.vrt"
        echo "Run ./scripts/download-copernicus-dem.sh --region ${region} first."
        exit 1
    fi
done

mkdir -p "$PROJECT_DIR/datasets/tmp"
mkdir -p "$PROJECT_DIR/tiles"

# Steps 1–4 run once per region. The loop body is left unindented so each
# step reads as before; it closes just above the summary.
for REGION in "${REGION_IDS[@]}"; do

VRT_CONTAINER="/data/datasets/sources/${REGION}-terrain.vrt"

CLEAN_TIF_HOST="$PROJECT_DIR/datasets/tmp/${REGION}-dem-clean.tif"
CLEAN_TIF_CONTAINER="/data/datasets/tmp/${REGION}-dem-clean.tif"

MBTILES_CONTAINER="/data/datasets/tmp/${REGION}-terrain.mbtiles"
MBTILES_HOST="$PROJECT_DIR/datasets/tmp/${REGION}-terrain.mbtiles"

ARCHIVE_NAME="squiggly.v1.terrain.${REGION}"
PMTILES_CONTAINER="/data/tiles/${ARCHIVE_NAME}.pmtiles"
PMTILES_HOST="$PROJECT_DIR/tiles/${ARCHIVE_NAME}.pmtiles"

# convert writes here first and the result is moved into tiles/ only once it is
# complete, so the archive Martin is serving stays intact until then.
STAGED_PMTILES_CONTAINER="/data/datasets/tmp/${ARCHIVE_NAME}.pmtiles"
STAGED_PMTILES_HOST="$PROJECT_DIR/datasets/tmp/${ARCHIVE_NAME}.pmtiles"

echo ""
echo "####################################################################"
echo "  Region: ${REGION} → tiles/${ARCHIVE_NAME}.pmtiles"
echo "####################################################################"

# ── Step 1: Merge into one GeoTIFF over the region's box ─────────────────

echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "  Step 1/4 — Merge the region's DEM tiles over its box (nodata → 0)"
echo "════════════════════════════════════════════════════════════════════"
echo ""
echo "  rio-rgbify doesn't respect GDAL nodata masks, so gaps in"
echo "  the VRT produce garbage floats that crash the encoder."
echo "  gdalwarp merges the region's tiles into a single compressed"
echo "  GeoTIFF covering its outer box, with everything else (open"
echo "  ocean, cells outside its rectangles) filled to 0 (sea level)."
echo "  The box is snapped onto the DEM's pixel grid, so no pixel is"
echo "  resampled."
echo ""

# The region's box on the DEM's grid: west south east north xres yres
EXTENT="$(docker compose run --rm -T gdal gdalinfo -json "$VRT_CONTAINER" 2>/dev/null \
    | node "$SCRIPT_DIR/terrain-extent.ts" --region "$REGION")" || exit 1
read -r TE_WEST TE_SOUTH TE_EAST TE_NORTH TR_X TR_Y <<< "$EXTENT"
echo "  Box: ${TE_WEST} ${TE_SOUTH} → ${TE_EAST} ${TE_NORTH}"
echo ""

rm -f "$CLEAN_TIF_HOST"

docker compose run --rm -T gdal \
    gdalwarp \
    -t_srs EPSG:4326 \
    -te "$TE_WEST" "$TE_SOUTH" "$TE_EAST" "$TE_NORTH" \
    -tr "$TR_X" "$TR_Y" \
    -dstnodata 0 \
    -wo "INIT_DEST=0" \
    -co BIGTIFF=YES \
    -co COMPRESS=DEFLATE \
    -co PREDICTOR=2 \
    -co TILED=YES \
    -overwrite \
    "$VRT_CONTAINER" \
    "$CLEAN_TIF_CONTAINER"

echo "  Clean GeoTIFF written: $CLEAN_TIF_HOST"
echo "  Size: $(du -h "$CLEAN_TIF_HOST" | cut -f1)"

# ── Step 2: RGB encode → MBTiles ──────────────────────────────────────────

echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "  Step 2/4 — RGB Terrain Encoding"
echo "════════════════════════════════════════════════════════════════════"
echo ""
echo "  Input:    $CLEAN_TIF_HOST"
echo "  Output:   $MBTILES_HOST"
echo "  Zoom:     ${MIN_ZOOM}–${MAX_ZOOM}"
echo "  Encoding: terrarium"
echo "  Workers:  ${RGBIFY_WORKERS} (override with RGBIFY_WORKERS=N)"
echo ""
echo "  rio-rgbify reads each elevation pixel and encodes the value"
echo "  into the red, green, and blue channels of a PNG tile. This"
echo "  lets browsers decode precise elevation from standard image"
echo "  tiles without needing a special raster format."
echo ""
echo "  The tile pyramid is built from zoom ${MIN_ZOOM} (whole world in"
echo "  one tile) down to zoom ${MAX_ZOOM} (512px tiles, ~19m/pixel at the"
echo "  equator — finer than the 30m source). Each zoom level has 4x the"
echo "  tiles of the level above."
echo ""
echo "  This will take a while..."
echo ""

# Remove stale output if present
rm -f "$MBTILES_HOST"

# Terrarium encoding: elevation = (R * 256 + G + B / 256) - 32768
# rio-rgbify formula:  elevation = base_val + (R * 65536 + G * 256 + B) * interval
# So: base_val = -32768, interval = 1/256 = 0.00390625
docker compose run --rm rgbify \
    --base-val -32768 \
    --interval 0.00390625 \
    --max-z "$MAX_ZOOM" \
    --min-z "$MIN_ZOOM" \
    --format png \
    -j "$RGBIFY_WORKERS" \
    "$CLEAN_TIF_CONTAINER" \
    "$MBTILES_CONTAINER"

echo ""
echo "  MBTiles written: $MBTILES_HOST"
echo "  Size: $(du -h "$MBTILES_HOST" | cut -f1)"

# ── Step 3: Archive metadata ─────────────────────────────────────────────

echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "  Step 3/4 — Archive metadata"
echo "════════════════════════════════════════════════════════════════════"
echo ""
echo "  name:        $ARCHIVE_NAME"
echo "  attribution: $ATTRIBUTION"
echo "  bounds:      extent of $(basename "$CLEAN_TIF_HOST")"
echo ""
echo "  pmtiles convert carries the MBTiles metadata table across: bounds"
echo "  and center into the archive header, the rest into the JSON metadata"
echo "  that the worker builds TileJSON from."
echo ""

docker compose run --rm -T --entrypoint sh rgbify -c \
    'if command -v python3 >/dev/null 2>&1; then exec python3 "$@"; else exec python "$@"; fi' sh \
    -c "$SET_METADATA_PY" \
    "$CLEAN_TIF_CONTAINER" "$MBTILES_CONTAINER" \
    "$ARCHIVE_NAME" "$ARCHIVE_DESCRIPTION" "$ATTRIBUTION" "$MIN_ZOOM" "$MAX_ZOOM"

# ── Step 4: MBTiles → PMTiles ─────────────────────────────────────────────

echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "  Step 4/4 — Convert to PMTiles"
echo "════════════════════════════════════════════════════════════════════"
echo ""
echo "  Input:  $MBTILES_HOST"
echo "  Output: $PMTILES_HOST"
echo ""
echo "  PMTiles is a single-file tile archive with a clustered spatial"
echo "  index. Any tile can be fetched with one HTTP range request —"
echo "  no database server needed. Martin serves PMTiles directly."
echo ""

rm -f "$STAGED_PMTILES_HOST"

# convert stages every tile in a temp file about the size of the MBTiles. Its
# default /tmp is inside Docker Desktop's VM disk (58 GB, shared with images and
# volumes), which the full Australia build overflowed at 81%. Keep it on the
# bind mount, which is the host disk.
docker compose run --rm pmtiles \
    convert --tmpdir=/data/datasets/tmp "$MBTILES_CONTAINER" "$STAGED_PMTILES_CONTAINER"

mv -f "$STAGED_PMTILES_HOST" "$PMTILES_HOST"

echo ""
echo "  PMTiles written: $PMTILES_HOST"
echo "  Size: $(du -h "$PMTILES_HOST" | cut -f1)"
echo ""
echo "  Archive header and metadata — check bounds and attribution:"
echo ""
docker compose run --rm pmtiles show "$PMTILES_CONTAINER"

done

# ── Summary ───────────────────────────────────────────────────────────────

echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "  Done: ${REGION_IDS[*]}"
echo "════════════════════════════════════════════════════════════════════"
echo ""
for region in "${REGION_IDS[@]}"; do
    echo "  tiles/squiggly.v1.terrain.${region}.pmtiles"
done
echo ""
echo "  Check each build before uploading it:"
echo "    node scripts/check-terrain.ts --region <id>"
echo ""
echo "  Restart Martin to pick up the new tile sources:"
echo "    docker compose restart martin"
echo ""
echo "  Each is a MapLibre raster-dem source (terrarium, 512 px), e.g."
echo "    http://localhost:3000/squiggly.v1.terrain.${REGION_IDS[0]}/{z}/{x}/{y}"
echo ""
