## ADDED Requirements

### Requirement: DEM tiles are fetched for the selected regions
The DEM download SHALL request every 1°×1° Copernicus GLO-30 tile whose square lies inside any rectangle of the selected regions (see `map-generation/regions` for selection), and nothing outside them.

#### Scenario: Test regions
- **WHEN** the operator runs `./scripts/download-copernicus-dem.sh --test`
- **THEN** exactly S37/E146, S38/E146 and S37/E148 are requested

#### Scenario: Australia
- **WHEN** the operator runs `./scripts/download-copernicus-dem.sh --region australia`
- **THEN** all 1,428 tiles in 112–154°E, 44–10°S are requested, and about 868 are saved

### Requirement: Each region has its own VRT
For each selected region the system SHALL build `datasets/sources/<region>-terrain.vrt`, a virtual raster over exactly the local DEM tiles inside that region's rectangles. Paths inside it are container paths, so it is only readable from the processing containers.

#### Scenario: Test region VRT
- **WHEN** VRTs are built for `test-bright`
- **THEN** `datasets/sources/test-bright-terrain.vrt` lists S37/E146 and S38/E146 and nothing else

### Requirement: Each region has its own terrain archive
For each selected region the system SHALL generate `tiles/squiggly.v1.terrain.<region>.pmtiles` from its VRT, covering the bounding box of the region's rectangles. Inside that box, cells outside the rectangles encode as 0 m, like open ocean.

#### Scenario: Test region archive
- **WHEN** the operator runs `./scripts/generate-terrain-tiles.sh --region test-kosciuszko`
- **THEN** `tiles/squiggly.v1.terrain.test-kosciuszko.pmtiles` is written covering 148–149°E, 37–36°S

#### Scenario: Cell outside the rectangles
- **GIVEN** a region whose rectangles cover three cells of a 2×2 box
- **WHEN** its archive is built
- **THEN** pixels in the fourth cell decode to 0 m

## MODIFIED Requirements

### Requirement: Terrain archive carries name, attribution and real bounds
Each terrain archive's metadata SHALL set its name to `squiggly.v1.terrain.<region>`, its attribution to `© Copernicus DEM`, and its bounds to the bounding box of the region's rectangles, clamped to ±85.0511° latitude.

#### Scenario: TileJSON after a build
- **WHEN** a client reads `squiggly.v1.terrain.australia`'s TileJSON
- **THEN** it has the attribution `© Copernicus DEM`
- **AND** its bounds are 112–154°E, 10–44°S, not whole-world

### Requirement: Terrain generation requires the terrain VRT
Terrain generation SHALL fail with an error naming the DEM download script and the region when a selected region's VRT does not exist.

#### Scenario: VRT missing
- **GIVEN** `datasets/sources/test-bright-terrain.vrt` does not exist
- **WHEN** the operator runs `./scripts/generate-terrain-tiles.sh --region test-bright`
- **THEN** it exits non-zero, telling the operator to run `./scripts/download-copernicus-dem.sh --region test-bright` first

### Requirement: A terrain build can be checked without modifying it
`scripts/check-terrain.ts`, run with `node`, SHALL open a terrain MBTiles read-only and need nothing beyond Node and the regions config's parser: no GDAL, no image libraries, no Docker.

#### Scenario: Run on a fresh build
- **WHEN** the operator runs `node scripts/check-terrain.ts --region test-bright` on that region's MBTiles
- **THEN** it reports on the file and leaves it unchanged

### Requirement: The check compares decoded heights with known summits and sea
At the highest zoom, the check SHALL decode the highest point within 1.5 km of each spot height listed for the region in `regions.yaml` and flag any more than 100 m from its listed height, and SHALL flag any listed sea point that decodes more than 5 m from 0.

#### Scenario: Correct build
- **WHEN** the check runs on a correct `australia` build
- **THEN** Mount Kosciuszko decodes to about 2228 m and the Tasman Sea point to 0 m, with no problem flagged

#### Scenario: Summit outside the coverage
- **WHEN** a listed summit lies outside the archive's tiles
- **THEN** it is reported as "not covered" and not flagged

#### Scenario: Extra points
- **WHEN** the operator passes `--at -36.45,148.26`
- **THEN** the decoded height at that point is reported too

## REMOVED Requirements

### Requirement: DEM tiles cover a fixed Australia bounding box
**Reason**: The download covers the selected regions from `regions.yaml` instead of one hard-coded box.
**Migration**: `./scripts/download-copernicus-dem.sh --region australia` fetches the same tiles as before; see "DEM tiles are fetched for the selected regions".

### Requirement: The terrain VRT indexes the DEM tiles in the terrain bounding box
**Reason**: There is one VRT per region instead of `australia-terrain.vrt` over a fixed box.
**Migration**: `australia-terrain.vrt` becomes `datasets/sources/australia-terrain.vrt` built from the `australia` region; see "Each region has its own VRT".

### Requirement: The terrain archive is built from the terrain VRT
**Reason**: There is one terrain archive per region instead of `squiggly.v1.terrain`.
**Migration**: `squiggly.v1.terrain` is replaced by `squiggly.v1.terrain.australia`; see "Each region has its own terrain archive" and the design's migration plan.
