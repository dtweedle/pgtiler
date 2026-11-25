# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**pgtiler** is a local-first map tiling backend for a paragliding tracking service. It serves vector tiles, contour lines, and terrain data to MapLibre GL JS on the frontend. The stack is:

- **Martin** — open-source tile server (PMTiles/MBTiles support)
- **PMTiles** — static tile archives for OSM base map, contours, and terrain (large, not committed)
- **GDAL** — geospatial processing (contour generation, virtual raster)
- **Tippecanoe** — GeoJSON → vector tile conversion
- **rio-rgbify** — DEM → RGB terrain tile encoding (terrarium encoding)

All processing tools run inside Docker containers — no local geospatial installs needed.

## Common commands

```bash
# Start Martin tile server
docker compose up -d

# View Martin logs
docker compose logs -f martin

# Download OSM data + generate base map tiles
./scripts/init.sh
./scripts/generate-osm-tiles.sh   # the global base map from the OSM planet: native Java 25, ~5.5 h, 250 GB free

# Download Copernicus DEM for the production regions in regions.yaml
# (--region <id> for one, --test for the test regions, --dry-run to list)
./scripts/download-copernicus-dem.sh

# Build each region's VRT (terrain needs them; download-copernicus-dem.sh already runs this)
./scripts/build-vrts.sh

# Generate contour lines (parallel, outputs PMTiles)
./scripts/generate-contours.sh

# Generate RGB terrain tiles (hillshade + 3D)
./scripts/generate-terrain-tiles.sh

# Restart Martin to pick up new tile sources
docker compose restart martin

# Serve the preview page (open at http://localhost:8080)
./scripts/preview.sh

# Local sandbox: build missing test archives, serve them from the local worker
# (:8787) and open the preview against it (:8080). --rebuild regenerates them
./scripts/sandbox.sh

# Publishing: always name the environment. Dev holds only the test data, in its
# own bucket; production only the real archives
./scripts/upload-tiles.sh dev          # test archives → dev bucket (production: real archives)
./scripts/deploy-worker.sh dev         # then: production
./scripts/upload-style.sh dev          # generated style + coverage + sprite on dev.tweed.nz; refuses until its archives are served
./scripts/deploy-worker.sh --local-remote production   # new worker code vs production's real archives, read-only

# Test mode — all generation scripts accept --test for fast iteration
./scripts/download-copernicus-dem.sh --test   # just the test regions' three tiles, if the full DEM isn't downloaded
./scripts/build-vrts.sh --test
./scripts/generate-contours.sh --test
./scripts/generate-terrain-tiles.sh --test
./scripts/generate-osm-tiles.sh --test

# Regions: validate regions.yaml, and test the TypeScript tooling under scripts/
node scripts/regions.ts check
npm --prefix scripts test
node scripts/generate-styles.ts test     # styles + coverage + sprite → build/test/

# Check a region's terrain build before converting/uploading (node only)
node scripts/check-terrain.ts --region test-bright
```

The full test-and-verify workflow is in `docs/DEVELOPING.md`.

## Recording architectural decisions

Key architectural decisions live in `docs/`, one Markdown file per topic
(`docs/CACHING.md`, `docs/SERVING.md`, etc.). The developer workflow — test
mode, verifying output, what to check before a full build — is `docs/DEVELOPING.md`.

**When a decision is made that shapes how the system works — a serving strategy,
a storage layout, a cache design, a format choice — write it up there.** Not just
the conclusion: the problem that forced it, the options rejected and why, the
terminology someone would need to follow it, and explicitly which parts are
verified versus assumed. These documents are for a reader who wasn't in the
conversation.

Update the relevant file when a decision changes rather than appending a new one.
Code comments explain the line in front of you; `docs/` explains why the
shape of the system is what it is.

### Obsidian

The repo root is an Obsidian vault, and `docs/` is written for it.
`docs/DOCS.md` is the index; its *Conventions* section is the
full set of rules. In short:

- Link between notes with wikilinks — `[[CACHING#Layer 2 — The Cloudflare edge|layer 2]]`,
  `[[worker/README]]` — not Markdown links. External URLs stay Markdown links.
- Every note starts with YAML frontmatter (`tags`, `aliases`, `related`,
  `updated`). Bump `updated` when you change a note.
- Define a term once, in `docs/GLOSSARY.md`, and link to it.
- Warnings, hazards and constraints go in callouts (`> [!warning]`, `> [!danger]`, …).
- Give items other notes cite by number a block ID (`^assumption-3`).
- Heading renames break links to them — search for `#Old heading` first.
- `README.md` and the other GitHub-facing docs keep Markdown links.

## Keeping the docs current

**Before finishing any change, check whether `README.md` or `docs/` needs
updating, and say which — including when the answer is neither.** Documentation
drift is the default outcome otherwise; this check is part of the work, not a
follow-up.

- `README.md` — kept short: what the project is, setup, quick start, the
  directory tree, the deployment sequence. Detail belongs in `docs/`, not here.
- `docs/DEVELOPING.md` — how to test and verify a change: test mode, checks,
  local servers, the pre-flight list for full builds.
- `docs/` (the other notes) — anything that changes *why* the system is shaped as it is:
  a new decision, a rejected option, a revised assumption, a corrected fact.
- Also check the doc nearest the code you touched (`worker/README.md`,
  `scripts/SCRIPTS.md`) and any line references you may have invalidated.

Update the docs in the same commit as the change they describe.

## Architecture

Martin auto-serves any `.pmtiles` or `.mbtiles` file in `tiles/`. The filename (without extension) becomes the source ID — no config changes needed.

**Regions (`regions.yaml`)** say where the map has detail: each is a named set of whole-degree rectangles with its own terrain and contour archives, plus two small test regions for the sandbox. Every pipeline, upload, the worker allowlist and the styles work from it, and production has served the per-region `australia` archives and the generated style since 2026-11-25 (OpenSpec change `regional-terrain`), and the global base map since 2026-11-26 (`global-basemap`). `new-zealand` and `himalaya-karakoram` are configured and being built, not yet published (`add-nz-himalaya-regions`); see `docs/REGIONS.md`. New scripting is TypeScript run with plain `node`, in `scripts/lib/`.

**Tile sources:**
- `squiggly.v1.base-global` — OSM base map of the whole world, built from the planet (OpenMapTiles schema). `squiggly.v1.base` is the older Australia-only one, still served while clients move off it
- `squiggly.v1.contours.<region>` — vector contour lines per region (20m interval, `elevation` attribute). `squiggly.v1.contours` is the single pre-regions archive, still served while clients move off it
- `squiggly.v1.terrain.<region>` — RGB-encoded DEM per region (terrarium encoding, for hillshade), e.g. `squiggly.v1.terrain.test-bright`. `squiggly.v1.terrain` is the single pre-regions archive, still served while clients move off it

**VRT files (built by `build-vrts.sh`):**
- one `<region>-terrain.vrt` per region in `regions.yaml`, over the DEM tiles inside its rectangles (`test-bright-terrain.vrt`, `test-kosciuszko-terrain.vrt`). Contour generation reads the GeoTIFFs in `datasets/sources/copernicus-dem/` directly

**Processing pipelines (all Dockerised):**
- OSM: `Geofabrik .osm.pbf → Planetiler → .pmtiles`
- Contours, per region: `the region's DEM .tifs → gdalwarp (smooth) → gdal_contour (parallel; GeoJSON cached per DEM tile, shared by regions) → tippecanoe → .mbtiles → pmtiles → squiggly.v1.contours.<region>.pmtiles`
- Terrain, per region: `Copernicus DEM .tif → <region>-terrain.vrt → gdalwarp (merge over the region's box, on the DEM's pixel grid) → rio-rgbify (terrarium) → .mbtiles → pmtiles → squiggly.v1.terrain.<region>.pmtiles`

**Production serving (`worker/`):** a Cloudflare Worker reads the PMTiles archives out of R2 and serves `/{archive}.json` (TileJSON) and `/{archive}/{version}/{z}/{x}/{y}.{ext}` (one response per tile). Do **not** point clients at the raw `.pmtiles` objects over `pmtiles://` — the archives are 1.3 GB to ~50 GB (full-Australia terrain), far over Cloudflare's 512 MB cacheable-object limit, so every Range request misses to R2 and an oversized-object miss can be filled by fetching the whole file.

`{version}` is the first 10 chars of the archive's R2 ETag, which is already a content hash — nothing to track at upload time. It makes tile URLs content-addressed, so they cache `immutable` in the browser as well as at the edge, and a re-upload moves tiles to new URLs instead of needing a purge. TileJSON has a 5-minute TTL and is the only thing clients refetch, so redeploys propagate in minutes. `styles/*.json` are templates referencing `maps.tweed.nz`; `scripts/generate-styles.ts` turns them into per-region styles with the "no map here" mask, in `build/<set>/` (see `docs/REGIONS.md`). `maps.tweed.nz` runs the production worker, since 2026-11-24. `dev.tweed.nz` still serves the same production archives from `squiggly-maps-v1` until every client has moved to `maps.tweed.nz`; only then does dev switch to its own test-only bucket, `squiggly-maps-dev`. Every publishing command names its environment. See `worker/README.md`.

**Preview page:** `preview/index.html` uses MapLibre GL JS with OpenFreeMap as the base map and adds Martin layers on top, plus worker layers when `R2_PUBLIC_URL` is set. Run a local HTTP server to avoid CORS issues.

## Key URLs when running locally

| URL | What |
|-----|------|
| `http://localhost:3000` | Martin health / root |
| `http://localhost:3000/catalog` | All available tile sources |
| `http://localhost:3000/{source}` | TileJSON for a source |
| `http://localhost:8080` | MapLibre preview page |
| `http://localhost:8787` | Local tile worker (`sandbox.sh`, or `deploy-worker.sh --local`) |
