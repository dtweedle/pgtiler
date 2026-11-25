## MODIFIED Requirements

### Requirement: Styles read every archive through the tile worker's TileJSON
Every generated style SHALL reference each archive by the tile worker's TileJSON URL, `{host}/{archive}.json`, never by raw archive files: `squiggly.v1.base-global` in the production set (`squiggly.v1.base-test` in the dev and test sets), plus each region's `squiggly.v1.terrain.<region>` and `squiggly.v1.contours.<region>`.

#### Scenario: Sources in a style
- **GIVEN** `PRODUCTION_URL=https://maps.tweed.nz` and `australia` as the only production region
- **WHEN** the production `squiggly-outdoor` style is generated
- **THEN** its sources point at `https://maps.tweed.nz/squiggly.v1.base-global.json`, `squiggly.v1.terrain.australia.json` and `squiggly.v1.contours.australia.json`

### Requirement: The base map comes only from our own archive
Every generated style SHALL take its base map from a single archive of our own: `squiggly.v1.base-global` in the production set, `squiggly.v1.base-test` in the dev and test sets. It SHALL use no third-party source. Where that archive has no tiles, nothing is drawn.

#### Scenario: Outside the base map
- **WHEN** a map using the test style is viewed somewhere the test base archive has no tiles
- **THEN** no base-map features are drawn there, and no request goes to any other base-map provider

#### Scenario: Anywhere in the world
- **WHEN** a map using the production style is viewed anywhere, inside a region or not
- **THEN** the base map is drawn from `squiggly.v1.base-global`, under the mask outside the regions
