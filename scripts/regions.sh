# Sourced by the per-region shell scripts, not run directly. Gives them the
# regions config through scripts/regions.ts:
#
#   source "$SCRIPT_DIR/regions.sh"
#   parse_selection "$@"        # sets SELECTION (--region <id> | --test) and EXTRA_ARGS
#   regions ids                 # runs regions.ts with the selection; see its usage
#   read_lines REGION_IDS regions ids    # one array element per output line
#
# regions.ts validates the whole of regions.yaml first, so a broken config stops
# a script before it downloads or builds anything. Written for macOS's bash 3.2:
# no mapfile, no namerefs, and empty arrays expanded with ${a[@]+"${a[@]}"}.

REGIONS_SCRIPTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# The YAML parser is the scripts package's one dependency. Install it on first
# use, so a fresh clone needs nothing beyond node.
if [[ ! -d "$REGIONS_SCRIPTS_DIR/node_modules/yaml" ]]; then
    echo "  Installing the script tooling's dependencies (npm --prefix scripts install)..."
    npm --prefix "$REGIONS_SCRIPTS_DIR" install --silent --no-audit --no-fund >/dev/null
fi

SELECTION=()
EXTRA_ARGS=()

# Splits a script's arguments into the region selection and everything else.
parse_selection() {
    SELECTION=()
    EXTRA_ARGS=()
    while (($# > 0)); do
        case "$1" in
            --test) SELECTION+=(--test) ;;
            --region)
                if (($# < 2)); then
                    echo "Error: --region needs a region id." >&2
                    exit 1
                fi
                SELECTION+=(--region "$2")
                shift
                ;;
            --region=*) SELECTION+=(--region "${1#--region=}") ;;
            *) EXTRA_ARGS+=("$1") ;;
        esac
        shift
    done
}

# regions <command> [args]: regions.ts with the current selection appended for
# the commands that take one. Exits the script if regions.ts fails; its error
# is already on stderr.
regions() {
    local command="$1"
    shift
    local args=("$@")
    case "$command" in
        ids|tiles|box) args+=(${SELECTION[@]+"${SELECTION[@]}"}) ;;
    esac
    node "$REGIONS_SCRIPTS_DIR/regions.ts" "$command" ${args[@]+"${args[@]}"} || exit 1
}

# read_lines NAME command [args]: runs the command and stores its output lines,
# without empty ones, in the array NAME. Exits the script if the command fails.
read_lines() {
    local name="$1"
    shift
    local output line
    output="$("$@")" || exit 1
    eval "$name=()"
    while IFS= read -r line; do
        [[ -n "$line" ]] && eval "$name+=(\"\$line\")"
    done <<< "$output"
}

# Whether the selection is test regions only: --test, or --region naming one.
selection_is_test() {
    local test_ids id
    if [[ " ${SELECTION[*]-} " == *" --test "* ]]; then return 0; fi
    if [[ "${SELECTION[0]-}" != "--region" ]]; then return 1; fi
    test_ids="$(node "$REGIONS_SCRIPTS_DIR/regions.ts" ids --test 2>/dev/null)" || return 1
    for id in $test_ids; do
        [[ "$id" == "${SELECTION[1]}" ]] && return 0
    done
    return 1
}
