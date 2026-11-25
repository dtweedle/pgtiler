#!/usr/bin/env bash
set -euo pipefail

# Generate the base map from the OSM extract with Planetiler.
#
# Usage:
#   ./scripts/generate-osm-tiles.sh          → tiles/squiggly.v1.base.pmtiles, the whole extract
#   ./scripts/generate-osm-tiles.sh --test   → tiles/squiggly.v1.base-test.pmtiles, clipped to the
#                                              test regions' combined box (regions.yaml)
#
# The base map is one archive, not one per region, so it takes no --region.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

source "$SCRIPT_DIR/regions.sh"
parse_selection "$@"
if ((${#EXTRA_ARGS[@]} > 0)); then
    case "${EXTRA_ARGS[0]}" in
        -h|--help) sed -n '/^# Usage:/,/^$/p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) echo "Error: unknown argument '${EXTRA_ARGS[0]}'."; exit 1 ;;
    esac
fi
if [[ "${SELECTION[0]-}" == "--region" ]]; then
    echo "Error: the base map is one archive, not one per region. Use --test for the test base map."
    exit 1
fi

TEST_MODE=false
[[ "${SELECTION[0]-}" == "--test" ]] && TEST_MODE=true

if $TEST_MODE; then
    ARCHIVE="squiggly.v1.base-test"
    # The test regions' combined box: west south east north
    read -r WEST SOUTH EAST NORTH <<< "$(regions box)"
else
    ARCHIVE="squiggly.v1.base"
fi

OSM_FILE="$ROOT/datasets/sources/australia.osm.pbf"
OUTPUT_FILE="/data/output/${ARCHIVE}.pmtiles"

if [ ! -f "$OSM_FILE" ]; then
    echo "Error: $OSM_FILE not found. Run ./scripts/init.sh first."
    exit 1
fi

echo "=== Generating tiles with Planetiler ==="

PLANETILER_ARGS=(
    --osm_path=/data/sources/australia.osm.pbf
    --output="$OUTPUT_FILE"
    --download
    --force
)

if $TEST_MODE; then
    echo "  Test mode: clipping to the test regions (${WEST},${SOUTH},${EAST},${NORTH})"
    PLANETILER_ARGS+=(--bounds="${WEST},${SOUTH},${EAST},${NORTH}")
fi

docker compose --profile generate run --rm planetiler "${PLANETILER_ARGS[@]}"

echo ""
echo "=== Tile generation complete ==="
echo "Output: tiles/${ARCHIVE}.pmtiles"
echo "Run 'docker compose restart martin' to pick up the new tile source."
