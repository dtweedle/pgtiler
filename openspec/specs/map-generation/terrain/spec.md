# map-generation/terrain Specification

## Purpose

Produces the terrain archive: the Copernicus DEM encoded as RGB tiles a browser decodes into heights, giving MapLibre one source for both hillshading and 3D terrain. Covers fetching the DEM it is built from and checking a build before it is published.

## Requirements

### Requirement: DEM tiles are named and stored as Copernicus publishes them
Each tile SHALL be saved as `datasets/sources/copernicus-dem/Copernicus_DSM_COG_10_<lat>_00_<lon>_00_DEM.tif`, where `<lat>` is `N`/`S` plus two digits and `<lon>` is `E`/`W` plus three digits, naming the tile's south-west corner.

#### Scenario: Tile around Bright, Victoria
- **WHEN** the tile covering 37°S–36°S, 146°E–147°E is downloaded
- **THEN** it is saved as `Copernicus_DSM_COG_10_S37_00_E146_00_DEM.tif`

### Requirement: The DEM download needs no cloud account
The download SHALL read the public `copernicus-dem-30m` S3 bucket anonymously, so it works without AWS credentials.

#### Scenario: No AWS credentials configured
- **GIVEN** the host has the AWS CLI but no AWS credentials
- **WHEN** the operator runs the DEM download
- **THEN** tiles download successfully

### Requirement: The DEM download resumes rather than restarts
The download SHALL skip any tile whose GeoTIFF already exists locally and fetch only the rest, several in parallel.

#### Scenario: Interrupted download
- **GIVEN** a previous run saved 500 of the tiles before stopping
- **WHEN** the operator runs the download again
- **THEN** only the remaining tiles are requested

#### Scenario: Everything already present
- **GIVEN** every available tile is already on disk
- **WHEN** the download runs
- **THEN** it reports nothing to download and goes straight to building the VRTs

### Requirement: Tiles Copernicus does not publish are skipped silently
A tile that cannot be fetched SHALL be skipped without failing the run, because open-ocean squares have no published tile. A real failure on a tile that does exist is skipped the same way; only the final tile count shows it, and re-running fills the gap.

#### Scenario: Open-ocean tile
- **WHEN** the download requests a tile in open ocean that Copernicus does not publish
- **THEN** no file is written for it and the run continues

### Requirement: Building VRTs requires downloaded DEM tiles
Building the VRTs SHALL fail with an error naming the download script when `datasets/sources/copernicus-dem/` holds no GeoTIFFs.

#### Scenario: VRTs before download
- **GIVEN** `datasets/sources/copernicus-dem/` is missing or empty
- **WHEN** the operator runs `./scripts/build-vrts.sh`
- **THEN** it exits non-zero, telling the operator to run `./scripts/download-copernicus-dem.sh` first

### Requirement: Terrain tiles are terrarium-encoded PNGs
Each terrain tile SHALL be a 512 px PNG whose pixels encode elevation as `(R × 256 + G + B / 256) − 32768` metres, the terrarium encoding, for zoom levels 0 to 12.

#### Scenario: Decoding a pixel
- **WHEN** a client decodes a pixel over a summit using the terrarium formula
- **THEN** the result is the elevation in metres, to within 1/256 m of the encoded value

#### Scenario: Zoom range
- **WHEN** the terrain archive's TileJSON is read
- **THEN** `minzoom` is 0 and `maxzoom` is 12

### Requirement: Terrain serves hillshade and 3D terrain from one source
The terrain archive SHALL be usable directly as a MapLibre `raster-dem` source with `encoding: terrarium` and `tileSize: 512`, for both a hillshade layer and 3D terrain. No separate hillshade archive is generated.

#### Scenario: Hillshade
- **WHEN** a style adds a `hillshade` layer on the terrain source
- **THEN** MapLibre shades relief from the decoded heights

#### Scenario: 3D terrain
- **WHEN** a style sets the terrain source as the map's terrain
- **THEN** MapLibre displaces the map surface by the decoded heights

### Requirement: Areas without DEM data encode as sea level
Anywhere inside the extent that no DEM tile covers SHALL encode as 0 m, so the output never contains invalid heights.

#### Scenario: Open ocean inside the extent
- **WHEN** a client decodes a pixel in the Tasman Sea, where Copernicus publishes no tile
- **THEN** the height is 0 m

### Requirement: Heights are resampled before encoding, never after
Downsampling to lower zooms SHALL happen on elevation values before they are encoded. Encoded tiles SHALL NOT be resampled, because blending encoded colours corrupts heights at 256 m boundaries.

#### Scenario: No boundary spikes
- **WHEN** neighbouring pixels in a max-zoom tile are compared over smooth terrain
- **THEN** no pair differs by 150 m or more

### Requirement: Terrain archive carries name, attribution and real bounds
Each terrain archive's metadata SHALL set its name to `squiggly.v1.terrain.<region>`, its attribution to `© Copernicus DEM`, and its bounds to the bounding box of the region's rectangles, clamped to ±85.0511° latitude.

#### Scenario: TileJSON after a build
- **WHEN** a client reads `squiggly.v1.terrain.australia`'s TileJSON
- **THEN** it has the attribution `© Copernicus DEM`
- **AND** its bounds are 112–154°E, 10–44°S, not whole-world

### Requirement: The served terrain archive is replaced only when complete
The new archive SHALL be written to `datasets/tmp/` and moved into `tiles/` only once conversion succeeds, so a failed or running build never leaves a partial archive where the tile server reads it.

#### Scenario: Conversion fails part way
- **GIVEN** `tiles/squiggly.v1.terrain.pmtiles` is being served
- **WHEN** a rebuild's conversion fails
- **THEN** the served archive is unchanged

### Requirement: Large terrain temporaries stay on the host disk
Every large intermediate file of the terrain build, including the conversion's temp file, SHALL be written under `datasets/` on the host rather than inside a container's own filesystem, so a full build is limited by host disk, not Docker's VM disk.

#### Scenario: Full-Australia conversion
- **WHEN** the full terrain build converts its ~49 GB MBTiles
- **THEN** the conversion's temp file is created in `datasets/tmp/`

### Requirement: Terrain encoding uses all available CPUs by default
Encoding SHALL run as many workers as the CPUs available to Docker, falling back to 4 if that cannot be determined, and the operator SHALL be able to override the count with `RGBIFY_WORKERS`.

#### Scenario: Override
- **WHEN** the operator runs `RGBIFY_WORKERS=2 ./scripts/generate-terrain-tiles.sh`
- **THEN** encoding uses 2 workers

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

### Requirement: The check flags missing archive metadata
The check SHALL report the archive's name, attribution, bounds, center, zoom range and format, and SHALL flag a problem if name, attribution or bounds is missing.

#### Scenario: Attribution missing
- **GIVEN** an MBTiles whose metadata has no attribution
- **WHEN** the check runs
- **THEN** it lists "metadata has no attribution" as a problem

### Requirement: The check reports coverage per zoom level
The check SHALL report, for each zoom level, the tile count and the longitude and latitude extent of the tiles, and SHALL stop with an error if the file has no tiles.

#### Scenario: Coverage table
- **WHEN** the check runs on a z0–12 build
- **THEN** it prints one coverage row per zoom from 0 to 12 and a total tile count

#### Scenario: Empty file
- **GIVEN** an MBTiles with no tiles
- **WHEN** the check runs
- **THEN** it exits non-zero with "no tiles"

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

### Requirement: The check scans max-zoom tiles for encoding spikes
The check SHALL scan a reproducible sample of max-zoom tiles, 12 by default and set by `--sample`, and flag any tile where neighbouring non-zero pixels differ by more than 150 m, settable with `--spike`.

#### Scenario: Encoded terrain was resampled
- **GIVEN** a build whose heights were corrupted at 256 m boundaries
- **WHEN** the check scans its max-zoom tiles
- **THEN** the affected tiles are flagged with their jump in metres

### Requirement: The check's exit status reflects whether problems were found
The check SHALL list every problem found and exit non-zero if there are any, and SHALL report "No problems found." and exit zero otherwise.

#### Scenario: Clean build
- **WHEN** no check flags a problem
- **THEN** it prints "No problems found." and exits 0

#### Scenario: Any problem
- **WHEN** at least one check flags a problem
- **THEN** it lists the problems and exits 1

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
