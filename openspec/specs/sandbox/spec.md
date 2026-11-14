# sandbox Specification

## Purpose

Lets changes to the map be checked at small scale on a developer's machine before a full build or a deploy: every pipeline can build a small fixed test area, producing separately named outputs that never touch the full ones.

## Requirements

### Requirement: Test mode is selected with --test
Each of `build-vrts.sh`, `generate-osm-tiles.sh`, `generate-contours.sh` and `generate-terrain-tiles.sh` SHALL run in test mode when its first argument is `--test`, and in full mode otherwise.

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

### Requirement: Test outputs are never published
The archive upload SHALL skip every `-test` archive.

#### Scenario: Upload with test archives present
- **GIVEN** `tiles/` holds full and `-test` archives
- **WHEN** the operator runs `./scripts/upload-tiles.sh`
- **THEN** only the full archives are uploaded

### Requirement: Test mode reads the full builds' source data
Test mode SHALL read the same downloaded OSM extract and DEM tiles as a full build, so no extra download is required to use it once the sources are on disk.

#### Scenario: Full sources already present
- **GIVEN** the OSM extract and the DEM tiles have been downloaded
- **WHEN** any pipeline runs with `--test`
- **THEN** it runs without downloading further source data, apart from any auxiliary data the base map fetches
