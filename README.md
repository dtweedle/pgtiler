# pgtiler

A local-first map tiling backend for a paragliding tracking service. Generates and serves vector tiles, contour lines, and terrain data from open datasets. Built on [Martin](https://martin.maplibre.org/) (tile server), [Planetiler](https://github.com/onthegomap/planetiler) (tile generator), and [MapLibre GL JS](https://maplibre.org/) (frontend preview).

## Documentation

| Where | What |
|---|---|
| [docs/DOCS.md](docs/DOCS.md) | Index to everything below — start here |
| [docs/DEVELOPING.md](docs/DEVELOPING.md) | Developer workflow: test mode, checking output, local servers, before and after a full build |
| [docs/GENERATION.md](docs/GENERATION.md) | How the archives are built and why each pipeline is shaped that way |
| [docs/SERVING.md](docs/SERVING.md) | How a tile reaches the screen — formats, URL schemes, request path |
| [docs/CACHING.md](docs/CACHING.md) | The four cache layers, versioning and redeploys |
| [docs/GLOSSARY.md](docs/GLOSSARY.md) | Terms used across the notes |
| [worker/README.md](worker/README.md) | Cloudflare Worker layout, config and deployment |
| [scripts/SCRIPTS.md](scripts/SCRIPTS.md) | One line per script |
| [preview/PREVIEW.md](preview/PREVIEW.md) | The MapLibre preview page and styles |

The `docs/` notes are written for [Obsidian](https://obsidian.md/): open the repo
folder as a vault and the `[[wikilinks]]` between them work, with hover previews
and backlinks. On GitHub those links show as plain text.

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) and Docker Compose — every geospatial tool runs in a container
- [AWS CLI](https://aws.amazon.com/cli/) — Copernicus DEM download, no AWS account needed
- [Python 3](https://www.python.org/) — preview server
- [Node.js](https://nodejs.org/) 25 or later, with npm — the TypeScript tooling in `scripts/` (regions, styles, `check-terrain.ts`) and the worker
- [Java](https://openjdk.org/) 25 or later — only for the global base map, which runs Planetiler natively (`brew install openjdk@25`)
- [rclone](https://rclone.org/) — only for publishing (R2 uploads)
- **Disk:** ~2.4 GB for the OSM extract and Planetiler's downloads, ~27 GB Copernicus DEM (868 tiles), ~58 GB of Australian terrain and contour archives, and for the global base map ~96 GB of planet plus its 85 GB archive. A full-Australia terrain build needs about another 175 GB while it runs, and a planet build about 224 GB. See [DEVELOPING.md](docs/DEVELOPING.md#5--pre-flight-and-the-full-build).

## Quick start

```bash
docker compose up -d                       # 1. Martin tile server on :3000
./scripts/init.sh                          # 2. OSM Australia extract (the test base map's input)
./scripts/generate-osm-tiles.sh            #    → global base map: downloads the planet, ~5.5 h, Java 25
./scripts/download-copernicus-dem.sh       # 3. DEM tiles (also builds the VRTs)
./scripts/generate-contours.sh             # 4. contours   — hours
./scripts/generate-terrain-tiles.sh        #    terrain    — hours
docker compose restart martin              # 5. pick up the new archives
./scripts/preview.sh                       # 6. http://localhost:8080
```

Every generation script takes `--test`, which builds the two small test regions
from `regions.yaml` (three DEM tiles around Bright and Kosciuszko) in minutes.
**Use it before any full build.** To see them served the way production serves
them, run `./scripts/sandbox.sh`: it builds what's missing (only the test DEM
tiles are needed) and opens the preview against a local copy of the tile worker,
with the published style and its "no map here" mask. The workflow is in
[docs/DEVELOPING.md](docs/DEVELOPING.md).

## Tile archives

| Archive | Contents | Martin source / worker archive |
|---|---|---|
| `tiles/squiggly.v1.base-global.pmtiles` | OSM vector tiles of the whole world (OpenMapTiles schema), z0–14 | `squiggly.v1.base-global` |
| `tiles/squiggly.v1.terrain.<region>.pmtiles` | Terrarium-encoded DEM for hillshade, one per region in `regions.yaml`, z0–12 | e.g. `squiggly.v1.terrain.australia` |
| `tiles/squiggly.v1.contours.<region>.pmtiles` | 20 m contour lines, `elevation` attribute, one per region, z8–14 | e.g. `squiggly.v1.contours.australia` |

The filename minus `.pmtiles` is the source ID both locally and in production.
`v1` is a schema version, bumped by hand when styles would break. Test builds are
the test regions' own archives plus `squiggly.v1.base-test`. The pre-regions
`squiggly.v1.base` (Australia only), `squiggly.v1.terrain` and
`squiggly.v1.contours` are still served while clients move off them. How each is
built: [docs/GENERATION.md](docs/GENERATION.md).

## Project structure

```
pgtiler/
├── datasets/
│   ├── sources/                         # Raw downloads — gitignored
│   │   ├── australia.osm.pbf            # OSM extract from Geofabrik
│   │   ├── copernicus-dem/              # 868 GeoTIFF tiles from AWS (~27 GB)
│   │   └── <region>-terrain.vrt         # VRT per region, read by the terrain pipeline
│   └── tmp/                             # Intermediate build artifacts — gitignored
│       ├── contours/                    # GeoJSON contour files (per tile)
│       ├── contours.mbtiles             # Intermediate vector tiles
│       ├── <region>-dem-clean.tif       # Merged DEM per region (~24 GB for australia)
│       └── <region>-terrain.mbtiles     # Intermediate RGB terrain tiles (~49 GB for australia)
├── regions.yaml                         # Where the map has detail: one entry per region
├── docker/
│   └── tippecanoe.Dockerfile            # Custom tippecanoe build
├── tiles/                               # Final tile archives served by Martin — gitignored
│   ├── squiggly.v1.base-global.pmtiles  # OSM base map of the whole world
│   ├── squiggly.v1.contours.<region>.pmtiles # Vector contour lines per region
│   └── squiggly.v1.terrain.<region>.pmtiles  # RGB-encoded terrain per region (hillshade)
├── build/                               # Generated style sets (generate-styles.ts) — gitignored
├── styles/                              # Style templates; generate-styles.ts makes the served styles
│   ├── squiggly-outdoor.json
│   └── hams-outdoor.json
├── preview/
│   ├── index.html                       # MapLibre GL JS preview page
│   ├── outdoor-style.json               # Standalone style copy (for Maputnik)
│   ├── config.js                        # Auto-generated by preview.sh (gitignored)
│   ├── styles → ../styles               # Symlink, recreated by preview.sh
│   └── PREVIEW.md                       # Preview page documentation
├── worker/                              # Cloudflare Worker serving tiles from R2
│   ├── src/                             # index, handler, router, services, utils
│   ├── wrangler.toml                    # dev + production environments
│   └── README.md                        # Worker docs
├── docs/                                # Obsidian notes — design record + workflow
│   ├── DOCS.md                          # Index — start here
│   ├── DEVELOPING.md                    # Test, verify, then build at scale
│   ├── REGIONS.md                       # Regions: the config, test regions, adding one
│   ├── GENERATION.md                    # How the archives are built, and why
│   ├── SERVING.md                       # How tiles reach the screen
│   ├── CACHING.md                       # The four cache layers
│   └── GLOSSARY.md                      # Terms used across the notes
├── scripts/
│   ├── init.sh                          # Create data dirs, download the OSM extract
│   ├── download-osm-base-vectors.sh     # Download Australia OSM extract
│   ├── download-copernicus-dem.sh       # Download Copernicus DEM tiles
│   ├── build-vrts.sh                    # Build VRT index files from DEM tiles
│   ├── generate-osm-tiles.sh            # OSM → vector tiles (Planetiler)
│   ├── generate-contours.sh             # DEM → contour lines (PMTiles)
│   ├── generate-terrain-tiles.sh        # DEM → RGB terrain (PMTiles)
│   ├── upload-tiles.sh                  # Upload production tiles to Cloudflare R2
│   ├── deploy-worker.sh                 # Deploy / run the tile worker
│   ├── upload-style.sh                  # Publish the generated style, coverage file and sprite
│   ├── check-terrain.ts                 # Verify a terrain build before upload (node)
│   ├── terrain-extent.ts                # A region's box on the DEM's pixel grid (node)
│   ├── regions.sh                       # Region selection for the shell scripts (sourced)
│   ├── preview.sh                       # Start local preview server
│   ├── sandbox.sh                       # Test regions via the local worker + preview
│   ├── regions.ts                       # regions.yaml for the shell scripts (node)
│   ├── generate-styles.ts               # Styles, coverage file and sprite per set (node)
│   ├── lib/                             # TypeScript modules + tests (npm --prefix scripts test)
│   ├── package.json                     # Script tooling's one dependency: the YAML parser
│   └── SCRIPTS.md                       # Script documentation
├── .env.example                         # R2 upload configuration template
├── docker-compose.yml                   # All services
├── martin-config.yaml                   # Martin tile server config
├── TODO.md                              # Open work
└── CLAUDE.md                            # AI assistant instructions
```


## Publishing (Cloudflare R2 + Worker)

Production tiles live in an R2 bucket and are served by a Cloudflare Worker that
returns one cacheable response per tile.

Dev (`dev.tweed.nz`) and production have separate buckets. Dev holds only the
test archives, the same ones the local sandbox serves; production holds the real
archives. Every publishing command names its environment.

1. Configure an rclone remote for R2 (steps in the header of `scripts/upload-tiles.sh`)
2. `cp .env.example .env` and fill in `R2_REMOTE`, the two buckets and the two URLs
3. `./scripts/upload-tiles.sh dev` and `./scripts/deploy-worker.sh dev` — the test data on dev, to check the edge
4. `./scripts/upload-tiles.sh production` — the real archives, already checked locally ([DEVELOPING.md](docs/DEVELOPING.md))
5. `./scripts/deploy-worker.sh production` — its allowlist comes from `regions.yaml`
6. `./scripts/upload-style.sh dev|production` — the generated style, coverage file and sprite for that environment's regions. It refuses until the worker serves every archive the style reads

> **Live on `maps.tweed.nz`** since 2026-11-24. `dev.tweed.nz` still serves the
> same production archives until every client has moved to `maps.tweed.nz`; then
> dev switches to its test-only bucket. See
> [worker/README.md](worker/README.md#custom-domain).

Point clients at `{host}/{archive}.json` (TileJSON), never at tile paths or the
raw `.pmtiles`. An upload to production is live at once, and dev holds only test
data, so a new production archive is checked locally first: see
[docs/DEVELOPING.md](docs/DEVELOPING.md#7--publish). Why it's
built this way: [docs/SERVING.md](docs/SERVING.md) and
[docs/CACHING.md](docs/CACHING.md). Worker details: [worker/README.md](worker/README.md).

## Data sources and licenses

| Dataset | Source | License |
|---------|--------|---------|
| OpenStreetMap | [Geofabrik](https://download.geofabrik.de/) | [ODbL](https://www.openstreetmap.org/copyright) |
| Copernicus GLO-30 DEM | [AWS S3](https://registry.opendata.aws/copernicus-dem/) | [Copernicus licence](https://spacedata.copernicus.eu/data-offer/core-datasets) (free, attribution required) |
| Natural Earth | [naturalearthdata.com](https://www.naturalearthdata.com/) | [Public domain](https://www.naturalearthdata.com/about/terms-of-use/) |
| OpenMapTiles schema | [openmaptiles.org](https://openmaptiles.org/) | [BSD-3-Clause](https://github.com/openmaptiles/openmaptiles/blob/master/LICENSE.md) |
