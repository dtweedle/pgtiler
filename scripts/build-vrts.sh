#!/usr/bin/env bash
set -euo pipefail

# Build each selected region's Virtual Raster (VRT) from its downloaded
# Copernicus DEM tiles.
#
# Usage:
#   ./scripts/build-vrts.sh                  Every production region (regions.yaml)
#   ./scripts/build-vrts.sh --region <id>    One region
#   ./scripts/build-vrts.sh --test           The test regions
#
# Writes datasets/sources/<region>-terrain.vrt over exactly the local tiles inside
# that region's rectangles, which the terrain pipeline reads. A VRT is a small
# XML index that lets GDAL treat many .tif files as one seamless raster, with no
# pixel data copied. Contours read the GeoTIFFs directly and need no VRT.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DEM_DIR="$PROJECT_DIR/datasets/sources/copernicus-dem"

source "$SCRIPT_DIR/regions.sh"
parse_selection "$@"
if ((${#EXTRA_ARGS[@]} > 0)); then
    case "${EXTRA_ARGS[0]}" in
        -h|--help) sed -n '/^# Usage:/,/^$/p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) echo "Error: unknown argument '${EXTRA_ARGS[0]}'."; exit 1 ;;
    esac
fi

read_lines REGION_IDS regions ids

# ── Preflight checks ────────────────────────────────────────────────────

if [[ ! -d "$DEM_DIR" ]] || [[ -z "$(ls "$DEM_DIR"/*.tif 2>/dev/null)" ]]; then
    echo "Error: No .tif files found in $DEM_DIR"
    echo "Run ./scripts/download-copernicus-dem.sh first."
    exit 1
fi

# ── Build one VRT per region ─────────────────────────────────────────────

echo ""
echo "════════════════════════════════════════════════════════════════════"
echo "  Building Virtual Rasters (VRT): ${REGION_IDS[*]}"
echo "════════════════════════════════════════════════════════════════════"
echo ""
echo "  Paths inside VRTs use Docker container paths (/data/datasets/...)"
echo "  so the gdal container can read them directly."
echo ""

for region in "${REGION_IDS[@]}"; do
    read_lines TILES node "$SCRIPT_DIR/regions.ts" tiles --region "$region"

    # Container paths of the tiles on disk. Open-ocean cells have no tile.
    inputs=()
    for tile in "${TILES[@]}"; do
        [[ -f "$DEM_DIR/${tile}.tif" ]] && inputs+=("/data/datasets/sources/copernicus-dem/${tile}.tif")
    done

    vrt_path="$PROJECT_DIR/datasets/sources/${region}-terrain.vrt"
    if ((${#inputs[@]} == 0)); then
        echo "  ⚠ ${region}: none of its ${#TILES[@]} DEM tiles are on disk — skipping"
        echo "    Run ./scripts/download-copernicus-dem.sh --region ${region}"
        continue
    fi

    docker compose run --rm -T gdal \
        gdalbuildvrt -q -overwrite \
        "/data/datasets/sources/${region}-terrain.vrt" \
        "${inputs[@]}"

    count="$(grep -c '<SourceFilename' "$vrt_path")"
    if ((count < ${#TILES[@]})); then
        echo "  ${region}-terrain.vrt — ${count} of ${#TILES[@]} tiles (the rest are open ocean)"
    else
        echo "  ${region}-terrain.vrt — ${count} tiles"
    fi
done

echo ""
echo "Done. VRTs written to datasets/sources/"
echo ""
echo "Next steps:"
echo "  ./scripts/generate-terrain-tiles.sh ${SELECTION[*]-}  — RGB terrain tiles (reads the VRTs)"
echo "  ./scripts/generate-contours.sh ${SELECTION[*]-}       — vector contour lines (reads the GeoTIFFs)"
