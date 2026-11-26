# map-generation/styles Specification

## Purpose

Defines the MapLibre styles clients load, and how a style is published so its sources point at the tile worker that serves the archives.

## Requirements

### Requirement: Styles read every archive through the tile worker's TileJSON
Every generated style SHALL reference each archive by the tile worker's TileJSON URL, `{host}/{archive}.json`, never by raw archive files: `squiggly.v1.base-global` in the production set (`squiggly.v1.base-test` in the dev and test sets), plus each region's `squiggly.v1.terrain.<region>` and `squiggly.v1.contours.<region>`.

#### Scenario: Sources in a style
- **GIVEN** `PRODUCTION_URL=https://maps.tweed.nz` and `australia` as the only production region
- **WHEN** the production `squiggly-outdoor` style is generated
- **THEN** its sources point at `https://maps.tweed.nz/squiggly.v1.base-global.json`, `squiggly.v1.terrain.australia.json` and `squiggly.v1.contours.australia.json`

### Requirement: Terrain sources are terrarium raster-dem at 512 px
Every style source that reads the terrain archive SHALL be a `raster-dem` source with `encoding: terrarium` and `tileSize: 512`, matching how the archive is encoded.

#### Scenario: Hillshade source
- **WHEN** a style's hillshade source is read
- **THEN** it is `raster-dem` with terrarium encoding and a 512 px tile size

### Requirement: Publishing points the style at the configured worker
`./scripts/upload-style.sh <environment>` SHALL generate that environment's set (the production set for `production`, the dev set for `dev`) and upload `styles/squiggly-outdoor.json`, `coverage.geojson` and the `sprites/squiggly` sheets to that environment's bucket at those same paths, where its worker serves them. Other styles are generated but not published.

#### Scenario: Publishing against dev
- **GIVEN** `DEV_URL=https://dev.tweed.nz`
- **WHEN** the operator runs `./scripts/upload-style.sh dev`
- **THEN** `https://dev.tweed.nz/styles/squiggly-outdoor.json` serves the test regions' style with its sources on `https://dev.tweed.nz`
- **AND** `https://dev.tweed.nz/coverage.geojson` serves the test coverage file

#### Scenario: Publishing to production
- **GIVEN** `PRODUCTION_URL=https://maps.tweed.nz`
- **WHEN** the operator runs `./scripts/upload-style.sh production`
- **THEN** the production bucket's style has its sources on `https://maps.tweed.nz` and its coverage file holds the production regions, and dev's are unchanged

### Requirement: Publishing requires an environment
Publishing SHALL fail without uploading anything when no environment is named, or when the named environment's bucket or URL is not set, naming the missing setting and `.env.example`.

#### Scenario: No environment
- **WHEN** the operator runs `./scripts/upload-style.sh` with no argument
- **THEN** it exits non-zero, naming `dev` and `production`, without uploading anything

#### Scenario: Environment URL unset
- **GIVEN** `.env` has no `DEV_URL`
- **WHEN** the operator runs `./scripts/upload-style.sh dev`
- **THEN** it exits non-zero naming `DEV_URL` and `.env.example`, without uploading anything

### Requirement: Styles are generated from templates and the regions config
`styles/squiggly-outdoor.json` and `styles/hams-outdoor.json` SHALL be templates. A generator SHALL write three sets, each holding the styles, the coverage file and the sprite at the paths the worker serves them from:
- a production set (non-test regions, sources on `PRODUCTION_URL`) to `build/production/`;
- a dev set (test regions, sources on `DEV_URL`) to `build/dev/`;
- a local set (test regions, sources on `http://localhost:8787`) to `build/test/`, for the sandbox.

#### Scenario: Test set
- **WHEN** the generator runs for the sandbox
- **THEN** `build/test/styles/squiggly-outdoor.json`, `build/test/coverage.geojson` and `build/test/sprites/squiggly.json` exist, and the style's sources are on `http://localhost:8787`

#### Scenario: Dev set
- **GIVEN** `DEV_URL=https://dev.tweed.nz`
- **WHEN** the generator runs for dev
- **THEN** `build/dev/` holds the same test regions' style, coverage and sprite, with sources on `https://dev.tweed.nz`

### Requirement: The base map comes only from our own archive
Every generated style SHALL take its base map from a single archive of our own: `squiggly.v1.base-global` in the production set, `squiggly.v1.base-test` in the dev and test sets. It SHALL use no third-party source. Where that archive has no tiles, nothing is drawn.

#### Scenario: Outside the base map
- **WHEN** a map using the test style is viewed somewhere the test base archive has no tiles
- **THEN** no base-map features are drawn there, and no request goes to any other base-map provider

#### Scenario: Anywhere in the world
- **WHEN** a map using the production style is viewed anywhere, inside a region or not
- **THEN** the base map is drawn from `squiggly.v1.base-global`, under the mask outside the regions

### Requirement: Each region's terrain and contours come from its own sources
For each region in the set, a generated style SHALL have a `raster-dem` source for `squiggly.v1.terrain.<region>` and a vector source for `squiggly.v1.contours.<region>`. Every template layer that reads the terrain or contour source SHALL be repeated once per region, reading that region's sources.

#### Scenario: Two test regions
- **WHEN** the test style is generated
- **THEN** it has a hillshade layer reading `squiggly.v1.terrain.test-bright` and another reading `squiggly.v1.terrain.test-kosciuszko`, and the same for each contour layer

### Requirement: Generated styles have no 3D terrain
Generated styles SHALL NOT set the map's `terrain` or carry a source for it. 3D terrain needs one terrain source covering every region, so it waits until coverage is global. Until then, terrain archives feed only hillshade.

#### Scenario: Template with 3D terrain
- **GIVEN** `styles/squiggly-outdoor.json` sets `terrain` on its `terrain` source
- **WHEN** the production style is generated
- **THEN** it has no `terrain` property and no `terrain` source, and still has a hillshade layer per region

### Requirement: The mask covers everything outside the regions
Every generated style SHALL draw the coverage file's mask polygon as a `fill-pattern` layer using the `no-coverage` image, translucent so the map beneath stays readable, inserted directly below the first symbol (label) layer, at the same opacity at every zoom. It SHALL draw the region outlines, not the mask polygon, as an edge line, also at every zoom.

#### Scenario: Wandering out of a region
- **WHEN** the production style is viewed at z8 just outside Australia's rectangle
- **THEN** the base map shows faintly through the mask pattern, and place names are drawn above the mask

#### Scenario: Global view
- **WHEN** the production style is viewed at z3 or below
- **THEN** the mask is drawn at the same opacity as at z8, with each region a clear hole outlined by its edge line

#### Scenario: No line down the antimeridian
- **WHEN** the production style is viewed at z2 across 180°
- **THEN** no edge line is drawn along the antimeridian, and the mask pattern is continuous across it

### Requirement: The mask image ships in the style's sprite
Every generated style SHALL declare the sprite `{host}/sprites/squiggly`, whose sheets at 1× and 2× contain the `no-coverage` image. Until final artwork exists, the image is a placeholder pattern.

#### Scenario: Sprite resolves
- **WHEN** MapLibre loads a generated style
- **THEN** it fetches `/sprites/squiggly.json` and `/sprites/squiggly.png` (or the `@2x` pair) and finds `no-coverage`

### Requirement: A style is published only when its archives are served
Before uploading anything, `./scripts/upload-style.sh <environment>` SHALL fetch the TileJSON of every archive the generated style references from that environment's URL, and SHALL stop without uploading if any of them fails, naming the archive.

#### Scenario: Archive not uploaded yet
- **GIVEN** the production worker doesn't serve `squiggly.v1.terrain.australia`
- **WHEN** the operator runs `./scripts/upload-style.sh production`
- **THEN** it exits non-zero naming `squiggly.v1.terrain.australia`, and the production style, coverage file and sprite are unchanged

### Requirement: Minor contour lines appear later than index lines
The published style SHALL draw the 100 m index contour lines from a lower zoom than the 20 m minor lines, fading each in over one zoom level: index lines from z9 (full by z10), minor lines from z11 (full by z12). Contour archives keep every 20 m line from z8; only the style decides what shows. The contour line layers SHALL have a minimum zoom of 9, so no contour tiles are fetched where none are drawn.

#### Scenario: Zoomed out over steep terrain
- **WHEN** the published style is viewed at z10 over a region's contours
- **THEN** index lines are drawn and minor lines are not

#### Scenario: Zoomed in
- **WHEN** it is viewed at z12 or closer
- **THEN** both index and minor lines are drawn, index lines heavier

#### Scenario: Below the fade
- **WHEN** it is viewed below z9
- **THEN** no contour tiles are requested
