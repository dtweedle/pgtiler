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
`./scripts/upload-style.sh <environment>` SHALL upload `styles/squiggly-outdoor.json` to that environment's bucket at the same path, where its worker serves it, with every source URL's host set to the environment's URL (`DEV_URL` or `PRODUCTION_URL`). For dev, each archive SHALL be swapped for its `-test` counterpart, since dev holds only test data. Other styles in `styles/` are not published.

#### Scenario: Publishing against dev
- **GIVEN** `DEV_URL=https://dev.tweed.nz`
- **WHEN** the operator runs `./scripts/upload-style.sh dev`
- **THEN** `https://dev.tweed.nz/styles/squiggly-outdoor.json` serves the style, referencing `https://dev.tweed.nz/squiggly.v1.base-test.json` and the other test archives on the same host

#### Scenario: Publishing to production
- **GIVEN** `PRODUCTION_URL=https://maps.tweed.nz`
- **WHEN** the operator runs `./scripts/upload-style.sh production`
- **THEN** the production bucket's `styles/squiggly-outdoor.json` references `https://maps.tweed.nz/squiggly.v1.base.json` and the other production archives, and dev's style is unchanged

### Requirement: Publishing requires an environment
Publishing SHALL fail without uploading anything when no environment is named, or when the named environment's bucket or URL is not set, naming the missing setting and `.env.example`.

#### Scenario: No environment
- **WHEN** the operator runs `./scripts/upload-style.sh` with no argument
- **THEN** it exits non-zero, naming `dev` and `production`, without uploading anything

#### Scenario: Environment URL unset
- **GIVEN** `.env` has no `DEV_URL`
- **WHEN** the operator runs `./scripts/upload-style.sh dev`
- **THEN** it exits non-zero naming `DEV_URL` and `.env.example`, without uploading anything
