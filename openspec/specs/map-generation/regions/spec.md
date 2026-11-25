# map-generation/regions Specification

## Purpose
Defines where the map has detail. One config lists the regions, and every output that depends on coverage comes from it: which DEM tiles are fetched, which terrain and contour archives exist, which sources the styles carry, where the "no map here" mask has holes, and which archives the worker may serve. Adding a region is a config edit, not a script change.

## Requirements

### Requirement: Regions are defined in regions.yaml
`regions.yaml` at the repo root SHALL list every region. Each has a kebab-case `id`, a display `name`, one or more `rectangles` as `[west, south, east, north]` in whole degrees, the spot heights and sea points used to check its terrain, and an optional `test: true` flag.

#### Scenario: A production region
- **WHEN** `regions.yaml` is read
- **THEN** it contains `australia` with the single rectangle `[112, -44, 154, -10]`

### Requirement: The config is validated before anything is built
Every script that reads the regions SHALL validate the whole config first and stop with an error naming the region and the problem if any of these fails:
- ids are unique and kebab-case;
- every region has at least one rectangle;
- each rectangle has whole-degree corners with west < east and south < north, inside -180..180 and -85..85;
- each spot height and sea point lies inside its region.

#### Scenario: Rectangle written backwards
- **GIVEN** a region with the rectangle `[154, -44, 112, -10]`
- **WHEN** any build script starts
- **THEN** it exits non-zero naming that region and the reversed rectangle, before downloading or building anything

#### Scenario: Duplicate id
- **GIVEN** two regions with the id `australia`
- **WHEN** any build script starts
- **THEN** it exits non-zero naming the duplicate id

### Requirement: Two test regions cover three DEM tiles
The config SHALL define two regions flagged `test`:
- `test-bright`, written as `[146, -38, 147, -36]` plus its northern cell `[146, -37, 147, -36]` again;
- `test-kosciuszko`, `[148, -37, 149, -36]`.

Together they cover three DEM tiles, with one shared edge and one separate tile.

#### Scenario: Test region tiles
- **WHEN** the DEM tiles of the test regions are listed
- **THEN** they are exactly S37/E146, S38/E146 and S37/E148

### Requirement: Scripts select regions the same way
Every per-region script SHALL take `--region <id>` for one region, `--test` for all test regions, and no flag for all non-test regions. An unknown id SHALL be an error naming the known ids.

#### Scenario: One region
- **WHEN** the operator runs a terrain build with `--region test-kosciuszko`
- **THEN** only that region's archive is built

#### Scenario: Unknown region
- **WHEN** the operator passes `--region nz` and no region `nz` exists
- **THEN** the script exits non-zero listing the defined region ids

### Requirement: The coverage file is the world with a hole per region
The system SHALL generate a GeoJSON coverage file holding a mask polygon and one outline feature per region carrying its id. The mask's outer ring spans -180..180 and -85.0511..85.0511, and its holes are the union of the regions' rectangles, merged so overlaps don't leave filled gaps. Rings follow RFC 7946: outer counter-clockwise, holes clockwise.

#### Scenario: Overlapping rectangles in one region
- **WHEN** the test coverage file is generated
- **THEN** `test-bright`'s two overlapping rectangles become a single hole covering 146–147°E, 38–36°S

#### Scenario: Separate regions
- **WHEN** the test coverage file is generated
- **THEN** the mask has two holes, one per test region, with mask between them along 147–148°E

#### Scenario: Ring direction
- **WHEN** any coverage file is generated
- **THEN** the mask's outer ring is counter-clockwise and every hole clockwise, checked by the generator's tests, since MapLibre renders a wrongly wound hole the same as a correct one

#### Scenario: Point in a region
- **WHEN** an app tests the point 146.96°E, 36.73°S against the test coverage file's outlines
- **THEN** it is inside `test-bright`

### Requirement: Production and test coverage are kept apart
The production coverage file SHALL be generated from the non-test regions only, and the test coverage file from the test regions only, so a test region never appears in production coverage.

#### Scenario: Production coverage
- **WHEN** the production coverage file is generated
- **THEN** it has a hole for `australia` and none for `test-bright` or `test-kosciuszko`

### Requirement: The worker allowlist comes from the config
The `ALLOWED_ARCHIVES` the worker is deployed with SHALL be generated from the config:
- `squiggly.v1.base-global` and `squiggly.v1.base-test`;
- the terrain and contour archives of every region, test regions included;
- any archive the config lists as still served while clients move off it, including the Australia-only `squiggly.v1.base`.

#### Scenario: Deploying after adding a region
- **GIVEN** a region `example` has been added to `regions.yaml`
- **WHEN** the worker is deployed
- **THEN** it allows `squiggly.v1.terrain.example` and `squiggly.v1.contours.example` without any manual edit to `wrangler.toml`

#### Scenario: Old archive names during the migration
- **GIVEN** `regions.yaml` lists `squiggly.v1.base`, `squiggly.v1.terrain` and `squiggly.v1.contours` as still served
- **WHEN** the worker is deployed
- **THEN** it allows them alongside `squiggly.v1.base-global`, `squiggly.v1.terrain.australia` and `squiggly.v1.contours.australia`, so clients still requesting the old names keep their tiles
