#!/usr/bin/env bash
set -euo pipefail

# Deploy or run the Cloudflare Worker that serves tiles out of the R2 PMTiles
# archives.
#
# The worker reads the archives server-side and returns one response per tile,
# so browsers never issue Range requests against R2 (which is what made the
# cached responses unreliable). See docs/CACHING.md.
#
# Prerequisites:
#   1. A Cloudflare account with the R2 bucket already created and populated
#      (./scripts/upload-tiles.sh)
#   2. npx wrangler login   — or set CLOUDFLARE_API_TOKEN
#
# Usage:
#   ./scripts/deploy-worker.sh dev            Deploy the dev worker (dev.tweed.nz)
#   ./scripts/deploy-worker.sh production     Deploy the production worker
#   ./scripts/deploy-worker.sh production --dry-run   Build and list the bindings, deploy nothing
#   ./scripts/deploy-worker.sh --local        Run locally against a local R2 emulation
#   ./scripts/deploy-worker.sh --local-remote [dev|production]
#                                             Run locally against a real bucket, read-only
#                                             (dev's by default)
#
# Arguments after --local, or after --local-remote's target, are passed on to
# `wrangler dev`.
#
# dev and production run the same code and vars, but each reads its own bucket:
# dev's holds only the sandbox's test data, production's the real archives. They
# never share a file. `--local-remote production` runs new worker code against
# production's real archives before deploying it; the worker never writes, so it
# can't change them. See openspec/specs/serving/environments.
#
# ALLOWED_ARCHIVES, the archives the worker may serve, is generated from
# regions.yaml on every run and passed to wrangler with --var: both base maps,
# every region's terrain and contours, and the still_served names users' maps
# still request. It isn't written in wrangler.toml. See docs/REGIONS.md.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
WORKER_DIR="$PROJECT_DIR/worker"

MODE="${1:-}"
shift || true
DEV_ARGS=("$@")

usage() {
    sed -n '/^# Usage:/,/^$/p' "$0" | sed 's/^# \{0,1\}//'
    exit "${1:-1}"
}

case "$MODE" in
    dev|production|--local|--local-remote) ;;
    -h|--help) usage 0 ;;
    "") echo "Error: no target given."; echo; usage ;;
    *)  echo "Error: unknown target '$MODE'."; echo; usage ;;
esac

if ! command -v npm &>/dev/null; then
    echo "Error: npm is not installed (needed for wrangler)."
    exit 1
fi

if [[ ! -d "$WORKER_DIR/node_modules" ]]; then
    echo "Installing worker dependencies..."
    npm --prefix "$WORKER_DIR" install
fi

# Deploy targets take one extra argument, --dry-run, and nothing else, so a
# mistyped flag can't fall through to a real deploy.
DRY_RUN=false
if [[ "$MODE" == "dev" || "$MODE" == "production" ]]; then
    for arg in ${DEV_ARGS[@]+"${DEV_ARGS[@]}"}; do
        if [[ "$arg" == "--dry-run" ]]; then
            DRY_RUN=true
        else
            echo "Error: '$arg' isn't accepted with $MODE; only --dry-run is."
            exit 1
        fi
    done
fi

# The allowlist, from regions.yaml (validated in full first).
source "$SCRIPT_DIR/regions.sh"
read_lines ALLOWED node "$SCRIPT_DIR/regions.ts" allowlist
ALLOWED_ARCHIVES="$(IFS=,; echo "${ALLOWED[*]}")"
VAR_ARGS=(--var "ALLOWED_ARCHIVES:${ALLOWED_ARCHIVES}")

# Never deploy code that doesn't compile or pass its tests.
if [[ "$MODE" == "dev" || "$MODE" == "production" ]]; then
    echo "Running typecheck and tests before deploying..."
    npm --prefix "$WORKER_DIR" run --silent typecheck
    npm --prefix "$WORKER_DIR" run --silent test
    echo ""
fi

banner() {
    echo ""
    echo "════════════════════════════════════════════════════════════════════"
    echo "  $1"
    echo "════════════════════════════════════════════════════════════════════"
    echo ""
    echo "  Allowed archives (regions.yaml):"
    printf '    %s\n' "${ALLOWED[@]}"
    echo ""
}

# wrangler deploy, or with --dry-run a build that lists the bindings and deploys nothing.
deploy() {
    if $DRY_RUN; then
        npx --prefix "$WORKER_DIR" wrangler deploy --cwd "$WORKER_DIR" --env "$1" "${VAR_ARGS[@]}" --dry-run
        echo ""
        echo "  Dry run: nothing was deployed."
    else
        npx --prefix "$WORKER_DIR" wrangler deploy --cwd "$WORKER_DIR" --env "$1" "${VAR_ARGS[@]}"
    fi
}

case "$MODE" in
    dev)
        banner "Deploying tile worker → dev"
        deploy dev
        $DRY_RUN && exit 0
        echo ""
        echo "  Verify (wrangler printed the URL above):"
        echo "    curl -s https://dev.tweed.nz/ | head -20"
        echo ""
        echo "  Edge caching works here — X-Tile-Cache goes miss then hit."
        echo ""
        echo "  Logs:  npx wrangler tail --env dev   (from worker/)"
        echo ""
        ;;
    production)
        banner "Deploying tile worker → PRODUCTION"
        deploy production
        $DRY_RUN && exit 0
        echo ""
        echo "  Logs:  npx wrangler tail --env production   (from worker/)"
        echo ""
        ;;
    --local|--local-remote)
        banner "Running tile worker locally"
        echo "  http://localhost:8787/                                      — archive index"
        echo "  http://localhost:8787/{archive}.json                        — TileJSON"
        echo "  http://localhost:8787/{archive}/{version}/{z}/{x}/{y}.{ext} — tiles"
        echo ""
        if [[ "$MODE" == "--local" ]]; then
            echo "  Local R2 emulation — load the test archives and serve them with:"
            echo "    ./scripts/sandbox.sh"
            echo ""
            echo "  Note: local objects get single-part MD5 ETags. Uploaded archives"
            echo "  are multipart — use --local-remote to exercise those."
            echo ""
            # Without --local-upstream, wrangler presents requests as arriving on
            # the dev route (dev.tweed.nz), and TileJSON would send clients there
            # for tiles instead of to this local worker.
            # ${a[@]+...} because bash 3.2 treats an empty array as unbound under set -u
            npx --prefix "$WORKER_DIR" wrangler dev --cwd "$WORKER_DIR" --env dev \
                --port 8787 --local-upstream localhost:8787 "${VAR_ARGS[@]}" \
                ${DEV_ARGS[@]+"${DEV_ARGS[@]}"}
        else
            # An optional first argument picks the bucket: dev's (the default) or
            # production's. Anything after it goes to wrangler dev.
            REMOTE_ENV="dev"
            if [[ "${DEV_ARGS[0]:-}" == "dev" || "${DEV_ARGS[0]:-}" == "production" ]]; then
                REMOTE_ENV="${DEV_ARGS[0]}"
                DEV_ARGS=(${DEV_ARGS[@]+"${DEV_ARGS[@]:1}"})
            fi
            echo "  Reading the REAL ${REMOTE_ENV} bucket, read-only (real multipart ETags)."
            echo ""
            npx --prefix "$WORKER_DIR" wrangler dev --cwd "$WORKER_DIR" --env "$REMOTE_ENV" \
                --remote --port 8787 "${VAR_ARGS[@]}" ${DEV_ARGS[@]+"${DEV_ARGS[@]}"}
        fi
        ;;
esac
