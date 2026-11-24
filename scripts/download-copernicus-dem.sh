#!/usr/bin/env bash
set -euo pipefail

# Download the Copernicus GLO-30 DEM tiles for the selected regions from AWS S3,
# then build their VRTs. No API key required: the bucket is public.
# Requires: AWS CLI (brew install awscli)
#
# Usage:
#   ./scripts/download-copernicus-dem.sh                    Every production region (regions.yaml)
#   ./scripts/download-copernicus-dem.sh --region <id>      One region
#   ./scripts/download-copernicus-dem.sh --test             The test regions: three tiles
#   ... --dry-run                                           List the tiles and stop
#
# Fetches every 1°×1° tile inside the regions' rectangles, skipping tiles already
# on disk. Copernicus publishes no tile for open ocean, so those requests fail
# and are skipped silently; the terrain build fills them with 0 m. The test
# regions are all land, so a test tile that can't be fetched is an error.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DEST="$PROJECT_DIR/datasets/sources/copernicus-dem"

S3_BUCKET="s3://copernicus-dem-30m"
MAX_PARALLEL=10

source "$SCRIPT_DIR/regions.sh"
parse_selection "$@"

DRY_RUN=false
for arg in ${EXTRA_ARGS[@]+"${EXTRA_ARGS[@]}"}; do
    case "$arg" in
        --dry-run) DRY_RUN=true ;;
        -h|--help) sed -n '/^# Usage:/,/^$/p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) echo "Error: unknown argument '$arg'."; exit 1 ;;
    esac
done

read_lines REGION_IDS regions ids
read_lines TILES regions tiles

missing=()
for tile_name in "${TILES[@]}"; do
    [[ -f "$DEST/${tile_name}.tif" ]] || missing+=("$tile_name")
done

echo "Copernicus GLO-30 DEM tiles for: ${REGION_IDS[*]}"
echo "  ${#TILES[@]} tiles in the selection, ${#missing[@]} not on disk"

if $DRY_RUN; then
    for tile_name in ${missing[@]+"${missing[@]}"}; do echo "  would fetch ${tile_name}"; done
    exit 0
fi

mkdir -p "$DEST"

if ((${#missing[@]} > 0)); then
    echo "  Fetching ${#missing[@]} tiles, ${MAX_PARALLEL} at a time (open-ocean tiles don't exist and are skipped)..."

    # Download a single tile — used by background jobs
    download_tile() {
        local tile_name="$1"
        local tif_file="${tile_name}.tif"
        local s3_path="${S3_BUCKET}/${tile_name}/${tif_file}"

        if aws s3 cp "$s3_path" "$DEST/$tif_file" --no-sign-request 2>/dev/null; then
            echo "  ✓ $tif_file"
        fi
    }
    export -f download_tile
    export S3_BUCKET DEST

    # Run downloads in parallel, queueing new jobs as each one finishes
    printf '%s\n' "${missing[@]}" | xargs -P "$MAX_PARALLEL" -I {} bash -c 'download_tile "$@"' _ {}
fi

# The test regions are land, so unlike an ocean tile a missing one is a real failure
if selection_is_test; then
    for tile_name in "${TILES[@]}"; do
        if [[ ! -f "$DEST/${tile_name}.tif" ]]; then
            echo "Error: could not download ${tile_name}.tif, which a test region needs."
            exit 1
        fi
    done
fi

present=0
for tile_name in "${TILES[@]}"; do
    [[ -f "$DEST/${tile_name}.tif" ]] && present=$((present + 1))
done
echo ""
echo "Download complete: ${present} of the selection's ${#TILES[@]} tiles on disk (the rest are open ocean)"
echo "All DEM tiles: $(du -sh "$DEST" | cut -f1) in ${DEST#"$PROJECT_DIR"/}"
echo ""
echo "Building VRT index files..."
"$SCRIPT_DIR/build-vrts.sh" ${SELECTION[@]+"${SELECTION[@]}"}
