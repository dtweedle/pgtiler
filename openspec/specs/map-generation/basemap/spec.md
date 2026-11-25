# map-generation/basemap Specification

## Purpose

Produces the vector base map archive (roads, water, land use, places) from OpenStreetMap, in a published schema so off-the-shelf and hand-edited styles can draw it.

## Requirements

### Requirement: Working directories are created on init
Initialising the project SHALL create `datasets/sources/`, `datasets/tmp/` and `tiles/` if they do not already exist, without touching their contents.

#### Scenario: Fresh checkout
- **WHEN** the operator runs `./scripts/init.sh` in a checkout with none of the directories
- **THEN** `datasets/sources/`, `datasets/tmp/` and `tiles/` exist afterwards

#### Scenario: Existing data is kept
- **GIVEN** `tiles/` already holds archives
- **WHEN** the operator runs `./scripts/init.sh`
- **THEN** the existing archives are unchanged

### Requirement: Init downloads only the base map's source
Initialising the project SHALL NOT download elevation data. The DEM is a separate, much larger download the operator starts explicitly.

#### Scenario: Init leaves the DEM alone
- **WHEN** the operator runs `./scripts/init.sh`
- **THEN** nothing is written to `datasets/sources/copernicus-dem/`
- **AND** the output names the DEM download as a next step

### Requirement: Base map tiles follow the OpenMapTiles schema
The base map archive SHALL contain vector tiles in the OpenMapTiles schema, z0–14, with OpenStreetMap attribution in the archive metadata, so styles written for that schema render it without changes.

#### Scenario: Schema layers present
- **WHEN** the base map archive is inspected
- **THEN** its layers are the OpenMapTiles layers, such as `transportation`, `water` and `place`
- **AND** its zoom range is 0–14

#### Scenario: Attribution carried in the archive
- **WHEN** a client reads the archive's TileJSON
- **THEN** it includes the OpenStreetMap attribution

### Requirement: Low-zoom and auxiliary data is fetched automatically
Generating the base map SHALL fetch any auxiliary datasets it needs, such as Natural Earth for low-zoom land, without a separate download step.

#### Scenario: First run on a new machine
- **GIVEN** only the OSM extract is on disk
- **WHEN** the base map is generated
- **THEN** the auxiliary datasets are downloaded and used, and the build completes

### Requirement: The base map is written straight to its final archive
Generation SHALL write the PMTiles archive directly, with no intermediate MBTiles. The planet build SHALL write it under `datasets/tmp/` and move it into `tiles/` only once it is complete and named, so a failed or interrupted build never replaces a working archive.

#### Scenario: Rebuild over an existing archive
- **GIVEN** `tiles/squiggly.v1.base-global.pmtiles` already exists
- **WHEN** the global base map is regenerated and completes
- **THEN** the archive is replaced

#### Scenario: Build stopped part-way
- **GIVEN** `tiles/squiggly.v1.base-global.pmtiles` already exists
- **WHEN** the planet build fails or is stopped
- **THEN** the existing archive in `tiles/` is unchanged

### Requirement: Base map generation requires the OSM extract
A test build SHALL fail with an error naming the init script when the Australia extract is missing.

#### Scenario: Extract not downloaded
- **GIVEN** `datasets/sources/australia.osm.pbf` does not exist
- **WHEN** the operator runs `./scripts/generate-osm-tiles.sh --test`
- **THEN** it exits non-zero, telling the operator to run `./scripts/init.sh` first

### Requirement: The global base map is built from the OSM planet
`./scripts/generate-osm-tiles.sh` without `--test` SHALL build `tiles/squiggly.v1.base-global.pmtiles` from the OpenStreetMap planet file at `datasets/sources/planet.osm.pbf`, covering the whole world. When that file is missing, it SHALL download the planet first, from the AWS open-data copy, in parallel chunks.

#### Scenario: Full build
- **GIVEN** `datasets/sources/planet.osm.pbf` exists
- **WHEN** the operator runs `./scripts/generate-osm-tiles.sh`
- **THEN** `tiles/squiggly.v1.base-global.pmtiles` is written, with world bounds and zoom 0–14
- **AND** `tiles/squiggly.v1.base.pmtiles` is unchanged

#### Scenario: Planet not downloaded
- **GIVEN** `datasets/sources/planet.osm.pbf` does not exist
- **WHEN** the operator runs `./scripts/generate-osm-tiles.sh`
- **THEN** the planet is downloaded to `datasets/sources/planet.osm.pbf` before the build starts

### Requirement: The global base map is named in its metadata
The global archive's metadata name SHALL be `squiggly.v1.base-global`, so its TileJSON names it rather than Planetiler's default.

#### Scenario: TileJSON after a build
- **WHEN** a client reads `squiggly.v1.base-global`'s TileJSON
- **THEN** its name is `squiggly.v1.base-global` and it carries the OpenStreetMap attribution

### Requirement: The planet build checks its resources first
Before starting, the planet build SHALL check for Java 25 or later and at least 250 GB of free disk, and exit with an error naming what's missing if either fails. While it runs, it SHALL stop the build if free disk falls below 20 GB, so the machine never runs out.

#### Scenario: Not enough disk
- **GIVEN** 200 GB of free disk
- **WHEN** the operator runs `./scripts/generate-osm-tiles.sh`
- **THEN** it exits non-zero before building anything, saying 250 GB is needed

#### Scenario: Disk running out mid-build
- **WHEN** free disk falls below 20 GB during the build
- **THEN** the build is stopped, the script exits non-zero, and `tiles/` is unchanged

### Requirement: The planet build runs natively with a pinned Planetiler
The planet build SHALL run a pinned Planetiler release on the host's Java, not in Docker, whose VM memory is too small for the planet. It SHALL download that release on first use, verify it against its published SHA-256, and refuse to run it if they differ.

#### Scenario: First planet build on a machine
- **GIVEN** the pinned Planetiler jar isn't on disk
- **WHEN** the planet build starts
- **THEN** the jar is downloaded and its SHA-256 checked before it runs

### Requirement: Test base maps read the Australia extract
The system SHALL download the latest Geofabrik Australia extract to `datasets/sources/australia.osm.pbf`, replacing any earlier copy. `generate-osm-tiles.sh --test` SHALL build the test base map from it, in Docker.

#### Scenario: Download on init
- **WHEN** the operator runs `./scripts/init.sh` or `./scripts/download-osm-base-vectors.sh`
- **THEN** `datasets/sources/australia.osm.pbf` holds the current `australia-latest.osm.pbf` from Geofabrik

#### Scenario: Re-running replaces the extract
- **GIVEN** `datasets/sources/australia.osm.pbf` already exists
- **WHEN** the download runs again
- **THEN** the file is overwritten with the latest extract
