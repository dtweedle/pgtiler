# map-generation/styles Specification

## Purpose

Defines the MapLibre styles clients load, and how a style is published so its sources point at the tile worker that serves the archives.

## Requirements

### Requirement: Styles read every archive through the tile worker's TileJSON
Each style in `styles/` SHALL reference the base map, contour and terrain archives by the tile worker's TileJSON URLs, `https://maps.tweed.nz/{archive}.json`, never by raw archive files.

#### Scenario: Sources in a style
- **WHEN** `styles/squiggly-outdoor.json` is read
- **THEN** its `base`, `contours` and terrain sources point at `https://maps.tweed.nz/squiggly.v1.base.json`, `squiggly.v1.contours.json` and `squiggly.v1.terrain.json`

### Requirement: Terrain sources are terrarium raster-dem at 512 px
Every style source that reads the terrain archive SHALL be a `raster-dem` source with `encoding: terrarium` and `tileSize: 512`, matching how the archive is encoded.

#### Scenario: Hillshade source
- **WHEN** a style's hillshade source is read
- **THEN** it is `raster-dem` with terrarium encoding and a 512 px tile size

### Requirement: Publishing points the style at the configured worker
`./scripts/upload-style.sh` SHALL upload `styles/squiggly-outdoor.json` to the bucket root as `squiggly-outdoor.json`, with `https://maps.tweed.nz` replaced by `R2_PUBLIC_URL` in every source URL, served as JSON with a one-hour cache lifetime. Other styles in `styles/` are not published.

#### Scenario: Publishing against dev
- **GIVEN** `R2_PUBLIC_URL=https://dev.tweed.nz`
- **WHEN** the operator runs `./scripts/upload-style.sh`
- **THEN** the uploaded `squiggly-outdoor.json` references `https://dev.tweed.nz/squiggly.v1.base.json` and the other archives on the same host

### Requirement: Publishing requires a worker URL
Publishing SHALL fail with an error naming `.env.example` when `R2_PUBLIC_URL` is not set, rather than uploading a style with unrewritten sources.

#### Scenario: R2_PUBLIC_URL unset
- **WHEN** the operator runs `./scripts/upload-style.sh` without `R2_PUBLIC_URL`
- **THEN** it exits non-zero without uploading anything
