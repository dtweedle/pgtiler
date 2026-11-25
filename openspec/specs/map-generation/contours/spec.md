# map-generation/contours Specification

## Purpose

Produces the contour archive: elevation lines traced from the DEM and packaged as vector tiles, so maps can draw the labelled terrain lines a pilot reads for slope and relief.

## Requirements

### Requirement: Contours are 20 m lines carrying their elevation
The archive SHALL hold one line per 20 m multiple of elevation, in a vector layer named `contours`, each feature with an `elevation` attribute in metres and a numeric `ID`. There is no major/minor flag; index lines are picked out in the style by elevation.

#### Scenario: Line attributes
- **WHEN** a client reads a contour feature
- **THEN** its `elevation` is a multiple of 20

#### Scenario: Styling index contours
- **WHEN** a style needs the 100 m index lines
- **THEN** it selects features where `elevation` modulo 100 is 0

### Requirement: Contour tiles span z8 to z14
The contour archive SHALL contain tiles for zoom levels 8 to 14 only, simplified per zoom, without dropping features or capping tile size, so dense mountain tiles have no holes.

#### Scenario: Zoom range
- **WHEN** the contour archive's TileJSON is read
- **THEN** `minzoom` is 8 and `maxzoom` is 14

#### Scenario: Dense alpine tile
- **WHEN** a z14 tile over steep terrain exceeds the default feature or size limits
- **THEN** every contour line in it is still present

### Requirement: Contour lines are smoothed before tracing
Each DEM tile SHALL be resampled with a smoothing spline at its native ~30 m resolution before contours are traced, so lines follow the terrain rather than stepping along the pixel grid. Smoothing adds no information.

#### Scenario: Smoothed line shape
- **WHEN** contours are traced over a steep slope
- **THEN** the lines are smooth curves, not stair-stepped along 30 m pixels

### Requirement: Contour archive carries Copernicus attribution
Each contour archive SHALL be named `squiggly.v1.contours.<region>` and carry the attribution `© Copernicus DEM`, which the Copernicus licence requires.

#### Scenario: Attribution in TileJSON
- **WHEN** a client reads `squiggly.v1.contours.australia`'s TileJSON
- **THEN** its attribution is `© Copernicus DEM`

### Requirement: Per-tile contour work resumes
Contour generation SHALL keep its traced output per DEM tile, shared by every region containing that tile. It SHALL skip any DEM tile whose traced output already exists, report a failed tile without stopping the others, and delete the intermediate smoothed rasters when the run completes. Cached output counts as done whatever parameters made it, so a parameter change needs the cache cleared first.

#### Scenario: Interrupted run
- **GIVEN** a previous run traced 600 tiles before stopping
- **WHEN** the operator runs contour generation again
- **THEN** those 600 are reported as cached and only the rest are traced

#### Scenario: One tile fails
- **WHEN** smoothing or tracing fails for one DEM tile
- **THEN** that tile is reported as failed and the remaining tiles are still processed

#### Scenario: Tile shared by two regions
- **GIVEN** a DEM tile lies inside two regions and was traced for the first
- **WHEN** contours are generated for the second
- **THEN** that tile is reported as cached, not traced again

### Requirement: Contour generation requires downloaded DEM tiles
Contour generation SHALL fail with an error naming the DEM download script when no GeoTIFFs are present.

#### Scenario: DEM not downloaded
- **GIVEN** `datasets/sources/copernicus-dem/` is missing or empty
- **WHEN** the operator runs `./scripts/generate-contours.sh`
- **THEN** it exits non-zero, telling the operator to run `./scripts/download-copernicus-dem.sh` first

### Requirement: Each region has its own contour archive
For each selected region the system SHALL trace contours from the DEM tiles inside its rectangles and package them as `tiles/squiggly.v1.contours.<region>.pmtiles`. DEM tiles outside the region are not traced for it, even if they are on disk.

#### Scenario: Test region
- **GIVEN** the whole Australian DEM is on disk
- **WHEN** the operator runs `./scripts/generate-contours.sh --region test-kosciuszko`
- **THEN** only S37/E148 is traced and `tiles/squiggly.v1.contours.test-kosciuszko.pmtiles` is written

### Requirement: A region's DEM tiles feed one contour pyramid
Contours traced from all of a region's DEM tiles SHALL be combined into a single tile pyramid in that region's archive. Each line remains a separate feature per DEM tile; lines are not merged across 1° boundaries.

#### Scenario: Line crossing a tile boundary inside a region
- **WHEN** a contour crosses 37°S between `test-bright`'s two DEM tiles
- **THEN** both halves are in `squiggly.v1.contours.test-bright` and drawn by the same layer
