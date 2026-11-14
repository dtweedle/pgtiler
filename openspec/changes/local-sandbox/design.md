## Context

Everything the sandbox needs exists in pieces:

- **The test outputs.** `generate-terrain-tiles.sh --test` and `generate-contours.sh --test` build archives for the single Bright DEM tile. Today they're 97 MB of terrain and 16 MB of contours. The only way to get the DEM tile is the full 868-tile download.
- **The local worker.** `deploy-worker.sh --local` runs `wrangler dev --env dev`, the real worker code against Miniflare's local R2 emulation, stored under `worker/.wrangler/state/v3/r2`. The dev environment's allowlist already includes the three `-test` archives and its `CORS_ORIGIN` is `*`. The emulation is filled by hand, one `wrangler r2 object put --local` per archive, as `docs/DEVELOPING.md` describes.
- **The worker's index.** `GET /` returns `{ archives: [{ name, tilejson, tiles }] }` for every allowed archive in the bucket. Each TileJSON carries `vector_layers` for vector archives, and the tile extension in its `tiles` URL (`mvt`, `png`, `webp`).
- **The preview.** `preview.sh` writes `R2_PUBLIC_URL` into `preview/config.js` and serves `preview/` with `python3 -m http.server`. The page already uses `hash: true`, so a URL like `#10/-36.73/146.96` sets the view. Its worker options are four hard-coded entries for the full-size archive names (`squiggly.v1.base`, `.contours`, `.terrain` ×2), which is why it shows nothing against a worker holding only test archives.

Checked in wrangler 4.118's source: the 300 MiB object-size limit applies only to remote uploads. Local puts stream into Miniflare without a size check, so larger test archives later (the 2×2 test region) can still be loaded locally.

## Goals / Non-Goals

**Goals:**
- One command from a checkout with Docker and npm to a map of the test area served by the real worker code.
- No hand-seeding, and nothing hard-coded in the preview about which archives exist.
- Work today with the `-test` archives, and keep working as `regional-terrain` and `worker-static-assets` land.

**Non-Goals:**
- Progress or status reporting for downloads and builds.
- Automated, business-case or visual tests.
- Reproducing what only real R2 and the edge do: multipart ETags and the edge cache across PoPs. `--local-remote` and dev keep covering those.
- Removing Martin or its preview options.
- Reaching the sandbox from other devices on the network.

## Decisions

### 1. A shell script that runs the existing scripts in order

`scripts/sandbox.sh` follows the pattern in `scripts/SCRIPTS.md`: `set -euo pipefail`, `PROJECT_DIR` from `SCRIPT_DIR`, progress banners. It only runs existing scripts, so there is no logic needing TypeScript. Any later logic beyond orchestration, such as reading the regions config, goes in TypeScript per the project's scripting preference.

Order:
1. Check that ports 8787 and 8080 are free (decision 6).
2. Make the test outputs available (decisions 2 and 3).
3. Reset the local bucket and load the test archives (decision 4).
4. Start the worker in the background and wait until `GET /` answers.
5. Run `preview.sh` with `R2_PUBLIC_URL=http://localhost:8787`, after printing `http://localhost:8080/#8.5/-36.5/146.5`: the middle of the test tile, with all of it in view. Bright sits on the tile's eastern edge, so centring on it would leave half the screen without data.

### 2. Build only what's missing; `--rebuild` clears test intermediates first

A test archive missing from `tiles/` is built by its existing `--test` script. With `--rebuild` every test archive is rebuilt, after deleting the test intermediates in `datasets/tmp/` that a script would otherwise reuse. The important one is `datasets/tmp/contours-test/`: the contour pipeline skips any DEM tile whose GeoJSON exists, whatever parameters made it, so without clearing it a changed interval would silently not apply.

The sandbox builds terrain and contours only. The base map comes from OpenFreeMap, and building `base-test` needs the 0.9 GB OSM extract. If `squiggly.v1.base-test.pmtiles` exists it is loaded like any other test archive.

Alternative: always rebuild. Rejected: terrain alone takes about 25 s on one tile, and much longer on the 2×2 test region later. Starting the sandbox to look at a style change shouldn't pay that.

### 3. A `--test` mode on the DEM download

`download-copernicus-dem.sh --test` fetches only `TEST_TILE` from `test-config.sh` with the same `aws s3 cp --no-sign-request`, skipping it if present, then runs `build-vrts.sh --test`. The sandbox calls it whenever the test tile or the test VRT is missing.

Alternative: the sandbox fetches the tile itself. Rejected: every other pipeline script already has a `--test` mode, and `regional-terrain` will make the download take a region, which subsumes this neatly.

### 4. Reset the local bucket on every start, then load `tiles/*-test.pmtiles`

Before loading, the sandbox deletes `worker/.wrangler/state/v3/r2`, so the worker serves exactly what was just loaded: no archive left over from an earlier session or from manual seeding. Each test archive is then put with `wrangler r2 object put squiggly-maps-v1/<name>.pmtiles --file … --local`. Full-size archives are never loaded; they're tens of GB.

Re-loading about 130 MB each start takes seconds. The cache directory next to it is left alone. Tile cache keys include the version, which only changes when an archive's bytes change, so stale hits aren't possible.

Selecting archives by the `-test` suffix is the one place that knows what "test" means. `regional-terrain` replaces it with its test regions' archive names.

### 5. The preview builds its worker options from the index

When `R2_URL` is set, the preview fetches `${R2_URL}/`, then each archive's TileJSON, and classifies it:

| TileJSON | Group |
|---|---|
| `mvt` tiles with a `contours` vector layer | Contours |
| other `mvt` tiles | Maps (a base map, styled with the existing outdoor style builder) |
| `png` / `webp` tiles | Hillshade and Terrain (`raster-dem`, terrarium, 512 px) |

Option values are keyed by archive name, replacing the fixed `r2` keys, and the four hard-coded worker options go. If the index can't be fetched, the worker sections show "worker unreachable" and the rest of the sidebar works as before. Pointed at dev, the same code lists dev's archives, so nothing is lost there.

Alternative: add `-test` entries next to the hard-coded ones. Rejected: every new region would need another edit, which is the problem regions are meant to remove.

### 6. Process lifecycle

The worker runs through `deploy-worker.sh --local`, so local mode stays defined in one place. It runs in the background with `--show-interactive-dev-session=false` passed through, or by calling wrangler directly with the same arguments if the script can't pass flags through. Both the worker and the preview run in the background while the script `wait`s on the preview. A trapped signal interrupts `wait` immediately, whereas a foreground child would delay the trap until it exits. An `EXIT`/`INT`/`TERM` trap then stops each one's whole process tree, children first, so wrangler's child `workerd` stops with it. Process groups would need job control (`set -m`), which a non-interactive script can't rely on, and background jobs in a script ignore Ctrl-C anyway, so the trap has to do the stopping.

`deploy-worker.sh --local` passes `--local-upstream localhost:8787`. Without it, `wrangler dev --env dev` presents requests as arriving on the dev route's host (`dev.tweed.nz`), so TileJSON sent clients to the real dev worker for tiles. That affected any local run, not just the sandbox.

Ports are checked before anything else, so a sandbox that can't start never builds or resets anything.

### 7. What later changes add

- **`regional-terrain`:** the test regions replace the `-test` suffix in decision 4 and the single-tile download in decision 3. Their generated style and coverage file join the loaded set.
- **`worker-static-assets`:** the style, coverage file and sprite become worker routes, so the sandbox can load them into the local bucket and the preview's stylesheet option can read them from the local worker.

Each of those changes updates this capability's spec when it lands.

## Risks / Trade-offs

- [Miniflare's state layout changes in a wrangler upgrade, so resetting `v3/r2` misses] → The sandbox checks the worker's index after loading and fails if it lists anything other than the archives it loaded.
- [The worker in the background outlives the script, e.g. after a `kill -9`] → The port check on the next start names port 8787. `lsof -i :8787` finds it.
- [Building test archives needs Docker running] → The script checks Docker before building, and only when there is something to build.
- [Local tile caching hides a rebuilt archive] → No action needed: a rebuilt archive gets a new ETag, so a new version and new URLs.
- [The test DEM tile is downloaded on its own, so the full VRTs are rebuilt over one tile] → `build-vrts.sh --test` also rebuilds the full VRTs from whatever is on disk (a known quirk recorded in the `sandbox` spec). A full download rebuilds them properly; the full terrain build reads its VRT, so running it before the full download would build one tile. This is unchanged from running `build-vrts.sh --test` today.
