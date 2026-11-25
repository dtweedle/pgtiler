# Tasks

Groups 1–9 change only local files, the local sandbox and the repo. Group 10 touches production, and each of its tasks waits for the user's go-ahead.

## 1. Regions config and TypeScript tooling

- [x] 1.1 Create the scripts package: `scripts/package.json`, private, `"type": "module"`, with the `yaml` parser as its only dependency and a `test` script running `node --test` over `scripts/**/*.test.ts`. Gitignore `scripts/node_modules/`. Code is erasable TypeScript run by plain `node` (no enums, namespaces or parameter properties; imports end in `.ts`). Verify `npm --prefix scripts install` succeeds and `npm --prefix scripts test` runs.
- [x] 1.2 Write `regions.yaml`, with a comment on each region saying why it exists:
  - `australia`: `[112, -44, 154, -10]`, with the spot heights and the Tasman Sea point from `check-terrain.py`;
  - `test-bright`, flagged test: `[146, -38, 147, -36]` plus `[146, -37, 147, -36]` again, with The Horn (S37/E146) and Mt Buller (S38/E146);
  - `test-kosciuszko`, flagged test: `[148, -37, 149, -36]`, with Mt Kosciuszko;
  - `still_served: [squiggly.v1.terrain, squiggly.v1.contours]`.

  Verify it loads with 1.3's validator.
- [x] 1.3 Write `scripts/lib/regions.ts`, which:
  - loads and validates the whole config against the rules in the `map-generation/regions` spec;
  - selects regions: `--region <id>`, `--test`, or no flag for all non-test regions; an unknown id lists the known ones;
  - lists a selection's DEM tiles (each 1° cell inside any rectangle, deduplicated, named as Copernicus names them) and its outer box.

  `REGIONS_FILE` overrides the config path, for tests and scratch configs. Verify with `node --test` cases for each spec scenario:
  - a backwards rectangle and a duplicate id are errors naming the region;
  - `--region nz` lists the ids;
  - the test regions' tiles are exactly S37/E146, S38/E146 and S37/E148;
  - `australia` has 1,428 tiles.
- [x] 1.4 Write `scripts/regions.ts`, the CLI the shell scripts call. It validates the whole config first, then prints one value per line for a subcommand:
  - selected region ids;
  - a region's DEM tile names and its outer box;
  - the test regions' combined box;
  - archive names: test, production, or all;
  - the worker allowlist.

  Errors go to stderr with a non-zero exit. Verify with `node --test` cases that run it as a subprocess: each subcommand's output, and a broken `REGIONS_FILE` exiting non-zero before printing anything.
- [x] 1.5 Document regions:
  - a new `docs/REGIONS.md`: what a region is, the config fields, the test regions and why they're shaped as they are, how to add a region, and `still_served`;
  - "region" and "test region" in `docs/GLOSSARY.md`;
  - the new note in `docs/DOCS.md`'s index;
  - `regions.yaml` and the scripts package in `scripts/SCRIPTS.md` and the README tree.

  Verify every wikilink resolves to an existing note and heading.

## 2. Coverage file, sprite and generated styles

- [x] 2.1 Write `scripts/lib/coverage.ts`. It merges a set's rectangles into a union of 1° cells and traces the union's boundary into rings. It emits:
  - the world mask: an outer ring over -180..180 and ±85.0511, counter-clockwise, with one clockwise hole per connected area;
  - one outline feature per region, carrying its `id`.

  A gap enclosed by regions becomes a mask polygon of its own. Verify with `node --test`:
  - test-bright's two rectangles give one hole over 146–147°E, 38–36°S;
  - the test set has two holes, with mask along 147–148°E;
  - the production set has only australia's hole;
  - every ring is wound as required;
  - two adjoining regions give one hole and two outlines;
  - 146.96°E, 36.73°S falls inside test-bright's outline.
- [x] 2.2 Write `scripts/lib/sprite.ts`. It produces the `squiggly` sprite sheets at 1× and 2× (`.json` plus `.png`), holding a placeholder `no-coverage` hatch, and encodes the PNGs with `node:zlib`. The hatch's period divides the image size, so it tiles seamlessly; the spike's placeholder didn't, and showed a grid. Verify with `node --test`:
  - each PNG decodes to the size its JSON declares, at `pixelRatio` 1 and 2;
  - the pattern's left and right columns continue each other, and so do its top and bottom rows.
- [x] 2.3 Write `scripts/generate-styles.ts <production|dev|test> --host <url>`. It writes `build/<set>/`, holding `styles/squiggly-outdoor.json`, `styles/hams-outdoor.json`, `coverage.geojson` and `sprites/squiggly{,@2x}.{json,png}`. For each template it:
  - points the base source at `{host}/squiggly.v1.base.json`, or `squiggly.v1.base-test.json` for dev and test;
  - replaces the terrain and contour sources with one pair per region, and repeats each layer reading them once per region, in place;
  - drops the 3D `terrain` block and its source;
  - adds the `coverage` source, plus the mask fill (`fill-pattern: no-coverage`, fading in from z4 to z5) and the edge line from the outlines, directly below the first symbol layer;
  - sets the sprite to `{host}/sprites/squiggly`.

  Add `build/` to `.gitignore`. Verify with `node --test` against the `map-generation/styles` scenarios:
  - the test set has a hillshade layer and contour layers per test region;
  - the mask layers sit directly below the first symbol layer;
  - there's no `terrain`;
  - the production sources are on the host and name only australia;
  - no generated style holds a URL off the host, apart from the glyphs.
- [x] 2.4 Document the generated styles:
  - in `docs/SERVING.md`, "How a style consumes it": `styles/` become templates;
  - in `docs/REGIONS.md`: the coverage file and the mask, linking the spike's inspection report;
  - `CLAUDE.md`'s note that `styles/*.json` reference `maps.tweed.nz`;
  - `generate-styles.ts` in `scripts/SCRIPTS.md`.

  Verify every wikilink resolves.

## 3. DEM download and VRTs per region

- [x] 3.1 Make `download-copernicus-dem.sh` take the region selection and fetch exactly the selected regions' DEM tiles, listed by `regions.ts`. It still skips tiles already on disk and tiles Copernicus doesn't publish. A missing tile in a test region stays an error, since all three are land. It then builds the same selection's VRTs. Verify:
  - `--test` reports 3 tiles in its selection;
  - `--region australia` reports 1,428;
  - `--region nz` exits listing the region ids.
- [x] 3.2 Make `build-vrts.sh` build `datasets/sources/<region>-terrain.vrt` for each selected region, from exactly the local tiles inside its rectangles. It stops building `australia-dem.vrt`, which nothing reads, and the `-test` VRTs. Verify:
  - `--test` writes `test-bright-terrain.vrt` with 2 sources and `test-kosciuszko-terrain.vrt` with 1;
  - `--region australia` writes `australia-terrain.vrt` with 868.
- [x] 3.3 Update the docs:
  - `docs/GENERATION.md`'s source-data and VRT sections: one VRT per region, and known gap 3 fixed;
  - `CLAUDE.md`'s VRT list and commands;
  - `scripts/SCRIPTS.md`.

  Verify `grep -rn "australia-dem.vrt\|terrain-test.vrt" docs CLAUDE.md README.md scripts` finds nothing stale.

## 4. Terrain per region

- [x] 4.1 Make `generate-terrain-tiles.sh` build each selected region in turn:
  - intermediates are `datasets/tmp/<region>-dem-clean.tif` and `<region>-terrain.mbtiles`;
  - the archive is `tiles/squiggly.v1.terrain.<region>.pmtiles`, with the metadata name `squiggly.v1.terrain.<region>`;
  - the merge step takes the region's outer box as its extent (`gdalwarp -te`), aligned to the DEM's pixel grid so nothing is resampled. Cells outside the rectangles, and ocean cells with no DEM tile, become 0, and the bounds are the box;
  - a missing VRT exits naming `download-copernicus-dem.sh --region <id>`.

  Verify:
  - `--test` builds both test archives;
  - `pmtiles show` gives `test-kosciuszko` the bounds 148–149°E, 37–36°S, to within half a pixel;
  - with its VRT moved aside, the script prints the download command.
- [x] 4.2 Port `check-terrain.py` to `scripts/check-terrain.ts`. It keeps the same checks and output: metadata, coverage per zoom, spot heights, the spike scan and the exit status. It differs in three ways:
  - `--region <id>` opens `datasets/tmp/<id>-terrain.mbtiles`, read-only, with `node:sqlite`; a path also works;
  - spot heights and sea points come from `regions.yaml`;
  - `--at` and `--sample` stay.

  Delete the Python script and its `__pycache__` gitignore entry. Verify:
  - unit tests cover PNG and terrarium decoding;
  - before deleting the Python script, both versions report the same heights for the same `--at` points on the `test-bright` build;
  - on `test-kosciuszko`, Kosciuszko decodes to about 2228 m with nothing flagged;
  - the MBTiles checksum is unchanged by a run.
- [x] 4.3 Check that a cell outside the rectangles is 0 m in a real build. Use a scratch `REGIONS_FILE` with an L-shaped region: three cells of a 2×2 box, as in the spike. Build it, decode a point in the fourth cell with `check-terrain.ts --at`, then delete the scratch outputs. Verify the point decodes to 0 m and a point in a data cell doesn't.
- [x] 4.4 Update the docs:
  - `docs/GENERATION.md`'s terrain section: per-region names, the box extent, the pixel-grid alignment, the check command;
  - `docs/DEVELOPING.md`'s check step and test mode;
  - `CLAUDE.md`'s commands.

  Verify each documented command runs as written against the test regions.

## 5. Contours per region

- [x] 5.1 Make `generate-contours.sh` build each selected region:
  - trace only the region's DEM tiles, caching the traced GeoJSON per DEM tile in a shared `datasets/tmp/contours/`, so every region containing a tile reuses it;
  - give tippecanoe exactly the region's tiles' GeoJSON;
  - write `datasets/tmp/<region>-contours.mbtiles` and `tiles/squiggly.v1.contours.<region>.pmtiles`, named `squiggly.v1.contours.<region>`, with `© Copernicus DEM`;
  - delete the smoothed rasters at the end.

  Verify:
  - with the whole DEM on disk, `--region test-kosciuszko` traces only S37/E148;
  - `--test` then reports S37/E148 as cached and traces the two Bright tiles;
  - `pmtiles show` gives each archive's name and attribution, and `test-bright`'s spans 38–36°S.
- [x] 5.2 Update the docs: `docs/GENERATION.md`'s contour section (per region, the shared cache, clearing it after a parameter change) and `scripts/SCRIPTS.md`. Verify every wikilink resolves.

## 6. Test base map and the end of test-config.sh

- [x] 6.1 Make `generate-osm-tiles.sh --test` clip the Australia extract to the test regions' combined box from `regions.ts`, 146–149°E, 38–36°S. Verify `pmtiles show tiles/squiggly.v1.base-test.pmtiles` reports those bounds.
- [x] 6.2 Delete `scripts/test-config.sh` once nothing sources it, and the docs' references to it. Verify `grep -rn test-config scripts docs CLAUDE.md README.md preview worker` finds nothing.

## 7. Worker allowlist and publishing

- [x] 7.1 Make `deploy-worker.sh` pass the allowlist from `regions.ts` to wrangler as `--var ALLOWED_ARCHIVES:…`, for every target including `--local`. The list holds the base archives, every region's terrain and contours, and `still_served`. In `wrangler.toml`, replace the hand-written values with a comment saying where they come from. Verify:
  - the generated list contains every name in today's production allowlist, except `squiggly.v1.terrain-test` and `squiggly.v1.contours-test`. Check first with `rclone lsf` that the production bucket holds neither;
  - `deploy-worker.sh --local` serves `squiggly.v1.terrain.test-bright`'s TileJSON.
- [x] 7.2 Make `upload-tiles.sh` choose archives from the config:
  - dev uploads the test regions' archives and `squiggly.v1.base-test`;
  - production uploads `squiggly.v1.base` and the production regions' archives, never a test region's or a file left over from before the rename.

  Verify with `--dry-run` for each environment, with test and production archives both in `tiles/`: the sandbox spec's "Upload with test archives present" scenario.
- [x] 7.3 Make `upload-style.sh` generate the environment's set with `generate-styles.ts`. It then checks that every archive the style references answers its TileJSON on the environment's URL. Only then does it upload `styles/squiggly-outdoor.json`, `coverage.geojson` and the four sprite files. Verify `upload-style.sh production --dry-run` refuses today, naming `squiggly.v1.terrain.australia`, which isn't uploaded yet.
- [x] 7.4 Update the docs:
  - `docs/DEVELOPING.md`'s publish section;
  - `worker/README.md`: the allowlist is generated;
  - `docs/SERVING.md`, wherever it describes the allowlist or the uploaded style;
  - `CLAUDE.md`'s commands.

  Verify each documented command's `--help` matches.

## 8. Sandbox and preview

- [x] 8.1 Make `sandbox.sh` serve the test regions:
  - build whichever of the five test archives is missing: two terrain, two contour and `squiggly.v1.base-test`. It downloads the test DEM tiles if they're missing, and the Australia extract via `init.sh` if the base map needs building and the extract is missing;
  - `--rebuild` clears only the test regions' tiles from the contour cache, plus their intermediates;
  - regenerate `build/test/` on every start, and load it with the archives;
  - require the index to list exactly the five archives;
  - open at a view showing both regions.

  Verify:
  - with everything present, no generation script runs;
  - `http://localhost:8787/` lists the five;
  - `/coverage.geojson`, `/styles/squiggly-outdoor.json` and `/sprites/squiggly.json` answer.
- [x] 8.2 Make the preview use the worker when one is configured: its Stylesheets options load `{worker}/styles/<name>.json`, and Maps defaults to the worker's base archive instead of OpenFreeMap. Third-party base maps stay as options. Verify with headless Chrome against the sandbox:
  - the first load makes no request to a third-party base-map host;
  - the five archives appear under Maps, Contours, Hillshade and Terrain.
- [x] 8.3 Move `worker/src/services/tile-service.test.ts` from `squiggly.v1.terrain-test` to `squiggly.v1.terrain.test-bright`, and check its hard-coded Bright tile still exists in the new archive. Verify `npm --prefix worker test` and `npm --prefix worker run typecheck` pass.
- [x] 8.4 Delete the old single-tile test outputs:
  - `tiles/squiggly.v1.terrain-test.pmtiles` and `tiles/squiggly.v1.contours-test.pmtiles`;
  - `datasets/tmp/*-test*`;
  - `datasets/tmp/contours-test/`;
  - the `-test` VRTs.

  Verify `./scripts/sandbox.sh` still starts and lists the five archives.
- [x] 8.5 Update the docs:
  - `docs/DEVELOPING.md`'s sandbox section: two regions, what to look for, and comparing against the inspection report;
  - `preview/PREVIEW.md`;
  - the README quick start.

  Verify each documented command runs as written.

## 9. End-to-end check against the spike's inspection report

- [x] 9.1 Run the sandbox from scratch: delete the test archives and `build/`, then run `./scripts/sandbox.sh --rebuild` and pick Squiggly Outdoor. Capture the spike report's views over the real test regions:
  - two holes at z7;
  - the edge and labels at z9;
  - the fade at z3, z4.5 and z5;
  - the antimeridian at z4.6;
  - the data-to-zero edge at z9;
  - the neighbours at z6.

  Compare each with its reference in `openspec/changes/archive/2026-11-25-spike-region-assumptions/inspection/`. Verify each view matches its "correct" description. Differences the report predicts (the test base map's edge, no hillshade under the mask west of 146°E, the seamless pattern) are noted; anything else is fixed or raised with the user.
- [x] 9.2 Save those views as this change's own inspection report, `openspec/changes/regional-terrain/inspection/index.md`, in the spike report's format: centre, zoom, what it shows, what correct looks like. That makes the real test regions the reference for later region changes. Verify every image shows in Obsidian and the images total under 5 MB.

## 10. Release (each task needs the user's go-ahead)

- [ ] 10.1 Produce `australia`'s archives by reusing the live ones (decided 2026-11-25), not rebuilding: copy `tiles/squiggly.v1.terrain.pmtiles` and `tiles/squiggly.v1.contours.pmtiles` to `squiggly.v1.terrain.australia.pmtiles` and `squiggly.v1.contours.australia.pmtiles`, and set each one's metadata `name` to match with `pmtiles edit`. Its tiles are what production serves today; the terrain passed `check-terrain` in October. The per-region build at full scale is first exercised by the next real rebuild. Verify:
  - `pmtiles show` gives the new names, with the attribution, bounds and zoom range unchanged;
  - a sample of tiles at several zooms is byte-identical between each original and its copy;
  - the terrain bounds are 112–154°E, 10–44°S.
- [ ] 10.2 Upload them with `./scripts/upload-tiles.sh production`, next to the old archives. Verify with `rclone lsf` that the new objects are present and the old ones unchanged in size and ETag.
- [ ] 10.3 Deploy the production worker with the generated allowlist, after recording its current version for rollback. Don't deploy dev yet (decided 2026-11-25): the published style points at `maps.tweed.nz`, so dev gains nothing, and dev.tweed.nz is what users' maps load. It's deployed with the dev switch. Verify on `maps.tweed.nz`:
  - the old archives' TileJSON and a sample of their tiles are byte-identical to before, as in the 2026-11-24 comparison;
  - the new archives' TileJSON answers;
  - dev.tweed.nz is unchanged.
- [ ] 10.4 Save the currently published style first: `upload-style.sh` can't regenerate it, so it's the rollback. Then publish with `./scripts/upload-style.sh production`. Verify:
  - `https://maps.tweed.nz/styles/squiggly-outdoor.json` names the australia sources;
  - `/coverage.geojson` and the sprite are served;
  - a headless render over Victoria shows hillshade, contours and labels, with the mask beyond Australia.

## Workflow follow-up

- Once nothing requests `squiggly.v1.terrain` or `squiggly.v1.contours`, remove them from `still_served`, redeploy both workers, and delete the objects (migration step 4). This needs the user's go-ahead.
- The dev switch to `squiggly-maps-dev` still waits for clients to leave `dev.tweed.nz`. When it happens, deploy the dev worker (with its generated allowlist) and run `./scripts/upload-tiles.sh dev` and `./scripts/upload-style.sh dev`, so dev gets the test regions.
- Archive the change after the release, once its specs describe what's live.
