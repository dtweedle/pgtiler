## Context

This design also carries the cross-cutting decisions for `global-basemap` and `worker-static-assets`, which refer to it.

Today every generation script hard-codes Australia: the DEM bounding box appears separately in `download-copernicus-dem.sh` and `build-vrts.sh`, intermediates are named `australia-*`, and `check-terrain.py` checks Australian summits. The serving side is already region-agnostic: the worker serves any archive in R2 that `ALLOWED_ARCHIVES` permits, as `/{archive}.json` plus content-addressed tiles. The styles reference three fixed archives and have no sprite.

Facts about MapLibre the design relies on:
- A style layer reads exactly one source, and 3D terrain (`setTerrain`) takes exactly one `raster-dem` source.
- MapLibre does not request tiles outside a source's TileJSON `bounds`.
- MapLibre cannot use one layer to erase another, so a mask has to be a polygon with holes.
- Assumed, not yet verified: a flat (0 m) terrain tile produces no visible hillshade. `spike-region-assumptions` checks this and the other assumptions below before implementation starts.

## Goals / Non-Goals

**Goals:**
- A global map at low zoom, with detail appearing only inside supported regions as you zoom in.
- A clear but see-through "no map here yet" treatment outside supported regions.
- Adding a region is a config edit plus a terrain build and upload, with no script changes and no worker deploy beyond its allowlist.
- One config decides coverage for every output: DEM selection, terrain archives, style sources and the mask.

**Non-Goals:**
- 3D terrain. It needs one terrain source covering every region, so it waits until coverage is global.
- Building the base map per region. The base map is our own single archive, global once `global-basemap` lands and Australia-only until then. There is deliberately no third-party fallback: where our base map has no tiles, nothing is drawn.
- A global fallback hillshade outside regions (candidates: AWS Terrain Tiles, Mapterhorn, a coarse build of our own).
- Worker composition of many region archives into one source. Deferred until the region count makes per-region sources costly.

## Decisions

### 1. Only terrain and contours are built per region; the base map is global

The base map is commodity data in a published schema; terrain and contours are where our quality and our build cost sit. Building the base map per region would need per-region OSM extracts, merging overlapping extracts, clipping to region boundaries, and a separate answer for global low-zoom labels. A global base map removes all of that.

Alternatives considered:
- **Everything per region, including the base map.** Explored first. Rejected for the OSM complexity above.
- **One merged archive per layer, rebuilt when a region is added.** Rejected: every new region re-uploads the whole layer, and terrain alone is already 52 GB for Australia.
- **The worker merges region archives into one source per layer**, routing each tile to the region that owns it, with a global archive for low zooms. Workable, and it supports 3D terrain across regions. Deferred: it needs manifests, a combined version per layer and a rule that regions never share a low-zoom tile, and with a global base map its main benefit (not copying ~100 base-map style layers per region) no longer applies.

### 2. A region is a named list of whole-degree rectangles

The DEM comes in 1° tiles, so terrain edges have 1° resolution whatever shape we choose. Rectangles are easy to write and review, and trivial to test points against. A single bounding box is too coarse for diagonal ranges: around the Himalaya–Karakoram arc it is 253 DEM tiles and takes in the Gangetic plain, against 92 for five rectangles. A polygon adds nothing at 1° resolution.

Rectangles within a region may overlap. Two regions may sit close together or even adjoin, because each has its own style source (decision 3).

### 3. One hillshade source and one contour source per region in the generated style

Each region's terrain archive is its own `raster-dem` source with its own hillshade layer. Its contour archive is its own vector source with the contour layers: lines, index lines, labels. A region costs two sources and a handful of layers, not a copy of the style. MapLibre only requests tiles inside each source's bounds, so areas outside every region generate no terrain or contour requests. Where two regions' archives overlap at low zoom, each one's empty part is flat and should shade nothing (assumption above).

Cost: each region adds two TileJSON fetches when the map loads. That is fine for tens of regions. Past that, move to worker composition (decision 1, third alternative) without changing tile formats.

### 4. "No map here" is a mask in the style, not a tile

`coverage.geojson` holds one polygon: the world, with one hole per region. The style draws it as:
- a fill with a repeating image (`fill-pattern`), slightly translucent so people who wander out can still find their way;
- placed above the base map and hillshade but **below the label layers**, so place names stay readable;
- with an edge line along each region boundary, because a translucent fill alone makes the edge soft;
- fading in from about z4 to z5, so the global view stays clean. The exact zoom and opacity are style values, tunable without a rebuild.

Alternative considered: **a "missing" tile served by the worker on a lookup miss.** Rejected. A tile has to match its source's format: a vector tile for the base map (so the drawing is shapes and labels plus extra style layers), and encoded heights for terrain (so a picture becomes bumps). A mask is one picture over every layer, has exact edges, can change without touching tiles, and the app can reuse `coverage.geojson` for "is this flight in a supported region?".

### 5. Coverage file geometry

The file holds two kinds of feature: the mask polygon, and one outline feature per region carrying its id.

- The holes are the union of all regions' rectangles, merged before they are cut. Overlapping holes would render as filled again. The Himalaya draft overlaps itself twice, and two regions could overlap too.
- Rings follow RFC 7946: outer ring counter-clockwise, holes clockwise.
- The outer ring spans -180..180 and -85.0511..85.0511, the Web Mercator limit.
- The edge line is drawn from the region outlines, not from the mask polygon. The mask's outer ring would otherwise draw a line down the antimeridian. The outlines are also what the app tests points against.
- A region crossing the antimeridian is split into two holes. None is planned; mainland NZ is 166–179°E. Rectangles themselves must have west < east, so a crossing region is written as two rectangles.
- Two files are generated: the production coverage from the non-test regions, and the test coverage from the test regions only, for the sandbox. Each is published as `coverage.geojson` in its own bucket (the real one, or the sandbox's local one), so a test region never appears in production coverage.

### 6. Terrain build per region: encode the outer box, zero outside the rectangles

The region's DEM tiles (those inside its rectangles) form its VRT. The merge step fills everything else in the region's outer box with 0, as it already does for ocean, and the encoder covers the outer box. Tiles outside the rectangles are flat, should shade nothing, and deduplicate to almost nothing in PMTiles.

Alternatives considered:
- **Build each rectangle separately and merge.** Rejected: low-zoom tiles span several rectangles and would have to be combined pixel by pixel.
- **Delete tiles outside the rectangles after encoding.** Unnecessary if flat tiles render nothing.

Where a rectangle edge crosses mountains, the drop to 0 draws a line in the hillshade. That line falls on the mask's edge line, where coverage visibly ends anyway.

### 7. Names and the allowlist

- Terrain archives are `squiggly.v1.terrain.<region>` and contour archives `squiggly.v1.contours.<region>`, for example `squiggly.v1.terrain.australia`. The `squiggly` prefix stays for now; a move to platform-neutral map names is expected later and is out of scope here.
- Two small regions flagged as test replace `test-config.sh`. Their outputs are built like any other region's, and are published to dev only, never to production (see `separate-dev-environment`). They're three DEM tiles in total, sized for a build of a few minutes, and placed so the sandbox can check what one Bright tile can't:
  - **`test-bright`, 2×1 tiles: 146–147°E, 38–36°S** (S37/E146 and S38/E146). It includes Bright and Mt Buffalo, today's test tile, plus Mt Buller to the south. The two tiles share an edge along 37°S, so a seam between DEM tiles shows up. It is written as two overlapping rectangles, the whole 2×1 plus its northern cell again, so the coverage file's merge step is exercised. If the merge fails, that cell renders masked.
  - **`test-kosciuszko`, 1×1 tile: 148–149°E, 37–36°S** (S37/E148). It includes Mt Kosciuszko, a `check-terrain` summit. It sits one tile column east of `test-bright`, so the mask has two separate holes with a strip of mask between them.
- `ALLOWED_ARCHIVES` is generated from the regions config at deploy time rather than edited by hand: the base archive, the test base archive, and every region's terrain and contour archives, test regions included (they're harmless in production, where they're never uploaded).
- Test-region archive names don't end in `-test`, so the upload stops matching names: a production upload skips archives of regions flagged `test` plus `squiggly.v1.base-test`, and a dev upload sends exactly those.

### 8. Config format and scripting language

The config is `regions.yaml` at the repo root. Each region has a kebab-case id, a display name, its rectangles as `[west, south, east, north]` in whole degrees, its spot heights and sea points for checking, and an optional test flag. It's validated before anything is built.

New scripting is TypeScript, not Python. A small TypeScript helper reads the YAML and prints what each shell script needs: DEM tile names, the outer box, the VRT and archive names. The same code generates `coverage.geojson`, the styles and the worker allowlist.

- Scripts run with plain `node`. Node 25 strips types natively, so there's no build step. That limits the code to erasable TypeScript: no enums, no namespaces, no parameter properties, and imports written with their `.ts` extension.
- The YAML parser is the one npm dependency, in a small package of its own for the scripts, separate from the worker's.
- `check-terrain.py` is ported to TypeScript, because its spot heights now come from the YAML. It keeps its behaviour and stays free of GDAL and Docker. It reads the MBTiles with Node's built-in `node:sqlite` and decodes PNGs with `node:zlib`, as the Python version does with its standard library.

Alternative considered: JSON with a Python helper, which needs no dependency. Rejected in favour of a format that's pleasant to edit by hand and one language across the scripts and the worker.

### 9. Where the coverage file and sprite are served

They're served through the worker's asset routes from `worker-static-assets`, which lands first: `/coverage.geojson` and `/sprites/squiggly{@2x}.{json,png}`, with TileJSON's short cache lifetime, so adding a region updates the mask within minutes.

### 10. Contours stay pre-rendered vector tiles, one archive per region

The contour pipeline keeps its shape: smooth each DEM tile, trace 20 m lines, cut vector tiles. It now runs over a region's DEM tiles instead of every GeoTIFF on disk, and writes one archive per region. Traced output is still kept per DEM tile, so a tile shared by two regions is traced once, and the per-region step only re-runs the vector-tile cut.

Alternative considered: **`maplibre-contour`**, which traces contours in the browser from the terrain tiles we already serve. Every client is MapLibre GL JS, including the app, which runs it in a browser wrapper, so the plugin would have worked everywhere. It would have removed the contour pipeline and given contours wherever terrain exists. Rejected (decided 2026-11-15): contours should be rendered out, not derived from the terrain RGB tiles on the client. That decision also keeps tracing work off phones, keeps the smoothing pass we control, and keeps contours an ordinary vector source that styles and Maputnik already handle.

### 11. The test base map is the Australia extract clipped to the test regions

The base map's test build keeps reading the 882 MB Australia extract. Instead of the single Bright tile, it's clipped to the bounding box of all test regions: 146–149°E, 38–36°S, which takes in the gap column between them. So locally, too, terrain never shows without a base map underneath, and the sandbox shows the mask against real labels.

The sandbox opens over this test base map, served by the local worker like the other test archives, and not over a third-party base map. Where it has no tiles, nothing is drawn, as in production. OpenFreeMap, ESRI and OpenTopoMap stay in the preview only as options you can pick for comparison. If the test base archive is missing, the sandbox builds it, downloading the Australia extract first if that's missing too.

Alternative considered: a whole small country such as New Zealand (387 MB extract) as the base-map test area. Rejected: the Australia extract is only 882 MB, and clipping it to the test regions puts base map and terrain over the same ground, which NZ wouldn't.

### 12. Selecting regions, and where generated files go

Every script that builds per region takes the same selection:
- `--region <id>` for one region;
- `--test` for all test regions;
- no flag for all production regions.

`--test` keeps its meaning for the operator ("build the small test area"), and the sandbox uses it.

Generated files (styles, coverage, sprite) are written to `build/<set>/`, mirroring the paths the worker serves them from, and are never committed. There's one set per place they're served from (see `separate-dev-environment`):
- **`build/production/`:** the production regions, with sources on `PRODUCTION_URL`.
- **`build/dev/`:** the test regions, with sources on `DEV_URL`. Dev holds the same test data as the sandbox.
- **`build/test/`:** the test regions, with sources on the sandbox's local worker, `http://localhost:8787`.

The sandbox regenerates `build/test/` on every start and loads it into the local bucket. The preview's Stylesheets options then read the generated styles from the worker rather than the templates in `styles/`, which are no longer loadable as they stand.

The style templates are `styles/squiggly-outdoor.json` and `styles/hams-outdoor.json`. A template names its base, terrain and contour sources as today. The generator repeats every layer that reads the terrain or contour source once per region, against that region's archive, and inserts the mask layers below the first label layer. Only `squiggly-outdoor` is published, as now.

## Risks / Trade-offs

- [Many regions mean many sources and TileJSON fetches] → Acceptable to tens of regions; worker composition is the planned next step.
- [Until `global-basemap` lands, the base map covers only Australia] → The low-zoom world view shows Australia and nothing else, and a region elsewhere would have terrain over an empty background. Regions outside Australia are therefore only added after `global-basemap`. Nothing falls back to a third-party base map; that's a deliberate choice, so what the map shows is always our own tiles.
- [The mask exists only in our style] → Anyone using the raw tiles sees no "no map here" signal. Acceptable, since we control the app.
- [Encoding the outer box spends time on zero tiles] → Measure on the Himalaya region (253 cells in its box, 92 with data). If it matters, limit the encoder to tiles intersecting the rectangles.
- [The flat-tile assumption is wrong and zero tiles shade visibly] → Fall back to deleting tiles outside the rectangles after encoding.
- [Renaming the terrain and contour archives moves every terrain and contour URL] → Released together with the new style; see the migration plan.
- [Contour tiles in steep regions get very large] → A 20 m interval over 5,000 m of relief is hundreds of lines per tile, and the build neither drops features nor caps tile size. The style already hides 20 m lines until z11, but z8–10 tiles still carry them. Measure on a Bir tile; see the open questions.

## Migration Plan

1. Build or rename the Australia archives as `squiggly.v1.terrain.australia` and `squiggly.v1.contours.australia` and upload them next to the existing `squiggly.v1.terrain` and `squiggly.v1.contours`.
2. Deploy the worker with an allowlist that contains both sets of names.
3. Publish the generated style and `coverage.geojson`. Clients pick up the new style on their next load.
4. Once nothing requests the old archives, remove `squiggly.v1.terrain` and `squiggly.v1.contours` from the allowlist and the bucket.

Rollback: republish the previous style; the old archives stay served until step 4.

## Open Questions

- The mask image and its final opacity and fade-in zoom. The change ships a placeholder pattern; these are style values, tunable later without a rebuild.

Moved to the follow-up region changes, after `global-basemap`:
- **New Zealand's rectangles.** A single box (166–179°E, 48–34°S) is the obvious start.
- **The Himalaya–Karakoram rectangles.** The draft has R1–R5 and 92 tiles; still to decide are Darjeeling, Hunza and whether to keep the eastern end beyond Bhutan.
- **Contour density in steep terrain:**
  - Set a minimum zoom on each line at build time: 100 m index lines from z8, 20 m lines from z11, matching what the Hams Outdoor style already shows.
  - If that isn't enough, allow a coarser contour interval per region, such as 40 m or 50 m.
  - Decide after measuring one Bir tile.
