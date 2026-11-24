# sandbox Specification

## Purpose

Lets changes to the map be checked at small scale on a developer's machine before a full build or a deploy: every pipeline can build a small fixed test area, producing separately named outputs that never touch the full ones.

## Requirements

### Requirement: Test mode is selected with --test
Each of `download-copernicus-dem.sh`, `build-vrts.sh`, `generate-osm-tiles.sh`, `generate-contours.sh` and `generate-terrain-tiles.sh` SHALL run in test mode when its first argument is `--test`, and in full mode otherwise.

#### Scenario: Test run
- **WHEN** the operator runs `./scripts/generate-terrain-tiles.sh --test`
- **THEN** it builds the test terrain archive, not the full one

### Requirement: Test mode covers a single fixed 1°×1° area
Test mode SHALL restrict each pipeline to the one DEM tile covering 37°S–36°S, 146°E–147°E, around Bright, Victoria. The test area is hard-coded in `scripts/test-config.sh` and shared by all pipelines.

#### Scenario: Base map in test mode
- **WHEN** the base map is generated with `--test`
- **THEN** it is built from the full OSM extract clipped to 146–147°E, 37–36°S

#### Scenario: Contours in test mode
- **WHEN** contours are generated with `--test`
- **THEN** only `Copernicus_DSM_COG_10_S37_00_E146_00_DEM.tif` is traced

#### Scenario: Terrain in test mode
- **GIVEN** `./scripts/build-vrts.sh --test` has built `australia-terrain-test.vrt` over the Bright tile
- **WHEN** terrain is generated with `--test`
- **THEN** the terrain archive covers only that tile

### Requirement: Test outputs are suffixed and never overwrite full archives
Every archive, VRT and intermediate file a test run writes SHALL carry the `-test` suffix, so test and full builds coexist and a test generation run never touches a full build's archives or intermediates. `build-vrts.sh --test` is the exception: it rebuilds the full VRTs as well as the test ones.

#### Scenario: Archives side by side
- **WHEN** both full and test builds have run
- **THEN** `tiles/` holds `squiggly.v1.base`, `squiggly.v1.contours` and `squiggly.v1.terrain` archives alongside their `-test` counterparts

#### Scenario: Test build next to a full build
- **GIVEN** a full terrain archive exists
- **WHEN** a test terrain build runs
- **THEN** the full archive and its intermediates in `datasets/tmp/` are unchanged

### Requirement: Test mode reads the full builds' source data
Test mode SHALL read the same downloaded OSM extract and DEM tiles as a full build, so no extra download is required to use it once the sources are on disk.

#### Scenario: Full sources already present
- **GIVEN** the OSM extract and the DEM tiles have been downloaded
- **WHEN** any pipeline runs with `--test`
- **THEN** it runs without downloading further source data, apart from any auxiliary data the base map fetches

### Requirement: The DEM download can fetch just the test tile
In test mode, the DEM download SHALL fetch only the test area's DEM tile, skipping it if already present, and then build the VRTs in test mode.

#### Scenario: Test download on a fresh machine
- **GIVEN** `datasets/sources/copernicus-dem/` is empty
- **WHEN** the operator runs `./scripts/download-copernicus-dem.sh --test`
- **THEN** only `Copernicus_DSM_COG_10_S37_00_E146_00_DEM.tif` is downloaded
- **AND** `datasets/sources/australia-terrain-test.vrt` is built

#### Scenario: Test tile already present
- **GIVEN** the test DEM tile is already on disk
- **WHEN** the operator runs `./scripts/download-copernicus-dem.sh --test`
- **THEN** nothing is downloaded and the test VRTs are rebuilt

### Requirement: One command brings up the sandbox
`./scripts/sandbox.sh` SHALL make the test outputs available, load them into a locally running copy of the tile worker, and serve the preview pointed at that worker, then keep running until stopped. The worker SHALL listen on port 8787 and the preview on port 8080.

#### Scenario: Ready to inspect
- **GIVEN** the test archives exist in `tiles/`
- **WHEN** the operator runs `./scripts/sandbox.sh`
- **THEN** `http://localhost:8787/` lists the test archives
- **AND** `http://localhost:8080` shows the preview reading tiles from `http://localhost:8787`

### Requirement: Test outputs are built only when missing
The sandbox SHALL build any test archive that is missing from `tiles/` by running the existing generation scripts in test mode, and SHALL reuse test archives that already exist.

#### Scenario: Nothing built yet
- **GIVEN** the test DEM tile is on disk but `tiles/` holds no test terrain or contour archive
- **WHEN** the operator runs the sandbox
- **THEN** the test terrain and contour archives are generated before the worker starts

#### Scenario: Archives already present
- **GIVEN** the test terrain and contour archives exist
- **WHEN** the operator runs the sandbox
- **THEN** no generation script runs

### Requirement: --rebuild regenerates the test outputs from scratch
With `--rebuild`, the sandbox SHALL regenerate every test archive it builds, after discarding the cached test intermediates those builds would otherwise reuse, so a changed parameter takes effect.

#### Scenario: Contour interval changed
- **GIVEN** cached test contour output from an earlier run
- **WHEN** the operator changes the contour interval and runs `./scripts/sandbox.sh --rebuild`
- **THEN** the test contour archive is traced again at the new interval

### Requirement: The sandbox does not need the full DEM download
When the test DEM tile or test VRT is not on disk, the sandbox SHALL download only that tile and build the test VRT, rather than failing or downloading the whole DEM.

#### Scenario: Fresh machine
- **GIVEN** `datasets/sources/copernicus-dem/` is empty
- **WHEN** the operator runs the sandbox
- **THEN** only `Copernicus_DSM_COG_10_S37_00_E146_00_DEM.tif` is downloaded before the test archives are built

### Requirement: Tiles are served by the real worker code
The sandbox SHALL serve tiles through the tile worker's own code against a local emulation of its R2 bucket, using the dev environment's configuration. TileJSON and tile URLs SHALL take the same form as production, including the version code, and SHALL point at the local worker.

#### Scenario: Versioned tile URLs
- **WHEN** a client reads `http://localhost:8787/squiggly.v1.terrain-test.json`
- **THEN** its `tiles` URL is on `http://localhost:8787` and contains a version code taken from the archive's ETag, as in production

### Requirement: The worker serves exactly the test archives
Each time it starts, the sandbox SHALL reset the local bucket and load every test archive from `tiles/` into it, SHALL NOT load full-size archives, and SHALL fail if the worker then serves anything other than what it loaded.

#### Scenario: Full archives on disk
- **GIVEN** `tiles/` holds both full and test archives
- **WHEN** the sandbox starts
- **THEN** the worker's index lists only the test archives

#### Scenario: Archive left over from an earlier session
- **GIVEN** an earlier session loaded an archive that is no longer in `tiles/`
- **WHEN** the sandbox starts
- **THEN** the worker's index does not list it

### Requirement: The preview lists what the worker serves
When pointed at a worker, the preview SHALL build its worker options from that worker's index and each archive's TileJSON, not from fixed archive names. Vector archives with a `contours` layer SHALL appear under Contours, other vector archives under Maps, and raster archives under both Hillshade and Terrain.

#### Scenario: Test archives in the sidebar
- **WHEN** the preview is pointed at the sandbox worker
- **THEN** `squiggly.v1.contours-test` is offered under Contours, and `squiggly.v1.terrain-test` under Hillshade and Terrain

#### Scenario: A new archive appears without editing the preview
- **GIVEN** a new archive is added to the worker's bucket
- **WHEN** the preview is reloaded
- **THEN** it offers the new archive without any change to `preview/index.html`

#### Scenario: Pointed at dev
- **WHEN** the preview is started with `R2_PUBLIC_URL=https://dev.tweed.nz`
- **THEN** it offers the archives the dev worker serves

#### Scenario: Worker unreachable
- **WHEN** the worker's index cannot be fetched
- **THEN** the preview shows that the worker is unreachable and still offers its other options

### Requirement: The sandbox opens on the test area over a global base map
The sandbox SHALL print a preview URL that opens on the test area, and the preview's default base map SHALL be OpenFreeMap, matching the production plan.

#### Scenario: First view
- **WHEN** the operator opens the URL the sandbox prints
- **THEN** the whole test area (around Bright, Victoria) is in view over the OpenFreeMap base map

### Requirement: Stopping the sandbox stops everything it started
Interrupting the sandbox SHALL stop both the local worker and the preview server.

#### Scenario: Ctrl-C
- **WHEN** the operator presses Ctrl-C in the sandbox's terminal
- **THEN** nothing is left listening on ports 8787 or 8080

### Requirement: Busy ports stop the sandbox before it starts
If port 8787 or 8080 is already in use, the sandbox SHALL exit with an error naming the port before building, loading or starting anything.

#### Scenario: A worker is already running
- **GIVEN** `./scripts/deploy-worker.sh --local` is running in another terminal
- **WHEN** the operator runs the sandbox
- **THEN** it exits non-zero, naming port 8787 as in use

### Requirement: Test outputs are published to dev only
The test archives SHALL be published only by `./scripts/upload-tiles.sh dev`, to the dev bucket. A production upload SHALL skip every test archive, whatever else is in `tiles/`.

#### Scenario: Upload with test archives present
- **GIVEN** `tiles/` holds full and `-test` archives
- **WHEN** the operator runs `./scripts/upload-tiles.sh production`
- **THEN** only the full archives are uploaded

#### Scenario: Publishing the test data
- **WHEN** the operator runs `./scripts/upload-tiles.sh dev`
- **THEN** exactly the `-test` archives are uploaded, to the dev bucket
