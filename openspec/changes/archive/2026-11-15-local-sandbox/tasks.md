# Tasks

## 1. Test-only DEM download

- [x] 1.1 Add `--test` to `scripts/download-copernicus-dem.sh`: source `test-config.sh`, fetch only `TEST_TILE` with `aws s3 cp --no-sign-request` (skip if present), then run `build-vrts.sh --test`. Verify: with the test tile moved out of `datasets/sources/copernicus-dem/`, `--test` downloads only that file and writes `datasets/sources/australia-terrain-test.vrt`; a second run downloads nothing.
- [x] 1.2 Document the new mode in `scripts/SCRIPTS.md` (script table and the test-mode list) and in `docs/DEVELOPING.md` "1 · Test mode", noting it avoids the full download. Verify the documented command runs as written.

## 2. Preview options from the worker index

- [x] 2.1 In `preview/index.html`, when `R2_URL` is set, fetch `${R2_URL}/` and each archive's TileJSON, and classify each archive per design decision 5 (contours / maps / raster). Verify with `R2_PUBLIC_URL=https://dev.tweed.nz ./scripts/preview.sh`: the sidebar lists dev's archives in the right groups. Dev holds only the full archives, because the upload skips test ones; the test archives are checked through the sandbox in 3.5.
- [x] 2.2 Replace the fixed `r2` entries in `BASEMAPS`, `CONTOUR_LAYERS`, `HILLSHADE_LAYERS` and `TERRAIN_SOURCES` with per-archive entries keyed by archive name, and remove the four hard-coded worker options. Verify every listed option renders against dev, and switching between two contour or hillshade options removes the previous layer.
- [x] 2.3 Show "worker unreachable" in the worker sections when the index fetch fails, leaving the other options working. Verify with `R2_PUBLIC_URL=http://localhost:9` (nothing listening).
- [x] 2.4 Update `preview/PREVIEW.md` "How it works": worker options come from the worker's index, not fixed names. Verify the description matches the sidebar against dev.

## 3. The sandbox script

- [x] 3.1 Create `scripts/sandbox.sh` following `scripts/SCRIPTS.md`'s conventions, with `--rebuild` and `-h`, and a port check for 8787 and 8080 that runs before anything else. Verify: with `python3 -m http.server 8080` running elsewhere, the sandbox exits non-zero naming port 8080 and changes nothing on disk.
- [x] 3.2 Add the build step:
  - Call `download-copernicus-dem.sh --test` if the test tile or test VRT is missing.
  - Run `generate-terrain-tiles.sh --test` / `generate-contours.sh --test` for whichever test archive is missing, checking Docker only when something needs building.
  - With `--rebuild`, delete the test intermediates in `datasets/tmp/` (at least `contours-test/`) and rebuild both.

  Verify:
  - With both archives present, no generation script runs.
  - With only the contour archive deleted, only contours rebuild.
  - `--rebuild` regenerates the test contour GeoJSON (new timestamps in `datasets/tmp/contours-test/`).
- [x] 3.3 Add the load step: delete `worker/.wrangler/state/v3/r2`, then `wrangler r2 object put squiggly-maps-v1/<name>.pmtiles --file … --local` for each `tiles/*-test.pmtiles`. Verify: after a manual put of a non-test object, a sandbox start leaves the worker's index listing exactly the test archives.
- [x] 3.4 Start the worker in the background through `deploy-worker.sh --local` without the interactive dev session. Wait until `GET http://localhost:8787/` answers, failing after a timeout. Fail if the index lists anything other than the loaded archives. Add an `EXIT`/`INT`/`TERM` trap that stops the worker's process group. Verify: Ctrl-C leaves nothing listening on 8787 or 8080 (`lsof -i :8787 -i :8080`).
- [x] 3.5 Print `http://localhost:8080/#8.5/-36.5/146.5` (the test tile), then run `preview.sh` with `R2_PUBLIC_URL=http://localhost:8787`. Verify: the URL shows the whole test tile over the OpenFreeMap base map, and hillshade and contours from the local worker render. `http://localhost:8787/squiggly.v1.terrain-test.json` shows a versioned `tiles` URL.
- [x] 3.6 Document the sandbox:
  - `docs/DEVELOPING.md`: add it to "3 · Look at it", replace the manual seeding in "4 · Worker" (keep `--local-remote`), and update "Local URLs".
  - `scripts/SCRIPTS.md`: a table row and the running order.
  - `CLAUDE.md`: common commands.
  - `README.md`: quick start, if it lists the preview.

  Bump each note's `updated` date. Verify each documented command runs as written.

## 4. Integration check

- [x] 4.1 With the test archives moved out of `tiles/`, run `./scripts/sandbox.sh` and confirm it builds, loads, serves and shows the test area end to end. Then restore the archives and confirm `cd worker && npm test` still passes, since the worker tests read the same `tiles/*-test.pmtiles`.
- [x] 4.2 Point the preview at dev (`R2_PUBLIC_URL=https://dev.tweed.nz ./scripts/preview.sh`) and confirm every option the old hard-coded list offered is still available.

## Workflow follow-up

- Commit the change with its documentation in the same commit, per `CLAUDE.md`.
- Archive the change once reviewed, which applies its delta to the `sandbox` spec.
