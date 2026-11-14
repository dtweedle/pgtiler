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

### Requirement: The base map's source is the Geofabrik Australia extract
The system SHALL download the latest Geofabrik Australia extract to `datasets/sources/australia.osm.pbf`, replacing any earlier copy. The region is fixed: there is no way to choose a different extract.

#### Scenario: Download on init
- **WHEN** the operator runs `./scripts/init.sh` or `./scripts/download-osm-base-vectors.sh`
- **THEN** `datasets/sources/australia.osm.pbf` holds the current `australia-latest.osm.pbf` from Geofabrik

#### Scenario: Re-running replaces the extract
- **GIVEN** `datasets/sources/australia.osm.pbf` already exists
- **WHEN** the download runs again
- **THEN** the file is overwritten with the latest extract

### Requirement: Init downloads only the base map's source
Initialising the project SHALL NOT download elevation data. The DEM is a separate, much larger download the operator starts explicitly.

#### Scenario: Init leaves the DEM alone
- **WHEN** the operator runs `./scripts/init.sh`
- **THEN** nothing is written to `datasets/sources/copernicus-dem/`
- **AND** the output names the DEM download as a next step

### Requirement: The base map archive is built from the OSM extract
The system SHALL generate `tiles/squiggly.v1.base.pmtiles` from `datasets/sources/australia.osm.pbf`, covering the whole extract.

#### Scenario: Full build
- **GIVEN** `datasets/sources/australia.osm.pbf` exists
- **WHEN** the operator runs `./scripts/generate-osm-tiles.sh`
- **THEN** `tiles/squiggly.v1.base.pmtiles` is written
- **AND** the operator is told to restart Martin to pick it up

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
Generation SHALL write the PMTiles archive directly, replacing any existing base map archive of the same name, with no intermediate MBTiles.

#### Scenario: Rebuild over an existing archive
- **GIVEN** `tiles/squiggly.v1.base.pmtiles` already exists
- **WHEN** the base map is regenerated
- **THEN** the archive is replaced

### Requirement: Base map generation requires the OSM extract
Generation SHALL fail with an error naming the init script when the OSM extract is missing.

#### Scenario: Extract not downloaded
- **GIVEN** `datasets/sources/australia.osm.pbf` does not exist
- **WHEN** the operator runs `./scripts/generate-osm-tiles.sh`
- **THEN** it exits non-zero, telling the operator to run `./scripts/init.sh` first
