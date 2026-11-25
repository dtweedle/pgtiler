#!/usr/bin/env bash
set -euo pipefail

# Local sandbox: the test regions, served the way production serves them, in
# the preview.
#
# Builds any test archive that's missing (the real pipeline scripts in --test
# mode), generates the test style set (styles, coverage file, sprite), loads
# both into the local worker's R2 emulation, then runs the worker on :8787 and
# the preview on :8080 pointed at it. Ctrl-C stops both.
#
# Usage:
#   ./scripts/sandbox.sh            Build missing test archives, then serve them
#   ./scripts/sandbox.sh --rebuild  Rebuild the test archives from scratch first
#
# The test regions are in regions.yaml (test-bright, test-kosciuszko; see
# docs/REGIONS.md). A local worker can't reproduce multipart ETags or the edge
# cache; use deploy-worker.sh --local-remote or dev for those. See
# docs/DEVELOPING.md.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
WORKER_DIR="$PROJECT_DIR/worker"

WORKER_PORT=8787        # fixed by deploy-worker.sh --local
PREVIEW_PORT=8080
# Both test regions in view (146–149°E, 38–36°S), with the strip of mask
# between them.
START_URL="http://localhost:${PREVIEW_PORT}/#7/-37/147.5"

# Miniflare names the local bucket after the dev environment's bucket_name in
# wrangler.toml, so read it from there rather than repeat it. Its local copy is
# reset on every start so the worker serves exactly what this script loads.
BUCKET="$(awk '/^\[\[env\.dev\.r2_buckets\]\]/ { inblock = 1; next }
               inblock && /^bucket_name/ { gsub(/"/, "", $3); print $3; exit }' "$WORKER_DIR/wrangler.toml")"
LOCAL_R2_STATE="$WORKER_DIR/.wrangler/state/v3/r2"
WORKER_LOG="$PROJECT_DIR/datasets/tmp/sandbox-worker.log"
SET_DIR="$PROJECT_DIR/build/test"

usage() {
    sed -n '/^# Usage:/,/^$/p' "$0" | sed 's/^# \{0,1\}//'
    exit "${1:-1}"
}

REBUILD=false
case "${1:-}" in
    "") ;;
    --rebuild) REBUILD=true ;;
    -h|--help) usage 0 ;;
    *) echo "Error: unknown argument '$1'."; echo; usage ;;
esac

if [[ -z "$BUCKET" ]]; then
    echo "Error: couldn't read the dev bucket_name from worker/wrangler.toml."
    exit 1
fi

banner() {
    echo ""
    echo "════════════════════════════════════════════════════════════════════"
    echo "  $1"
    echo "════════════════════════════════════════════════════════════════════"
    echo ""
}

# ── Preflight: ports ──────────────────────────────────────────────────────
# Checked before anything else, so a sandbox that can't start changes nothing.

for port in "$WORKER_PORT" "$PREVIEW_PORT"; do
    if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
        echo "Error: port $port is already in use."
        echo "  Find what's using it: lsof -nP -iTCP:$port -sTCP:LISTEN"
        exit 1
    fi
done

# The test regions and what they need, from regions.yaml (validated in full).
source "$SCRIPT_DIR/regions.sh"
read_lines TEST_IDS node "$SCRIPT_DIR/regions.ts" ids --test
read_lines TEST_TILES node "$SCRIPT_DIR/regions.ts" tiles --test
read_lines ARCHIVES node "$SCRIPT_DIR/regions.ts" archives dev

# ── Step 1: Test archives ─────────────────────────────────────────────────

banner "Step 1/3 — Test archives (${TEST_IDS[*]})"

missing() { $REBUILD || [[ ! -f "$PROJECT_DIR/tiles/$1.pmtiles" ]]; }

terrain_ids=()
contour_ids=()
for id in "${TEST_IDS[@]}"; do
    if missing "squiggly.v1.terrain.$id"; then terrain_ids+=("$id"); fi
    if missing "squiggly.v1.contours.$id"; then contour_ids+=("$id"); fi
done
build_base=false
if missing "squiggly.v1.base-test"; then build_base=true; fi

if ((${#terrain_ids[@]} + ${#contour_ids[@]} == 0)) && ! $build_base; then
    echo "  All ${#ARCHIVES[@]} test archives present — nothing to build."
    echo "  (--rebuild regenerates them.)"
else
    if ! docker info >/dev/null 2>&1; then
        echo "Error: Docker isn't running, and test archives need building."
        exit 1
    fi

    if ((${#terrain_ids[@]} + ${#contour_ids[@]} > 0)); then
        # Only the test regions' DEM tiles, not the full DEM. Also builds their VRTs.
        need_dem=false
        for tile in "${TEST_TILES[@]}"; do
            [[ -f "$PROJECT_DIR/datasets/sources/copernicus-dem/${tile}.tif" ]] || need_dem=true
        done
        for id in "${TEST_IDS[@]}"; do
            [[ -f "$PROJECT_DIR/datasets/sources/${id}-terrain.vrt" ]] || need_dem=true
        done
        if $need_dem; then "$SCRIPT_DIR/download-copernicus-dem.sh" --test; fi
    fi

    # The contour cache reuses any traced tile it finds, whatever parameters
    # traced it, so a rebuild clears the test regions' tiles from it, along with
    # their other intermediates. Other regions' cached tiles are left alone.
    if $REBUILD; then
        echo "  --rebuild: clearing the test regions' cached intermediates"
        for tile in "${TEST_TILES[@]}"; do
            rm -f "$PROJECT_DIR/datasets/tmp/contours/${tile}.geojson" \
                  "$PROJECT_DIR/datasets/tmp/contours/${tile}.geojson.partial"
        done
        for id in "${TEST_IDS[@]}"; do
            rm -f "$PROJECT_DIR/datasets/tmp/${id}-"*
        done
    fi

    for id in ${terrain_ids[@]+"${terrain_ids[@]}"}; do
        "$SCRIPT_DIR/generate-terrain-tiles.sh" --region "$id"
    done
    for id in ${contour_ids[@]+"${contour_ids[@]}"}; do
        "$SCRIPT_DIR/generate-contours.sh" --region "$id"
    done
    if $build_base; then
        # The base map reads the whole Australia extract and clips it.
        if [[ ! -f "$PROJECT_DIR/datasets/sources/australia.osm.pbf" ]]; then
            "$SCRIPT_DIR/init.sh"
        fi
        "$SCRIPT_DIR/generate-osm-tiles.sh" --test
    fi
fi

# ── Step 2: Load into the local worker ────────────────────────────────────

banner "Step 2/3 — Load into the local worker (bucket ${BUCKET})"

if [[ ! -d "$WORKER_DIR/node_modules" ]]; then
    echo "  Installing worker dependencies..."
    npm --prefix "$WORKER_DIR" install
fi

# The test style set, regenerated every start: it takes seconds.
node "$SCRIPT_DIR/generate-styles.ts" test | sed 's/^/  /'
echo ""

rm -rf "$LOCAL_R2_STATE"

put() {
    (cd "$WORKER_DIR" && npx wrangler r2 object put "${BUCKET}/$1" --file "$2" --local \
        ${3:+--content-type "$3"} >/dev/null)
}

loaded=()
for name in "${ARCHIVES[@]}"; do
    f="$PROJECT_DIR/tiles/${name}.pmtiles"
    echo "  ↑ ${name} ($(du -h "$f" | cut -f1 | tr -d ' '))"
    put "${name}.pmtiles" "$f"
    loaded+=("$name")
done

assets=()
while IFS= read -r path; do assets+=("$path"); done < <(cd "$SET_DIR" && find . -type f | sed 's|^\./||' | sort)
for path in "${assets[@]}"; do
    case "$path" in
        *.geojson) type="application/geo+json" ;;
        *.json) type="application/json" ;;
        *.png) type="image/png" ;;
        *) type="" ;;
    esac
    echo "  ↑ ${path}"
    put "$path" "$SET_DIR/$path" "$type"
done

# ── Step 3: Serve ─────────────────────────────────────────────────────────

banner "Step 3/3 — Serve"

# Stop a process and everything under it. wrangler runs workerd as a child, and
# background jobs in a script ignore Ctrl-C, so both servers are stopped here.
kill_tree() {
    local child
    for child in $(pgrep -P "$1" 2>/dev/null); do
        kill_tree "$child"
    done
    kill -TERM "$1" 2>/dev/null || true
}

cleanup() {
    trap - EXIT INT TERM
    echo ""
    echo "  Stopping the sandbox..."
    if [[ -n "${PREVIEW_PID:-}" ]]; then kill_tree "$PREVIEW_PID"; fi
    if [[ -n "${WORKER_PID:-}" ]]; then kill_tree "$WORKER_PID"; fi
    wait 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM

mkdir -p "$(dirname "$WORKER_LOG")"
"$SCRIPT_DIR/deploy-worker.sh" --local \
    --show-interactive-dev-session=false </dev/null >"$WORKER_LOG" 2>&1 &
WORKER_PID=$!

echo "  Starting the worker (log: ${WORKER_LOG#"$PROJECT_DIR"/})..."
worker_up=false
for _ in $(seq 1 90); do
    if curl -sf "http://localhost:${WORKER_PORT}/" >/dev/null 2>&1; then
        worker_up=true
        break
    fi
    if ! kill -0 "$WORKER_PID" 2>/dev/null; then break; fi
    sleep 1
done
if ! $worker_up; then
    echo "Error: the worker didn't start. Last lines of its log:"
    tail -20 "$WORKER_LOG"
    exit 1
fi

# The index must list exactly what was loaded: anything else means the reset
# above missed (e.g. Miniflare moved its state) or the allowlist hides one.
served="$(curl -sf "http://localhost:${WORKER_PORT}/" | node -e '
    let s = "";
    process.stdin.on("data", d => (s += d)).on("end", () => {
        console.log(JSON.parse(s).archives.map(a => a.name).sort().join(" "));
    });')"
expected="$(printf '%s\n' "${loaded[@]}" | sort | paste -sd ' ' -)"
if [[ "$served" != "$expected" ]]; then
    echo "Error: the worker serves [${served}] but the sandbox loaded [${expected}]."
    exit 1
fi

# And the style set must be served where the style expects it.
for path in styles/squiggly-outdoor.json coverage.geojson sprites/squiggly.json sprites/squiggly@2x.png; do
    if ! curl -sf -o /dev/null "http://localhost:${WORKER_PORT}/${path}"; then
        echo "Error: the worker doesn't serve /${path}."
        exit 1
    fi
done

echo "  Worker:  http://localhost:${WORKER_PORT}/  (${served})"
echo "  Style:   http://localhost:${WORKER_PORT}/styles/squiggly-outdoor.json"
echo "  Preview: ${START_URL}"
echo "           Stylesheets → Squiggly Outdoor shows the generated style, with the mask."
echo ""
echo "  Ctrl-C stops both."
echo ""

R2_PUBLIC_URL="http://localhost:${WORKER_PORT}" "$SCRIPT_DIR/preview.sh" "$PREVIEW_PORT" </dev/null &
PREVIEW_PID=$!
wait "$PREVIEW_PID"
