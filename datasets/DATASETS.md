# datasets/

This directory holds the raw data sources used to build tiles for the tiling service. Files downloaded here are inputs to the tile generation pipeline — they are not served directly.

**Do not commit anything in this directory to git.** The files are large (often hundreds of MB to several GB) and change over time as upstream sources publish updates. Instead, create or update a download script in `scripts/` that fetches the data you need. This keeps the repository lightweight and ensures anyone can reproduce the full dataset from scratch.

## Structure

- `sources/` — raw downloads (`.osm.pbf`, `.tif`) and the VRTs built from them
- `tmp/` — intermediate build artifacts (GeoTIFF, GeoJSON, MBTiles) and temp files
- `tmp/planetiler/` — Planetiler's temp directory. Planetiler empties it, so it's kept apart from everything else in `tmp/`
- `tmp/base-global/` — where the planet build stages its archive before naming it and moving it into `tiles/`

## Current data sources

| Path | Description |
|------|-------------|
| `sources/planet.osm.pbf` | The OpenStreetMap planet (AWS open-data copy), ~96 GB: the global base map's input. Delete it to fetch a fresh one on the next build |
| `sources/planetiler/` | The pinned Planetiler jar the planet build runs natively, checked against its published SHA-256 |
| `sources/australia.osm.pbf` | OpenStreetMap extract for Australia (Geofabrik), ~0.9 GB: the test base map's input |
| `sources/*.zip` | Natural Earth, water polygons and lake centrelines, fetched by Planetiler's `--download`, ~1.4 GB |
| `sources/copernicus-dem/*.tif` | 868 Copernicus GLO-30 DEM tiles at 30 m resolution (AWS S3), ~27 GB |
| `sources/<region>-terrain.vrt` | Virtual raster index over a region's DEM tiles, read by the terrain pipeline (built by `build-vrts.sh`): `australia-terrain.vrt`, `test-bright-terrain.vrt`, `test-kosciuszko-terrain.vrt` |
| `tmp/smoothed-dem/*.tif` | Smoothed DEM tiles for contour tracing, deleted when the run finishes |
| `tmp/contours/*.geojson` | Traced contour lines, one file per DEM tile, shared by every region containing it. Delete a tile's file to retrace it |
| `tmp/<region>-contours.mbtiles` | A region's intermediate contour vector tiles |
| `tmp/<region>-dem-clean.tif` | A region's DEM merged into one GeoTIFF over its box, for terrain; ~24 GB for `australia` |
| `tmp/<region>-terrain.mbtiles` | A region's intermediate RGB-encoded terrain tiles; ~49 GB for `australia` |
| `tmp/pmtiles*` | `pmtiles convert`'s temp file while terrain converts, about the MBTiles' size |
| `tmp/previous/` | The last terrain archive, kept for rollback before a full build |

`--test` builds the test regions' own copies (`tmp/test-bright-terrain.mbtiles`,
`tmp/test-kosciuszko-contours.mbtiles`, …).

## Adding a new data source

1. Add the download command to the appropriate script in `scripts/`.
2. Document the source URL and what it provides in the table above.
3. Run the script — the file will land in `datasets/sources/`.
4. `datasets/sources/` and `datasets/tmp/` are already in `.gitignore`. Anything else you add under `datasets/` needs adding there too.
