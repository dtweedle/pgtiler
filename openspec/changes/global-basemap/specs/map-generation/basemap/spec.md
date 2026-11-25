## ADDED Requirements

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

## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: The base map's source is the Geofabrik Australia extract
**Reason**: Full builds read the OSM planet; the Australia extract is only the test build's input.
**Migration**: See "The global base map is built from the OSM planet" and "Test base maps read the Australia extract".

### Requirement: The base map archive is built from the OSM extract
**Reason**: The production base map is the global archive, `squiggly.v1.base-global`, built from the planet. `squiggly.v1.base`, built from the Australia extract, is kept as it is for clients that still request it, and isn't rebuilt.
**Migration**: See "The global base map is built from the OSM planet".
