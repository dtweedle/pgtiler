# Sourced by the publishing scripts (upload-tiles.sh, upload-style.sh) — not run
# directly. Picks the environment named by its first argument and sets:
#
#   ENVIRONMENT    dev | production
#   R2_REMOTE      rclone remote (default: r2)
#   TARGET_BUCKET  that environment's bucket
#   TARGET_URL     that environment's worker host, no trailing slash
#
# Everything ambiguous is refused before anything is uploaded: no environment,
# an unknown one, an .env from before the buckets were split, or a missing
# bucket or URL. There is deliberately no default environment.
#
#   source "$SCRIPT_DIR/environment.sh" "${1:-}"

ENVIRONMENT="${1:-}"

case "$ENVIRONMENT" in
    dev|production) ;;
    "")
        echo "Error: no environment given. Name one: dev or production."
        echo "  dev        — the test data, served on DEV_URL (dev.tweed.nz)"
        echo "  production — the real archives, served on PRODUCTION_URL (maps.tweed.nz)"
        exit 1
        ;;
    *)
        echo "Error: unknown environment '$ENVIRONMENT'. Name one: dev or production."
        exit 1
        ;;
esac

if [[ -f "$PROJECT_DIR/.env" ]]; then
    # shellcheck disable=SC1091
    source "$PROJECT_DIR/.env"
fi

R2_REMOTE="${R2_REMOTE:-r2}"

# An .env from before dev and production had separate buckets: refuse rather
# than guess which environment its single bucket was meant for.
if [[ -n "${R2_BUCKET:-}" && -z "${R2_BUCKET_DEV:-}" && -z "${R2_BUCKET_PRODUCTION:-}" ]]; then
    echo "Error: .env sets R2_BUCKET, but the bucket is now set per environment."
    echo "  Replace it with R2_BUCKET_DEV and R2_BUCKET_PRODUCTION, and add"
    echo "  DEV_URL and PRODUCTION_URL. See .env.example."
    exit 1
fi

if [[ "$ENVIRONMENT" == "dev" ]]; then
    bucket_var="R2_BUCKET_DEV"
    url_var="DEV_URL"
else
    bucket_var="R2_BUCKET_PRODUCTION"
    url_var="PRODUCTION_URL"
fi
TARGET_BUCKET="${!bucket_var:-}"
TARGET_URL="${!url_var:-}"

for var in "$bucket_var" "$url_var"; do
    if [[ -z "${!var:-}" ]]; then
        echo "Error: $var is not set for the $ENVIRONMENT environment. See .env.example."
        exit 1
    fi
done

# Trailing slashes would produce '//squiggly.v1.base.json' in source URLs.
TARGET_URL="${TARGET_URL%/}"

if ! command -v rclone &>/dev/null; then
    echo "Error: rclone is not installed."
    echo "  brew install rclone, then configure it for R2 (see scripts/upload-tiles.sh)."
    exit 1
fi

if ! rclone listremotes | grep -q "^${R2_REMOTE}:$"; then
    echo "Error: rclone remote '${R2_REMOTE}' not found."
    echo "  Run 'rclone config' to set it up (see scripts/upload-tiles.sh)."
    exit 1
fi

echo "  Environment: ${ENVIRONMENT} → ${R2_REMOTE}:${TARGET_BUCKET} (${TARGET_URL})"
