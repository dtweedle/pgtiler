#!/usr/bin/env bash
set -euo pipefail

# Generate vector contour lines from Copernicus DEM tiles and package them as
# one PMTiles archive per region, for Martin and the worker to serve.
#
# Usage:
#   ./scripts/generate-contours.sh                  Every production region (regions.yaml)
#   ./scripts/generate-contours.sh --region <id>    One region
#   ./scripts/generate-contours.sh --test           The test regions
#
# Pipeline, per region:
#   1. gdalwarp smooths each of the region's DEM tiles with a cubic spline
#   2. gdal_contour traces each smoothed tile (parallel) → GeoJSON
#   3. tippecanoe cuts the region's GeoJSON into vector MBTiles
#   4. pmtiles convert → tiles/squiggly.v1.contours.<region>.pmtiles
#
# Steps 1–2 are cached per DEM tile in datasets/tmp/contours/, shared by every
# region containing that tile: a tile already traced is reused, whatever
# parameters traced it. After changing the interval or smoothing, delete the
# cached GeoJSON of the tiles to retrace.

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

DEM_DIR="$PROJECT_DIR/datasets/sources/copernicus-dem"
SMOOTH_DIR="$PROJECT_DIR/datasets/tmp/smoothed-dem"
CONTOUR_DIR="$PROJECT_DIR/datasets/tmp/contours"

CONTOUR_INTERVAL=20     # metres between contour lines
MAJOR_INTERVAL=100      # metres between major (index) contour lines
SMOOTH_FACTOR=3         # upsample factor (3× = ~10m resolution) for smoother contours
MAX_PARALLEL=8          # concurrent gdal_contour containers

# ── Preflight checks ──────────────────────────────────────────────────────
# Every selected region needs at least one DEM tile on disk.

for region in "${REGION_IDS[@]}"; do
    read_lines TILES node "$SCRIPT_DIR/regions.ts" tiles --region "$region"
    found=0
    for tile in "${TILES[@]}"; do
        [[ -f "$DEM_DIR/${tile}.tif" ]] && found=$((found + 1))
    done
    if ((found == 0)); then
        echo "Error: none of ${region}'s DEM tiles are in $DEM_DIR"
        echo "Run ./scripts/download-copernicus-dem.sh --region ${region} first."
        exit 1
    fi
done

mkdir -p "$SMOOTH_DIR" "$CONTOUR_DIR" "$PROJECT_DIR/tiles"

process_tile() {
    local tif_file="$1"
    local basename
    basename=$(basename "$tif_file" .tif)
    local container_input="/data/datasets/sources/copernicus-dem/${basename}.tif"
    local container_smoothed="/data/datasets/tmp/smoothed-dem/${basename}.tif"
    local host_smoothed="${SMOOTH_DIR}/${basename}.tif"
    local container_output="/data/datasets/tmp/contours/${basename}.geojson"
    local host_output="${CONTOUR_DIR}/${basename}.geojson"

    # Skip if already traced, for this region or another one
    if [[ -f "$host_output" ]]; then
        echo "  · $basename (cached)"
        return
    fi

    # Step 1: Upsample with cubic spline for smoother contours
    if [[ ! -f "$host_smoothed" ]]; then
        if ! docker compose run --rm -T gdal \
            gdalwarp \
            -r cubicspline \
            -tr 0.000277778 0.000277778 \
            -overwrite \
            "$container_input" \
            "$container_smoothed" \
            2>/dev/null; then
            echo "  ✗ $basename (smooth failed)"
            return
        fi
    fi

    # Step 2: Generate contours from smoothed DEM. Written under a temporary
    # name and moved into place, so an interrupted trace isn't taken as cached.
    if docker compose run --rm -T gdal \
        gdal_contour \
        -i "$CONTOUR_INTERVAL" \
        -a elevation \
        -f GeoJSON \
        "$container_smoothed" \
        "${container_output}.partial" \
        2>/dev/null; then
        mv -f "${host_output}.partial" "$host_output"
        echo "  ✓ $basename"
    else
        rm -f "${host_output}.partial"
        echo "  ✗ $basename (contour failed)"
    fi
}
export -f process_tile
export CONTOUR_INTERVAL CONTOUR_DIR SMOOTH_DIR

for REGION in "${REGION_IDS[@]}"; do
    ARCHIVE_NAME="squiggly.v1.contours.${REGION}"
    MBTILES_HOST="$PROJECT_DIR/datasets/tmp/${REGION}-contours.mbtiles"
    MBTILES_CONTAINER="/data/datasets/tmp/${REGION}-contours.mbtiles"
    PMTILES_HOST="$PROJECT_DIR/tiles/${ARCHIVE_NAME}.pmtiles"
    PMTILES_CONTAINER="/data/tiles/${ARCHIVE_NAME}.pmtiles"

    # The region's DEM tiles on disk; open-ocean cells have none.
    read_lines TILES node "$SCRIPT_DIR/regions.ts" tiles --region "$REGION"
    tile_files=()
    for tile in "${TILES[@]}"; do
        [[ -f "$DEM_DIR/${tile}.tif" ]] && tile_files+=("$DEM_DIR/${tile}.tif")
    done

    echo ""
    echo "####################################################################"
    echo "  Region: ${REGION} → tiles/${ARCHIVE_NAME}.pmtiles"
    echo "####################################################################"

    # ── Step 1: Generate contours per tile (parallel) ─────────────────────

    echo ""
    echo "════════════════════════════════════════════════════════════════════"
    echo "  Step 1/3 — Smooth & Contour (parallel)"
    echo "════════════════════════════════════════════════════════════════════"
    echo ""
    echo "  Input:       ${#tile_files[@]} DEM tiles in ${REGION}'s rectangles"
    echo "  Output:      $CONTOUR_DIR (one GeoJSON per tile, shared by every region)"
    echo "  Interval:    ${CONTOUR_INTERVAL}m"
    echo "  Smoothing:   ${SMOOTH_FACTOR}× upsample with cubic spline"
    echo "  Parallel:    ${MAX_PARALLEL} containers"
    echo ""
    echo "  Each 1°×1° DEM tile is upsampled ${SMOOTH_FACTOR}× with cubic spline"
    echo "  interpolation to produce smoother contour lines, then processed"
    echo "  by gdal_contour. Tiles traced before are reused."
    echo ""

    printf '%s\n' "${tile_files[@]}" | xargs -P "$MAX_PARALLEL" -I {} bash -c 'process_tile "$@"' _ {}

    # The region's traced tiles, as container paths for tippecanoe
    geojson_files=()
    for tif in "${tile_files[@]}"; do
        base="$(basename "$tif" .tif)"
        [[ -f "$CONTOUR_DIR/${base}.geojson" ]] && geojson_files+=("/data/datasets/tmp/contours/${base}.geojson")
    done
    echo ""
    echo "  ${#geojson_files[@]} of ${#tile_files[@]} tiles traced."
    if ((${#geojson_files[@]} == 0)); then
        echo "Error: no contours were traced for ${REGION}."
        exit 1
    fi

    # ── Step 2: Vector tiles with tippecanoe ──────────────────────────────

    echo ""
    echo "════════════════════════════════════════════════════════════════════"
    echo "  Step 2/3 — Vector Tile Generation (tippecanoe)"
    echo "════════════════════════════════════════════════════════════════════"
    echo ""
    echo "  Input:  ${#geojson_files[@]} GeoJSON files"
    echo "  Output: $MBTILES_HOST"
    echo ""
    echo "  tippecanoe reads the region's contour GeoJSON files, simplifies"
    echo "  geometries per zoom level, and builds a vector tile pyramid."
    echo "  Lines are tagged with an elevation attribute."
    echo ""

    rm -f "$MBTILES_HOST"

    docker compose run --rm tippecanoe tippecanoe \
        -o "$MBTILES_CONTAINER" \
        --name="$ARCHIVE_NAME" \
        --layer="contours" \
        --attribution="© Copernicus DEM" \
        --minimum-zoom=8 \
        --maximum-zoom=14 \
        --simplification=4 \
        --detect-shared-borders \
        --no-feature-limit \
        --no-tile-size-limit \
        --force \
        "${geojson_files[@]}"

    echo ""
    echo "  MBTiles written: $MBTILES_HOST"
    echo "  Size: $(du -h "$MBTILES_HOST" | cut -f1)"

    # ── Step 3: Convert to PMTiles ────────────────────────────────────────

    echo ""
    echo "════════════════════════════════════════════════════════════════════"
    echo "  Step 3/3 — Convert to PMTiles"
    echo "════════════════════════════════════════════════════════════════════"
    echo ""

    docker compose run --rm pmtiles \
        convert "$MBTILES_CONTAINER" "$PMTILES_CONTAINER"

    echo ""
    echo "  PMTiles written: $PMTILES_HOST"
    echo "  Size: $(du -h "$PMTILES_HOST" | cut -f1)"
done

# ── Cleanup: smoothed DEM tiles ──────────────────────────────────────────
# They're large (about 50 MB each) and only feed tracing, whose output is kept.

rm -rf "$SMOOTH_DIR"
echo ""
echo "  Removed smoothed DEM tiles ($SMOOTH_DIR)"

# ── Summary ───────────────────────────────────────────────────────────────

echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "  Done: ${REGION_IDS[*]}"
echo "════════════════════════════════════════════════════════════════════"
echo ""
for region in "${REGION_IDS[@]}"; do
    echo "  tiles/squiggly.v1.contours.${region}.pmtiles"
done
echo ""
echo "  Restart Martin to pick up the new tile sources:"
echo "    docker compose restart martin"
echo ""
echo "  Contour properties:"
echo "    elevation  — height in metres"
echo "    ID         — gdal_contour serial"
echo ""
echo "  Index contours: style with a modulo expression, e.g."
echo "    [\"==\", [\"%\", [\"get\", \"elevation\"], ${MAJOR_INTERVAL}], 0]"
echo ""
