#!/usr/bin/env bash
set -euo pipefail

# Local sandbox: the test area, served by the real tile worker, in the preview.
#
# Builds any test archive that's missing (the real pipeline scripts in --test
# mode), loads the test archives into the local worker's R2 emulation, then runs
# the worker on :8787 and the preview on :8080 pointed at it. Ctrl-C stops both.
#
# Usage:
#   ./scripts/sandbox.sh            Build missing test archives, then serve them
#   ./scripts/sandbox.sh --rebuild  Rebuild the test archives from scratch first
#
# A local worker can't reproduce multipart ETags or the edge cache; use
# deploy-worker.sh --local-remote or dev for those. See docs/DEVELOPING.md.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
WORKER_DIR="$PROJECT_DIR/worker"

source "$SCRIPT_DIR/test-config.sh"

WORKER_PORT=8787        # fixed by deploy-worker.sh --local
PREVIEW_PORT=8080
# The middle of the test tile (146–147°E, 37–36°S), at a zoom that shows all of
# it. Bright itself sits on the tile's eastern edge.
START_URL="http://localhost:${PREVIEW_PORT}/#8.5/-36.5/146.5"

# The dev environment's bucket_name in worker/wrangler.toml (Miniflare names the
# local bucket after it), and where Miniflare keeps its local copy. Reset on
# every start so the worker serves exactly what this script loads.
BUCKET="squiggly-maps-dev"
LOCAL_R2_STATE="$WORKER_DIR/.wrangler/state/v3/r2"
WORKER_LOG="$PROJECT_DIR/datasets/tmp/sandbox-worker.log"

DEM_TILE="$PROJECT_DIR/datasets/sources/copernicus-dem/${TEST_TILE}.tif"
TEST_VRT="$PROJECT_DIR/datasets/sources/australia-terrain${TEST_SUFFIX}.vrt"
TERRAIN_ARCHIVE="$PROJECT_DIR/tiles/squiggly.v1.terrain${TEST_SUFFIX}.pmtiles"
CONTOURS_ARCHIVE="$PROJECT_DIR/tiles/squiggly.v1.contours${TEST_SUFFIX}.pmtiles"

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

# ── Step 1: Test archives ─────────────────────────────────────────────────

banner "Step 1/3 — Test archives"

build_terrain=false
build_contours=false
if $REBUILD || [[ ! -f "$TERRAIN_ARCHIVE" ]]; then build_terrain=true; fi
if $REBUILD || [[ ! -f "$CONTOURS_ARCHIVE" ]]; then build_contours=true; fi

if ! $build_terrain && ! $build_contours; then
    echo "  Test terrain and contour archives present — nothing to build."
    echo "  (--rebuild regenerates them.)"
else
    if ! docker info >/dev/null 2>&1; then
        echo "Error: Docker isn't running, and the test archives need building."
        exit 1
    fi

    # Only the test tile, not the full DEM. Also builds the test VRTs.
    if [[ ! -f "$DEM_TILE" || ! -f "$TEST_VRT" ]]; then
        "$SCRIPT_DIR/download-copernicus-dem.sh" --test
    fi

    # The contour pipeline reuses any per-tile output it finds, whatever
    # parameters made it, so a rebuild has to clear it to take effect.
    if $REBUILD; then
        echo "  --rebuild: clearing cached test intermediates"
        rm -rf "$PROJECT_DIR/datasets/tmp/contours${TEST_SUFFIX}" \
               "$PROJECT_DIR/datasets/tmp/smoothed-dem${TEST_SUFFIX}"
    fi

    if $build_terrain; then "$SCRIPT_DIR/generate-terrain-tiles.sh" --test; fi
    if $build_contours; then "$SCRIPT_DIR/generate-contours.sh" --test; fi
fi

# ── Step 2: Load into the local worker ────────────────────────────────────

banner "Step 2/3 — Load into the local worker"

if [[ ! -d "$WORKER_DIR/node_modules" ]]; then
    echo "  Installing worker dependencies..."
    npm --prefix "$WORKER_DIR" install
fi

rm -rf "$LOCAL_R2_STATE"

loaded=()
for f in "$PROJECT_DIR"/tiles/squiggly.v1.*"${TEST_SUFFIX}".pmtiles; do
    [[ -f "$f" ]] || continue
    name="$(basename "$f" .pmtiles)"
    echo "  ↑ ${name} ($(du -h "$f" | cut -f1 | tr -d ' '))"
    (cd "$WORKER_DIR" && npx wrangler r2 object put "${BUCKET}/${name}.pmtiles" \
        --file "$f" --local >/dev/null)
    loaded+=("$name")
done

if [[ ${#loaded[@]} -eq 0 ]]; then
    echo "Error: no test archives in tiles/ to load."
    exit 1
fi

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

echo "  Worker:  http://localhost:${WORKER_PORT}/  (${served})"
echo "  Preview: ${START_URL}"
echo ""
echo "  Ctrl-C stops both."
echo ""

R2_PUBLIC_URL="http://localhost:${WORKER_PORT}" "$SCRIPT_DIR/preview.sh" "$PREVIEW_PORT" </dev/null &
PREVIEW_PID=$!
wait "$PREVIEW_PID"
