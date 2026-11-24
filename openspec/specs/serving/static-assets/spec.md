# serving/static-assets Specification

## Purpose
Serves the small non-tile files a map needs (published styles, the coverage file and sprites) from the same worker and host as the tiles, so a client loads a whole map from one origin and the bucket itself never needs to be public.

## Requirements

### Requirement: Assets are served from fixed paths
The worker SHALL serve each asset from the R2 object whose key equals its path without the leading slash: styles at `/styles/{name}.json`, the coverage file at `/coverage.geojson`, and sprites at `/sprites/{name}.json`, `/sprites/{name}.png`, `/sprites/{name}@2x.json` and `/sprites/{name}@2x.png`.

#### Scenario: Published style
- **GIVEN** the bucket holds `styles/squiggly-outdoor.json`
- **WHEN** a client requests `/styles/squiggly-outdoor.json`
- **THEN** the worker answers 200 with that object's contents

#### Scenario: High-density sprite
- **GIVEN** the bucket holds `sprites/squiggly@2x.png`
- **WHEN** MapLibre requests `/sprites/squiggly@2x.png` for a style whose sprite is `/sprites/squiggly`
- **THEN** the worker answers 200 with the image

### Requirement: Nothing else in the bucket is served as an asset
Only the asset paths SHALL be served as files. An asset `{name}` SHALL start with a letter or digit and contain only letters, digits, `.`, `_` and `-`; any other path is answered 404 without reading storage. No asset path SHALL serve a `.pmtiles` archive.

#### Scenario: Archive requested through an asset path
- **WHEN** a client requests `/styles/squiggly.v1.terrain.pmtiles`
- **THEN** the worker answers 404 and reads nothing from storage

#### Scenario: Traversal attempt
- **WHEN** a client requests an asset path whose name contains `..`
- **THEN** the worker answers 404 without reading storage

### Requirement: Asset routes leave tile routes unchanged
Asset paths SHALL NOT overlap the tile and TileJSON routes, so every existing archive URL keeps its meaning.

#### Scenario: TileJSON next to a style
- **WHEN** a client requests `/squiggly.v1.base.json` and `/styles/squiggly-outdoor.json`
- **THEN** the first is the base archive's TileJSON and the second is the style

### Requirement: Assets are typed by their extension
The worker SHALL send `.json` assets as `application/json; charset=utf-8`, `.geojson` as `application/geo+json` and `.png` as `image/png`, whatever content type the object was uploaded with.

#### Scenario: Coverage file
- **WHEN** a client requests `/coverage.geojson`
- **THEN** the response has `Content-Type: application/geo+json`

### Requirement: Assets are briefly cacheable and revalidated, like TileJSON
Assets SHALL be sent with `Cache-Control: public, max-age=300, stale-while-revalidate=3600` and the R2 object's ETag. A request whose `If-None-Match` matches SHALL be answered 304. Assets SHALL NOT be stored in the edge cache, so a re-uploaded style, coverage file or sprite reaches clients within those lifetimes.

#### Scenario: Style re-uploaded
- **GIVEN** a client loaded `/styles/squiggly-outdoor.json` more than five minutes ago
- **WHEN** the style is re-uploaded and the client loads the map again
- **THEN** it receives the new style

#### Scenario: Revalidation
- **WHEN** a client repeats an asset request with the ETag it received, and the object is unchanged
- **THEN** the worker answers 304 with no body

### Requirement: A missing asset is an uncached 404
An asset path whose object is not in the bucket SHALL be answered 404 with a JSON error and `Cache-Control: no-store`, so uploading it later takes effect at once.

#### Scenario: Coverage file not uploaded yet
- **GIVEN** the bucket has no `coverage.geojson`
- **WHEN** a client requests `/coverage.geojson`
- **THEN** the worker answers 404 with `Cache-Control: no-store`

### Requirement: Assets can be loaded from any page
Asset responses SHALL carry the same cross-origin headers as tiles, so MapLibre on another origin can load styles, coverage and sprites.

#### Scenario: Style loaded from another origin
- **WHEN** a page on another origin loads `/styles/squiggly-outdoor.json`
- **THEN** the response carries `Access-Control-Allow-Origin` from `CORS_ORIGIN`
