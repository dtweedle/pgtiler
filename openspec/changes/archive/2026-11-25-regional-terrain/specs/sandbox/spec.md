## ADDED Requirements

### Requirement: Test mode covers the test regions
Test mode SHALL build the test regions from `regions.yaml` (`test-bright` and `test-kosciuszko`, three DEM tiles), and SHALL build the base map from the Australia extract clipped to the bounding box of all test regions, 146–149°E, 38–36°S, so test terrain always has a base map beneath it.

#### Scenario: Terrain in test mode
- **WHEN** terrain is generated with `--test`
- **THEN** `squiggly.v1.terrain.test-bright` and `squiggly.v1.terrain.test-kosciuszko` are built, and nothing else

#### Scenario: Base map in test mode
- **WHEN** the base map is generated with `--test`
- **THEN** `tiles/squiggly.v1.base-test.pmtiles` is built from the Australia extract clipped to 146–149°E, 38–36°S

### Requirement: Test outputs never overwrite production outputs
Test regions' archives SHALL be named after their regions, and the test base map `squiggly.v1.base-test`. Their VRTs and intermediates SHALL be named after their regions too, so a test build never touches a production region's archives or intermediates.

#### Scenario: Test build next to a full build
- **GIVEN** `squiggly.v1.terrain.australia` and its intermediates exist
- **WHEN** a test terrain build runs
- **THEN** they are unchanged

### Requirement: The sandbox opens on the test regions over our own base map
The sandbox SHALL print a preview URL that opens with both test regions in view, and the preview SHALL open over the test base map served by the local worker, not over a third-party base map. Third-party base maps stay in the preview only as options to pick for comparison.

#### Scenario: First view
- **WHEN** the operator opens the URL the sandbox prints
- **THEN** both test regions are in view over `squiggly.v1.base-test`, with no request to a third-party base-map provider

#### Scenario: Outside the test base map
- **WHEN** the operator pans beyond 146–149°E, 38–36°S
- **THEN** no base map is drawn there

### Requirement: The preview shows the generated test style
The sandbox SHALL load the generated test set (styles, coverage file and sprite from `build/test/`) into the local bucket, and the preview's Stylesheets options SHALL load the generated styles from the worker, so the sandbox shows the published style's layers, mask and sprite over the test regions.

#### Scenario: Two holes in the mask
- **WHEN** the operator picks the Squiggly Outdoor stylesheet in the sandbox and views the test regions at z7
- **THEN** both test regions show hillshade and contours through two separate holes in a translucent mask, with an edge line around each

## MODIFIED Requirements

### Requirement: Test mode is selected with --test
Each of `download-copernicus-dem.sh`, `build-vrts.sh`, `generate-osm-tiles.sh`, `generate-contours.sh` and `generate-terrain-tiles.sh` SHALL run in test mode when given `--test`: the per-region scripts build the test regions, and the base map is clipped to them. Without it they build production output.

#### Scenario: Test run
- **WHEN** the operator runs `./scripts/generate-terrain-tiles.sh --test`
- **THEN** it builds the test regions' terrain archives, not a production region's

### Requirement: Test outputs are published to dev only
The test archives (those of every region flagged `test`, and `squiggly.v1.base-test`) SHALL be published only by `./scripts/upload-tiles.sh dev`, to the dev bucket. A production upload SHALL skip them, whatever else is in `tiles/`, recognising them by the regions config's test flag rather than by name.

#### Scenario: Upload with test archives present
- **GIVEN** `tiles/` holds `squiggly.v1.terrain.australia`, `squiggly.v1.terrain.test-bright` and `squiggly.v1.base-test`
- **WHEN** the operator runs `./scripts/upload-tiles.sh production`
- **THEN** only `squiggly.v1.terrain.australia` is uploaded

#### Scenario: Publishing the test data
- **WHEN** the operator runs `./scripts/upload-tiles.sh dev`
- **THEN** exactly the test regions' archives and `squiggly.v1.base-test` are uploaded, to the dev bucket

### Requirement: Test outputs are built only when missing
The sandbox SHALL build any test archive missing from `tiles/` (the test regions' terrain and contours, and the test base map) by running the existing generation scripts in test mode, and SHALL reuse test archives that already exist. The generated test set in `build/test/` is regenerated on every start, since it takes seconds.

#### Scenario: Nothing built yet
- **GIVEN** the test regions' DEM tiles and the Australia extract are on disk, but `tiles/` holds no test archives
- **WHEN** the operator runs the sandbox
- **THEN** both test regions' terrain and contour archives and `squiggly.v1.base-test` are generated before the worker starts

#### Scenario: Archives already present
- **GIVEN** all the test archives exist
- **WHEN** the operator runs the sandbox
- **THEN** no generation script runs

### Requirement: The sandbox does not need the full DEM download
When a test region's DEM tile or VRT is not on disk, the sandbox SHALL download only the test regions' tiles and build their VRTs. When the test base map is missing and so is the Australia extract, it SHALL download the extract first.

#### Scenario: Fresh machine
- **GIVEN** `datasets/sources/` is empty
- **WHEN** the operator runs the sandbox
- **THEN** only S37/E146, S38/E146 and S37/E148 are downloaded from the DEM, plus the Australia OSM extract, before the test archives are built

### Requirement: Tiles are served by the real worker code
The sandbox SHALL serve tiles through the tile worker's own code against a local emulation of its R2 bucket, using the dev environment's configuration. TileJSON and tile URLs SHALL take the same form as production, including the version code, and SHALL point at the local worker.

#### Scenario: Versioned tile URLs
- **WHEN** a client reads `http://localhost:8787/squiggly.v1.terrain.test-bright.json`
- **THEN** its `tiles` URL is on `http://localhost:8787` and contains a version code taken from the archive's ETag, as in production

### Requirement: The worker serves exactly the test archives
Each time it starts, the sandbox SHALL reset the local bucket, load every test archive into it (the test regions' terrain and contours and `squiggly.v1.base-test`), and load the generated test set. It SHALL NOT load production archives, and SHALL fail if the worker then serves any archive other than those it loaded.

#### Scenario: Full archives on disk
- **GIVEN** `tiles/` holds both production and test archives
- **WHEN** the sandbox starts
- **THEN** the worker's index lists only the five test archives

#### Scenario: Archive left over from an earlier session
- **GIVEN** an earlier session loaded an archive that is no longer in `tiles/`
- **WHEN** the sandbox starts
- **THEN** the worker's index does not list it

### Requirement: The preview lists what the worker serves
When pointed at a worker, the preview SHALL build its worker options from that worker's index and each archive's TileJSON, not from fixed archive names. Vector archives with a `contours` layer SHALL appear under Contours, other vector archives under Maps, and raster archives under both Hillshade and Terrain.

#### Scenario: Test archives in the sidebar
- **WHEN** the preview is pointed at the sandbox worker
- **THEN** both test regions' contour archives are offered under Contours, their terrain archives under Hillshade and Terrain, and `squiggly.v1.base-test` under Maps

#### Scenario: A new archive appears without editing the preview
- **GIVEN** a new archive is added to the worker's bucket
- **WHEN** the preview is reloaded
- **THEN** it offers the new archive without any change to `preview/index.html`

#### Scenario: Pointed at dev
- **WHEN** the preview is started with `R2_PUBLIC_URL=https://dev.tweed.nz`
- **THEN** it offers the archives the dev worker serves: the same test archives as the sandbox

#### Scenario: Worker unreachable
- **WHEN** the worker's index cannot be fetched
- **THEN** the preview shows that the worker is unreachable and still offers its other options

## REMOVED Requirements

### Requirement: Test mode covers a single fixed 1°×1° area
**Reason**: The single Bright tile in `test-config.sh` is replaced by two test regions in `regions.yaml`.
**Migration**: See "Test mode covers the test regions". `test-config.sh` is deleted.

### Requirement: Test outputs are suffixed and never overwrite full archives
**Reason**: Test-region outputs are named after their regions rather than carrying a `-test` suffix; only the test base map keeps it.
**Migration**: See "Test outputs never overwrite production outputs".

### Requirement: The DEM download can fetch just the test tile
**Reason**: `--test` now selects the test regions like any other region selection.
**Migration**: `./scripts/download-copernicus-dem.sh --test` fetches the test regions' three tiles; see `map-generation/terrain`, "DEM tiles are fetched for the selected regions".

### Requirement: The sandbox opens on the test area over a global base map
**Reason**: There is no third-party base map; the sandbox opens over our own test base map.
**Migration**: See "The sandbox opens on the test regions over our own base map".
