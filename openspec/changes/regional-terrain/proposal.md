## Why

The map should work for pilots anywhere: a global view at low zoom, detailed terrain wherever the app supports flying, and a clear "no map here yet" everywhere else. Today the terrain pipeline is hard-wired to one Australia bounding box, so supporting the Himalaya–Karakoram and New Zealand means editing scripts. Supported areas need to be added one at a time as users arrive, each as a small, repeatable step.

## What Changes

- **A regions config becomes the single source of truth for coverage.** Each region is a name plus a list of whole-degree rectangles. Australia becomes the first region (one rectangle, today's bounding box); Himalaya–Karakoram and New Zealand follow.
- **The DEM download, terrain build and contour build run per region** instead of over the fixed Australia box: DEM tiles inside the region's rectangles, one terrain archive and one contour archive per region. **BREAKING:** `squiggly.v1.terrain` and `squiggly.v1.contours` are replaced by one archive of each per region (e.g. `squiggly.v1.terrain.australia`, `squiggly.v1.contours.australia`).
- **Test mode becomes two small test regions** rather than a separate code path: a 2×2 block around Bright and a 1×1 tile at Kosciuszko, one tile apart. Between them they show seams between DEM tiles and two separate holes in the mask.
- **Terrain checks take their spot heights from the region** instead of a hard-coded list of Australian summits.
- **A coverage file (`coverage.geojson`) is generated from the regions**: the world with a hole for each region.
- **Published styles are generated from the regions config**: one hillshade source and one contour source per region, the base map from a single global source (OpenFreeMap until `global-basemap` lands), and a slightly translucent "no map here" mask drawn from the coverage file, above the map and below the labels, with an edge line along each region boundary.
- **Contours stay pre-rendered vector tiles**, not lines drawn in the browser from the terrain tiles. Contours already traced for a DEM tile are reused by every region containing it.

## Capabilities

### New Capabilities
- `map-generation/regions`: what a region is (a named set of whole-degree rectangles), how regions are configured and validated, the test regions, the coverage file generated from them, and that every coverage-dependent output derives from them.

### Modified Capabilities
- `map-generation/terrain`: DEM tiles are selected from the configured regions' rectangles instead of the fixed Australia box; one VRT and one archive per region, named after it, with bounds from the region; spot-height checks come from the region being checked, and the check runs as a TypeScript script instead of standard-library Python.
- `map-generation/contours`: one archive per region, traced from that region's DEM tiles rather than every tile on disk, and named after it.
- `map-generation/styles`: styles are generated from a template and the regions config: the global base-map source, one hillshade and one contour source per region, the translucent "no map here" mask layers and edge line, and the sprite holding the mask image.
- `sandbox`: the single Bright tile is replaced by the two test regions (2×2 at Bright, 1×1 at Kosciuszko) instead of `test-config.sh`; test outputs stay distinct from production ones and are never uploaded.

## Impact

- **Scripts:** `download-copernicus-dem.sh`, `build-vrts.sh`, `generate-terrain-tiles.sh`, `generate-contours.sh`, `test-config.sh` (replaced by the test region), `upload-tiles.sh`, `upload-style.sh`; `check-terrain.py` is ported to TypeScript. New TypeScript tooling, run with plain `node`, reads the YAML regions config and generates `coverage.geojson`, the styles and the worker allowlist.
- **Prerequisite:** `spike-region-assumptions` confirms the MapLibre behaviour this design relies on before implementation starts.
- **Styles:** `styles/*.json` become templates; generated output adds a `coverage` source, mask layers and a sprite (the styles have none today).
- **Worker:** no source change, but `worker/src/services/tile-service.test.ts` loads `squiggly.v1.terrain-test` by name and must move to a test region's archive. `ALLOWED_ARCHIVES` must list each region's terrain archive, so it should be generated from the regions config. Serving the coverage file and sprite through the worker depends on `worker-static-assets`; until then they go where the style goes today (the bucket's public URL).
- **Clients:** tile URLs for terrain and contours change with the rename; the published style changes in the same release, so clients that load the style are unaffected.
- **Preview:** `preview/index.html` hard-codes `squiggly.v1.terrain` and `squiggly.v1.contours`; `local-sandbox` makes it list what the worker serves instead.
- **Docs:** `docs/GENERATION.md`, `docs/SERVING.md`, `docs/DEVELOPING.md`, `scripts/SCRIPTS.md`, `CLAUDE.md` and the README tree all describe the Australia-only pipeline.
- **Sequencing:** independent of `global-basemap` (OpenFreeMap covers the base map meanwhile). Best after `worker-static-assets`, but not blocked by it.
