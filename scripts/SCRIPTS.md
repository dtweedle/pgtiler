# scripts/

Shell scripts for downloading data, generating tiles, and running local services. All processing tools run inside Docker containers — no local GDAL, tippecanoe, or Python geospatial installs needed.

Newer tooling is TypeScript, run with plain `node` (25 or later, which strips types itself, so there's no build step). It lives in this directory's own npm package, `package.json`, whose one dependency is the YAML parser: install it with `npm --prefix scripts install` and test it with `npm --prefix scripts test`.

## Scripts

| Script | What it does |
|--------|-------------|
| `init.sh` | Creates the `datasets/` and `tiles/` directories and downloads the OSM extract. The DEM is a separate download |
| `download-osm-base-vectors.sh` | Downloads the Australia OSM extract from Geofabrik |
| `download-copernicus-dem.sh` | Downloads the Copernicus GLO-30 DEM tiles inside the selected regions' rectangles (`--region <id>`, `--test`, or every production region; 868 for `australia`) from AWS S3 with the AWS CLI on the host (no account needed), skipping any already present, then runs `build-vrts.sh` with the same selection. `--dry-run` lists the selection and stops |
| `build-vrts.sh` | Builds `datasets/sources/<region>-terrain.vrt` for each selected region, over the DEM tiles on disk inside its rectangles; the terrain pipeline reads it. Contours read the GeoTIFFs directly |
| `regions.sh` | Sourced by the per-region scripts, not run directly: parses `--region <id>` / `--test`, calls `regions.ts`, and installs the scripts package on first use |
| `generate-osm-tiles.sh` | Without `--test`: the global base map, `squiggly.v1.base-global.pmtiles`, from the OSM planet. It downloads the planet if missing, then runs a pinned, checksum-verified Planetiler natively on Java 25+ (32 GB heap), after checking Java and 250 GB of free disk, under a watchdog that stops it below 20 GB free. It names the result and moves it into `tiles/` only once complete. About 5.5 h with the download. `OSM_PBF` and `ARCHIVE` override the input and output name, for testing. With `--test`: `squiggly.v1.base-test.pmtiles`, the Australia extract clipped to the test regions, in Docker |
| `generate-contours.sh` | For each selected region (`--region <id>`, `--test`, or every production region): smooths each of its DEM tiles with a cubic-spline resample, traces 20 m contour lines (parallel), and cuts the region's lines into vector tiles with tippecanoe → `squiggly.v1.contours.<region>.pmtiles`. Traced lines are cached per DEM tile in `datasets/tmp/contours/`, shared by every region; delete a tile's GeoJSON there to retrace it after changing a parameter |
| `generate-terrain-tiles.sh` | For each selected region (`--region <id>`, `--test`, or every production region): merges its VRT over the region's box on the DEM's pixel grid to a clean GeoTIFF, encodes RGB terrain tiles (terrarium) with rio-rgbify, sets name/attribution/bounds, converts with its temp file in `datasets/tmp/` → `squiggly.v1.terrain.<region>.pmtiles`. `RGBIFY_WORKERS=N` sets the worker count (default: Docker's CPUs). The conversion takes hours at full scale: see [GENERATION.md](../docs/GENERATION.md#problem-1--no-index-on-the-tiles-table) |
| `check-terrain.ts` | `node scripts/check-terrain.ts --region <id>` (or a path). Checks a region's terrain MBTiles, read-only, before conversion/upload: metadata, coverage per zoom, decoded heights at the region's spot heights and sea points from `regions.yaml`, 256 m-boundary spike scan. `--at LAT,LON` adds a point, `--sample N` scans more tiles. Exits 1 if anything is flagged. Needs only node |
| `terrain-extent.ts` | Used by `generate-terrain-tiles.sh`: reads a VRT's `gdalinfo -json` and prints the region's box snapped onto the DEM's pixel grid, for `gdalwarp -te`/`-tr` |
| `regions.ts` | `node scripts/regions.ts <command>`. Validates `regions.yaml` and prints what a shell script needs from a region selection (`--region <id>`, `--test`, or neither), one value per line: `check`, `ids`, `tiles` (Copernicus DEM tile names), `box`, `archives <dev\|production>` (production: `squiggly.v1.base-global` and the production regions' archives), `allowlist`. Exits 1 on a broken config or selection, 2 on bad usage. `REGIONS_FILE` reads another config. See [REGIONS.md](../docs/REGIONS.md) |
| `generate-styles.ts` | `node scripts/generate-styles.ts <production\|dev\|test> [--host <url>] [--out <dir>]`. Writes a style set to `build/<set>/`: the styles generated from the templates in `styles/` (one terrain and contour source per region, the "no map here" mask, no 3D), `coverage.geojson`, and the `squiggly` sprite at 1× and 2×. `test` defaults to `http://localhost:8787`; the others need `--host`. See [REGIONS.md](../docs/REGIONS.md#generated-styles) |
| `lib/` | The TypeScript modules behind those commands, each with its `*.test.ts`: `regions.ts` (loading, validation, selection, tiles, archive names), `coverage.ts` (the mask and region outlines), `sprite.ts` and `png.ts` (the sprite sheets), `styles.ts` (style generation) |
| `preview.sh` | Starts a local HTTP server for the preview page. `R2_PUBLIC_URL=<url> ./scripts/preview.sh` points it at a deployed worker |
| `sandbox.sh` | The test regions, served the way production serves them. Builds any missing test archive (fetching only the test regions' DEM tiles, and the OSM extract, if needed), generates the test style set, resets the local worker's R2 emulation and loads both into it, then runs the worker on :8787 and the preview on :8080 against it. Ctrl-C stops both. `--rebuild` clears the test regions' cached intermediates and regenerates the archives |
| `upload-tiles.sh` | `upload-tiles.sh dev\|production`. Uploads the archives `regions.yaml` assigns to that environment, and nothing else in `tiles/`: `dev` gets `squiggly.v1.base-test` and the test regions' archives, in the dev bucket; `production` gets `squiggly.v1.base` and the other regions' archives, in the production bucket. Always multipart (64 MB parts, even for small files), so dev's ETags take production's form. Keeps the Mac awake while it runs, since a sleeping Mac stalls an upload and a multipart upload can't resume. Extra arguments, such as `--dry-run`, go to rclone |
| `deploy-worker.sh` | Deploys the Cloudflare Worker in `worker/` that serves tiles from those archives, after its typecheck and tests pass, with `ALLOWED_ARCHIVES` generated from `regions.yaml`. Takes `dev` \| `production` (each also with `--dry-run`, which lists the bindings and deploys nothing) \| `--local` \| `--local-remote`; arguments after the local modes go to `wrangler dev`. Production serves on `maps.tweed.nz` (see [worker/README.md](../worker/README.md#custom-domain)) |
| `upload-style.sh` | `upload-style.sh dev\|production`. Generates that environment's style set with `generate-styles.ts` (its regions, on `DEV_URL` or `PRODUCTION_URL`), checks the environment's worker serves every archive the style reads, then uploads `styles/squiggly-outdoor.json`, `coverage.geojson` and the sprite sheets to its bucket. Stops before uploading anything if an archive isn't served yet |
| `environment.sh` | Sourced by both upload scripts, not run directly: takes `dev` or `production`, reads that environment's bucket and URL from `.env`, and refuses anything missing or ambiguous before uploading |

## Running order

```bash
# 1. Download source data
./scripts/init.sh                      # directories + OSM extract
./scripts/download-copernicus-dem.sh   # DEM tiles, then builds the VRTs

# 2. Generate tiles (independent of each other; only terrain needs the VRTs)
./scripts/generate-osm-tiles.sh
./scripts/generate-contours.sh
./scripts/generate-terrain-tiles.sh

# 3. Restart Martin + preview
docker compose restart martin
./scripts/preview.sh
```

For a quick look at the test area through the real worker instead, skip all of
the above and run `./scripts/sandbox.sh`.

## Test mode

All generation scripts accept `--test`. The DEM download, VRTs, terrain and contours build the two test regions from `regions.yaml` (`test-bright`, `test-kosciuszko`: three DEM tiles), with outputs named after them (e.g. `squiggly.v1.terrain.test-bright.pmtiles`); the DEM download fetches just those tiles, so test mode doesn't need the full download. The base map is clipped to the test regions' combined box, as `squiggly.v1.base-test`. The per-region scripts also take `--region <id>` for any one region.

```bash
./scripts/download-copernicus-dem.sh --test   # only needed if the full DEM isn't downloaded
./scripts/build-vrts.sh --test
./scripts/generate-contours.sh --test
./scripts/generate-terrain-tiles.sh --test
./scripts/generate-osm-tiles.sh --test
```

## Adding a new script

Follow the existing pattern: `set -euo pipefail`, resolve `PROJECT_DIR` from `SCRIPT_DIR`, use `docker compose run --rm <service>` for processing tools, and include progress logging. For `--test` and `--region <id>`, source `regions.sh` and call `parse_selection "$@"`; `regions ids`, `regions tiles` and `regions box` then follow the selection.

New logic beyond calling tools goes in TypeScript under `lib/`, with tests beside it. Keep it erasable TypeScript, which plain `node` can run: no enums, namespaces or parameter properties, and relative imports ending in `.ts`.

For why each pipeline is shaped the way it is — parameter rationale, rejected
approaches, known gaps — see [docs/GENERATION.md](../docs/GENERATION.md).
