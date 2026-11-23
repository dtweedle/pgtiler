## ADDED Requirements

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

## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: Contours are traced from every local DEM tile
**Reason**: Contours are built per region from that region's DEM tiles, not from whatever happens to be on disk.
**Migration**: `squiggly.v1.contours` is replaced by `squiggly.v1.contours.australia`; see "Each region has its own contour archive".

### Requirement: All DEM tiles feed one contour pyramid
**Reason**: Each region has its own pyramid.
**Migration**: See "A region's DEM tiles feed one contour pyramid".
