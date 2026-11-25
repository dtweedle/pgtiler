#!/usr/bin/env bash
set -euo pipefail

# Generate the base map with Planetiler.
#
# Usage:
#   ./scripts/generate-osm-tiles.sh          → tiles/squiggly.v1.base-global.pmtiles, the whole world,
#                                              from the OSM planet (about 5.5 h with the download)
#   ./scripts/generate-osm-tiles.sh --test   → tiles/squiggly.v1.base-test.pmtiles, the Australia
#                                              extract clipped to the test regions (regions.yaml)
#
# The base map is one archive, not one per region, so it takes no --region.
#
# The planet build runs a pinned Planetiler release natively on Java 25+, not in
# Docker, whose VM memory is too small for the planet. Before it starts it checks
# Java and free disk; while it runs, a watchdog stops it if free disk drops below
# 20 GB. It's staged in datasets/tmp/base-global/, named, and moved into tiles/
# only when complete, so a failed build never replaces a working archive. It
# keeps the Mac awake with caffeinate. See docs/GENERATION.md, pipeline 1.
#
# Environment (planet build):
#   OSM_PBF          input instead of datasets/sources/planet.osm.pbf (for testing)
#   ARCHIVE          output name instead of squiggly.v1.base-global (for testing)
#   PLANETILER_HEAP  Java heap, default 32g (the planet's read phase asks for 28 GB)
#   MIN_FREE_GB      free disk required before starting, default 250 (measured peak: 224)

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

# ── Test build: the Australia extract, clipped, in Docker ─────────────────

if [[ "${SELECTION[0]-}" == "--test" ]]; then
    ARCHIVE="squiggly.v1.base-test"
    # The test regions' combined box: west south east north
    read -r WEST SOUTH EAST NORTH <<< "$(regions box)"

    if [ ! -f "$ROOT/datasets/sources/australia.osm.pbf" ]; then
        echo "Error: $ROOT/datasets/sources/australia.osm.pbf not found. Run ./scripts/init.sh first."
        exit 1
    fi

    echo "=== Generating the test base map with Planetiler ==="
    echo "  Clipping the Australia extract to the test regions (${WEST},${SOUTH},${EAST},${NORTH})"
    docker compose --profile generate run --rm planetiler \
        --osm_path=/data/sources/australia.osm.pbf \
        --output="/data/output/${ARCHIVE}.pmtiles" \
        --bounds="${WEST},${SOUTH},${EAST},${NORTH}" \
        --download \
        --force

    echo ""
    echo "=== Tile generation complete ==="
    echo "Output: tiles/${ARCHIVE}.pmtiles"
    echo "Run 'docker compose restart martin' to pick up the new tile source."
    exit 0
fi

# ── Planet build: the whole world, natively ──────────────────────────────

PLANETILER_VERSION="0.10.2"
PLANETILER_SHA256="f310bd0413e2e4512b27f4046d418664e8e1d3bf31603c2a70e23de06c167e4d"
PLANETILER_URL="https://github.com/onthegomap/planetiler/releases/download/v${PLANETILER_VERSION}/planetiler.jar"
JAR="$ROOT/datasets/sources/planetiler/planetiler-${PLANETILER_VERSION}.jar"

SOURCES="$ROOT/datasets/sources"
PLANET="$SOURCES/planet.osm.pbf"
OSM_PBF="${OSM_PBF:-$PLANET}"
ARCHIVE="${ARCHIVE:-squiggly.v1.base-global}"
HEAP="${PLANETILER_HEAP:-32g}"
MIN_FREE_GB="${MIN_FREE_GB:-250}"
DOWNLOAD_GB=100     # the planet file, about 96 GB, if it still has to be fetched
WATCHDOG_GB=20      # stop the build below this much free disk

STAGE="$ROOT/datasets/tmp/base-global"
# Planetiler empties its temp directory, so it has one of its own. The Docker
# test build mounts the same directory as /data/tmp; don't run both at once.
PLANETILER_TMP="$ROOT/datasets/tmp/planetiler"

AUX_ARGS=(
    --natural_earth_path="$SOURCES/natural_earth_vector.sqlite.zip"
    --water_polygons_path="$SOURCES/water-polygons-split-3857.zip"
    --lake_centerlines_path="$SOURCES/lake_centerline.shp.zip"
)

banner() {
    echo ""
    echo "════════════════════════════════════════════════════════════════════"
    echo "  $1"
    echo "════════════════════════════════════════════════════════════════════"
    echo ""
}

free_gb() { df -k "$ROOT" | awk 'NR == 2 { print int($4 / 1048576) }'; }

sha256() { shasum -a 256 "$1" | cut -c1-64; }

# ── Preflight: Java and disk ─────────────────────────────────────────────

banner "Global base map: ${ARCHIVE}"

if ! command -v java >/dev/null 2>&1; then
    echo "Error: Java 25 or later is needed for the planet build (brew install openjdk@25)."
    exit 1
fi
java_major="$(java -version 2>&1 | awk -F'"' '/version/ { split($2, v, "."); print v[1]; exit }')"
if ! [[ "$java_major" =~ ^[0-9]+$ ]] || ((java_major < 25)); then
    echo "Error: Java 25 or later is needed for the planet build; found '${java_major:-none}'."
    exit 1
fi

need_gb="$MIN_FREE_GB"
[[ -f "$OSM_PBF" ]] || need_gb=$((need_gb + DOWNLOAD_GB))
have_gb="$(free_gb)"
if ((have_gb < need_gb)); then
    echo "Error: the planet build needs ${need_gb} GB of free disk; ${have_gb} GB is free."
    echo "  Its measured peak was about 224 GB, plus about 96 GB for the planet file if it isn't downloaded yet."
    exit 1
fi
echo "  Java ${java_major}; ${have_gb} GB free (${need_gb} GB needed)"

# Keep the Mac awake for as long as this script runs.
if command -v caffeinate >/dev/null 2>&1; then caffeinate -is -w $$ & fi

# ── Planetiler, pinned and checked ───────────────────────────────────────

mkdir -p "$(dirname "$JAR")" "$STAGE" "$PLANETILER_TMP"
if [[ ! -f "$JAR" ]]; then
    echo "  Fetching Planetiler ${PLANETILER_VERSION}..."
    curl -sSfL -o "${JAR}.partial" "$PLANETILER_URL"
    mv -f "${JAR}.partial" "$JAR"
fi
if [[ "$(sha256 "$JAR")" != "$PLANETILER_SHA256" ]]; then
    echo "Error: $JAR doesn't match Planetiler ${PLANETILER_VERSION}'s published SHA-256. Not running it."
    echo "  Delete it to fetch it again."
    exit 1
fi
echo "  Planetiler ${PLANETILER_VERSION}, SHA-256 verified"

planetiler() { java "-Xmx${HEAP}" -jar "$JAR" "$@"; }

# ── Download the planet, and any auxiliary data, if missing ──────────────

missing_aux=false
for f in natural_earth_vector.sqlite.zip water-polygons-split-3857.zip lake_centerline.shp.zip; do
    [[ -f "$SOURCES/$f" ]] || missing_aux=true
done
if [[ ! -f "$OSM_PBF" ]] || $missing_aux; then
    if [[ ! -f "$OSM_PBF" && "$OSM_PBF" != "$PLANET" ]]; then
        echo "Error: OSM_PBF=$OSM_PBF doesn't exist."
        exit 1
    fi
    banner "Download: the planet from the AWS open-data copy (about 96 GB), and auxiliary data"
    planetiler --area=planet --download --only_download \
        --download_threads=10 --download_chunk_size_mb=1000 \
        --osm_path="$OSM_PBF" "${AUX_ARGS[@]}" --tmpdir="$PLANETILER_TMP"
fi

# ── Build, under the disk watchdog ───────────────────────────────────────

banner "Build: ${OSM_PBF#"$ROOT"/} → ${STAGE#"$ROOT"/}/${ARCHIVE}.pmtiles"
echo "  ${HEAP} heap, compressed temp files, temp in ${PLANETILER_TMP#"$ROOT"/}"
echo "  The planet took 4 h 07 min on an M1 Max with 64 GB (2026-11-25)."
echo ""

STAGED="$STAGE/${ARCHIVE}.pmtiles"
rm -f "$STAGED"
started=$(date +%s)
planetiler --osm_path="$OSM_PBF" "${AUX_ARGS[@]}" \
    --tmpdir="$PLANETILER_TMP" --compress_temp \
    --output="$STAGED" --force &
BUILD_PID=$!

stopped=false
while kill -0 "$BUILD_PID" 2>/dev/null; do
    if (($(free_gb) < WATCHDOG_GB)); then
        echo ""
        echo "Watchdog: under ${WATCHDOG_GB} GB of free disk. Stopping the build."
        kill "$BUILD_PID" 2>/dev/null || true
        stopped=true
        break
    fi
    sleep 30
done
status=0
wait "$BUILD_PID" || status=$?
if $stopped || ((status != 0)) || [[ ! -s "$STAGED" ]]; then
    rm -f "$STAGED"
    echo "Error: the build didn't complete (exit ${status}). tiles/ is unchanged."
    exit 1
fi
minutes=$((($(date +%s) - started) / 60))

# ── Name it, then move it into tiles/ ────────────────────────────────────

banner "Name and install"

# Planetiler names every archive "OpenMapTiles"; TileJSON should name ours.
# pmtiles edit rewrites the file, which needs its size again in free disk.
STAGED_CONTAINER="/data/datasets/tmp/base-global/${ARCHIVE}.pmtiles"
docker compose run --rm -T pmtiles show --metadata "$STAGED_CONTAINER" \
    | node -e '
        let s = ""; process.stdin.on("data", d => (s += d)).on("end", () => {
            const m = JSON.parse(s); m.name = process.argv[1]; process.stdout.write(JSON.stringify(m));
        });' "$ARCHIVE" > "$STAGE/metadata.json"
docker compose run --rm -T pmtiles edit -q "$STAGED_CONTAINER" \
    --metadata /data/datasets/tmp/base-global/metadata.json
rm -f "$STAGE/metadata.json"

mv -f "$STAGED" "$ROOT/tiles/${ARCHIVE}.pmtiles"

banner "Done in ${minutes} min"
echo "  tiles/${ARCHIVE}.pmtiles ($(du -h "$ROOT/tiles/${ARCHIVE}.pmtiles" | cut -f1 | tr -d ' '))"
echo ""
echo "  Restart Martin to pick it up:  docker compose restart martin"
echo "  Look at it in the preview, then upload with ./scripts/upload-tiles.sh production."
