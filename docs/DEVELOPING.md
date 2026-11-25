---
tags:
  - docs
  - developing
  - testing
aliases:
  - Developer workflow
  - Testing
  - Verifying pipelines
related:
  - "[[GENERATION]]"
  - "[[SERVING]]"
  - "[[worker/README]]"
  - "[[scripts/SCRIPTS]]"
updated: 2026-11-26
---

# Developing

How to change pgtiler without wasting a multi-hour build or publishing a broken
archive. Setup and the main commands are in [[README]]; why each pipeline is
shaped the way it is, is in [[GENERATION]].

> [!abstract] The rule
> Prove a change at the smallest scale that could show it's wrong, then go up a
> rung. A full Australia build takes hours, and an archive uploaded to production
> is live the moment it lands. Dev has its own bucket holding only the test data,
> so it shows test changes on the real edge without touching production.

```mermaid
flowchart TD
    A["1 · Test mode<br/>one 1°×1° tile · minutes"] --> B["2 · Check the output<br/>header · coverage · decoded values"]
    B --> C["3 · Look at it<br/>sandbox, or Martin + preview"]
    C --> D["4 · Worker<br/>unit tests · local worker"]
    D --> E["5 · Full build<br/>hours — pre-flight first"]
    E --> F["6 · Check the full output<br/>same checks, all of Australia"]
    F --> G["7 · Publish<br/>test data to dev · real archives to production"]
```

---

## One-time setup

Beyond the [[README#Prerequisites|prerequisites]]:

```bash
docker compose up -d                  # Martin on :3000 — stays running
cp .env.example .env                  # then fill in R2_BUCKET, R2_REMOTE, R2_PUBLIC_URL
cd worker && npm install && npx wrangler login && cd ..   # worker work only
rclone config                         # uploads only — steps in scripts/upload-tiles.sh
```

Docker Desktop's resource settings matter for the DEM pipelines: give it most of
your CPUs (the terrain encoder uses one worker per CPU Docker reports) and enough
memory for several GDAL processes at once.

### The tools

All processing runs in Docker; nothing geospatial is installed on the host.

| Service | Image | Profile | Purpose |
|---|---|---|---|
| `martin` | `ghcr.io/maplibre/martin` | default | Tile server (PMTiles/MBTiles) on :3000 |
| `planetiler` | `ghcr.io/onthegomap/planetiler` | `generate` | OSM → OpenMapTiles vector tiles |
| `gdal` | `ghcr.io/osgeo/gdal:alpine-normal-latest` | `tools` | `gdalbuildvrt`, `gdalwarp`, `gdal_contour` |
| `rgbify` | `helmi03/rio-rgbify` (amd64, emulated on Apple Silicon) | `tools` | DEM → terrarium RGB tiles |
| `tippecanoe` | built from `docker/tippecanoe.Dockerfile` (arm64) | `tools` | GeoJSON → vector MBTiles |
| `pmtiles` | `protomaps/go-pmtiles` | `tools` | MBTiles → PMTiles, `show` |

`tools` services run on demand (`docker compose run --rm <service>`) and never
start with `docker compose up`.

### Local URLs

| URL | What |
|---|---|
| `http://localhost:3000/catalog` | Every source Martin has discovered |
| `http://localhost:3000/{source}` | TileJSON for a source |
| `http://localhost:3000/{source}/{z}/{x}/{y}` | A tile — no version segment, no extension |
| `http://localhost:8080` | MapLibre preview page (`./scripts/preview.sh`) |
| `http://localhost:8787` | Tile worker, when run by `sandbox.sh` or `deploy-worker.sh --local` |

---

## 1 · Test mode

Every generation script takes `--test`, which builds the two
[[REGIONS#The test regions|test regions]] from `regions.yaml` instead of the
production ones: `test-bright`, 2×1 tiles around Bright, Mt Buffalo and Mt
Buller, and `test-kosciuszko`, one tile at Kosciuszko. That's alpine terrain,
good paragliding and plenty of relief to judge contours and hillshade against,
plus a seam between DEM tiles and two separate holes in the mask.

The DEM pipelines need only the test regions' three tiles, not the full 27 GB
download. On a new machine, fetch just those; it builds the test VRTs too:

```bash
./scripts/download-copernicus-dem.sh --test # the test regions' tiles, then build-vrts.sh --test
```

```bash
./scripts/build-vrts.sh --test              # the test regions' VRTs (seconds)
./scripts/generate-terrain-tiles.sh --test  # both test regions, about a minute
./scripts/generate-contours.sh --test       # 1–2 minutes
./scripts/generate-osm-tiles.sh --test      # about 2 minutes — reads the full .pbf, clips to the test regions
docker compose restart martin               # pick up the new archives
```

Test terrain and contours are named after their regions, like any region's:
`tiles/squiggly.v1.terrain.test-bright.pmtiles`,
`tiles/squiggly.v1.contours.test-kosciuszko.pmtiles` and so on, intermediates
`datasets/tmp/test-bright-*`. The test base map is `squiggly.v1.base-test`,
the Australia extract clipped to the test regions' box, 146–149°E, 38–36°S.
Test outputs sit alongside the full archives and appear as separate options in
the preview, so they never overwrite real output.

The worker's test suite reads two of these, `squiggly.v1.base-test` and
`squiggly.v1.terrain.test-bright` (see [[#4 · Worker]]), so regenerate them when
a pipeline's output format changes.

> [!warning] Contours cache their per-tile output
> `generate-contours.sh` skips any DEM tile whose GeoJSON already exists in
> `datasets/tmp/contours/`, shared by every region. That's what makes it
> resumable, and it also means **a parameter change does nothing until you
> delete the cached tiles**. `./scripts/sandbox.sh --rebuild` clears the test
> regions' three; for everything:
> ```bash
> rm -rf datasets/tmp/contours
> ```
> Terrain and OSM always rebuild from scratch.

### What test mode can't tell you

> [!important] Things only scale reveals
> - **Seams at scale.** `test-bright`'s two tiles share one edge, along 37°S,
>   which catches a seam between DEM tiles. Problems that need many tiles, or
>   tile corners where four meet, only show up in a larger build: use a scratch
>   region (below).
> - **Runtime, memory and disk.** A full build is roughly 868× the work. Use the
>   [[#5 · Pre-flight and the full build|pre-flight]] estimates, not the test
>   timings.
> - **Multipart ETags.** Test archives upload in one part and get plain MD5
>   ETags; production archives are multipart. See [[CACHING#Assumptions]].
> - **The edge cache across PoPs** and the production hostname.

A middle rung, a few-dozen-tile build that catches seams in tens of minutes
instead of hours, is a scratch region. Put it in a scratch config and point
`REGIONS_FILE` at it, so `regions.yaml` stays as it is:

```bash
cat > /tmp/scratch-regions.yaml <<'YAML'
regions:
  - { id: scratch, name: Scratch, test: true, rectangles: [[146, -37, 154, -27]] }
YAML
export REGIONS_FILE=/tmp/scratch-regions.yaml
./scripts/build-vrts.sh --region scratch
./scripts/generate-terrain-tiles.sh --region scratch
node scripts/check-terrain.ts --region scratch --at -36.4559,148.2633
```

Flag it `test` so no production upload would ever pick it up, and delete its
outputs afterwards (`tiles/squiggly.v1.terrain.scratch.pmtiles`,
`datasets/tmp/scratch-*`, `datasets/sources/scratch-terrain.vrt`). The March
benchmark built the same 146–154°E, 27–37°S box, 69 DEM tiles, in about 22
minutes for terrain.

---

## 2 · Check the output

### Archive header and metadata

```bash
docker compose run --rm pmtiles show /data/tiles/squiggly.v1.terrain.test-bright.pmtiles
```

`generate-terrain-tiles.sh` prints this at the end. What to look for:

| Archive | Tile type | Zoom | Bounds | Attribution |
|---|---|---|---|---|
| `terrain.<region>` | png | 0–12 | the region's box, half a pixel west and north: ≈ 146,-38 → 147,-36 for `test-bright`, 148,-37 → 149,-36 for `test-kosciuszko`, 112,-44 → 154,-10 for `australia` | `© Copernicus DEM` |
| `contours` | mvt | 8–14 | DEM extent | `© Copernicus DEM` |
| `base` | mvt | 0–14 | the OSM extract (or the test bounds) | OpenMapTiles / OSM |

Terrain archives built before October 2026 show whole-world bounds and no
attribution. The script now sets both (see [[GENERATION#Pipeline 3 — Terrain]]).

### Terrain: decode it and look for corruption

```bash
node scripts/check-terrain.ts --region test-bright          # datasets/tmp/test-bright-terrain.mbtiles
node scripts/check-terrain.ts --region australia --sample 40
node scripts/check-terrain.ts --region test-kosciuszko --at -36.45,148.26   # plus a point of your own
```

This reads the region's intermediate MBTiles, read-only, so run it after
encoding and before conversion or upload. It needs only node: no GDAL, image
libraries or Docker. It reports:

- **Metadata:** name, attribution and bounds present.
- **Coverage:** tile count and lon/lat extent per zoom. The full build should
  span about 112–154°E and 10–44°S at z12. If it covers only 146–154°E,
  you're looking at the old Eastern Seaboard build.
- **Spot heights:** the highest decoded point within 1.5 km of each summit the
  region lists in `regions.yaml`, plus its sea points, which must decode to 0.
  `australia` lists Kosciuszko 2228 m, Hotham 1861 m, The Horn 1723 m, Ossa,
  Bartle Frere, Zeil, Bluff Knoll and Uluru, and a Tasman Sea point;
  `test-bright` The Horn and Mt Buller; `test-kosciuszko` Kosciuszko. Readings
  within a few tens of metres are normal: Copernicus is a surface model.
- **Spike scan:** the largest jump between neighbouring pixels in a sample of
  z12 tiles, ignoring the 0 fill. Normal terrain stays in the tens of metres.
  Resampling *encoded* terrarium corrupts heights at every 256 m boundary,
  which shows up as jumps of 100+ m ([[GLOSSARY#Terrarium encoding]]).

It exits non-zero and lists the problems if anything fails.

Reference results:
- **Test regions:** The Horn reads 1703 m, Mt Buller 1798 m, Kosciuszko 2226 m.
- **Full Australia, October 2026:** Kosciuszko 2226 m, Hotham 1860 m, Ossa
  1609 m, Zeil 1518 m, Uluru 856 m, Bluff Knoll 1061 m, Bartle Frere 1538 m.
  That's 73 m low but inside tolerance. The Tasman Sea reads 0 m, and the
  spike-scan maximum is 25 m.

> [!warning] A `-test` archive is only as trustworthy as whatever last wrote it
> The checker reads the MBTiles, not the `.pmtiles` that Martin serves. Until
> 2026-10-22, `tiles/squiggly.v1.terrain-test.pmtiles` was the output of the
> March benchmark's broken GDAL-from-terrarium-VRT run
> ([[GENERATION#Pipeline 3 — Terrain]]). The script's own MBTiles passed, while
> the preview showed spikes along the 256, 512 and 768 m contours. If the preview
> disagrees with the checker, rerun `generate-terrain-tiles.sh --test` before
> debugging anything else. Benchmark output belongs in `datasets/tmp/`, never `tiles/`.

> [!tip] Cross-checking against the source DEM
> To compare a decoded height with the raw DEM at the same point:
> ```bash
> docker compose run --rm gdal gdallocationinfo -valonly -wgs84 \
>   /data/datasets/sources/test-bright-terrain.vrt 146.7667 -36.7667
> ```
> Arguments are longitude then latitude. Expect small differences, because the
> tile value is resampled.

### Contours and base

There's no decoding script for the vector archives. `pmtiles show` plus a look in
the preview covers them. For contours, check the metadata lists layer `contours`
with fields `elevation` and `ID`. There is no `is_major` field: see
[[GENERATION#Pipeline 2 — Contours]].

---

## 3 · Look at it

The quickest way to look at test output is the sandbox. It serves the test
regions through the real worker code, the same path production uses, with the
style production publishes:

```bash
./scripts/sandbox.sh              # worker on :8787, preview on :8080; Ctrl-C stops both
./scripts/sandbox.sh --rebuild    # regenerate the test archives first
```

What it does:
1. **Builds whichever of the five test archives is missing:** both test regions'
   terrain and contours, and `squiggly.v1.base-test`. It fetches only the test
   regions' three DEM tiles if the full DEM isn't downloaded, and the Australia
   extract if the base map needs it. From scratch that's about 5 minutes:
   terrain 71 s, contours 91 s, the base map 2 minutes (measured 2026-11-25).
2. **Generates the test style set** (`build/test/`: the styles, coverage file and
   sprite, on `http://localhost:8787`) every start.
3. **Resets the local worker's R2 emulation and loads both into it,** then checks
   the worker serves exactly the five archives and the style set.
4. **Prints a preview URL with both test regions in view.** The preview opens over
   the worker's test base map, not a third-party one. The worker's log goes to
   `datasets/tmp/sandbox-worker.log`.

Then pick **Stylesheets → Squiggly Outdoor**: the generated style, with both
regions' hillshade and contours showing through two holes in the "no map here"
mask. Compare it with the
[[openspec/changes/archive/2026-11-25-regional-terrain/inspection/index|test regions' inspection report]],
view by view; each view says what a correct render looks like. The `(worker)` options in the sidebar show each archive on its own.

> [!note] What the sandbox can't show
> Local objects get single-part MD5 ETags and there's no edge cache, so multipart
> versioning and caching across PoPs still need [[#4 · Worker|`--local-remote`]]
> or [[#7 · Publish|dev]]. `--rebuild` matters after changing a
> contour parameter: it clears the test regions' cached per-tile contours, which
> a plain build would reuse.

To look at full builds, use Martin instead:

```bash
docker compose restart martin     # after any new archive
./scripts/preview.sh              # http://localhost:8080
```

The sidebar has option groups: **Maps**, **Contours**, **Hillshade**,
**Terrain** and **Stylesheets**. The Martin options list every archive in Martin's
catalog, so each region's archives appear as soon as they're built. If
`R2_PUBLIC_URL` is set, the page also lists every archive that worker serves, read
from its index (see [[#7 · Publish]]). Details are in
[[preview/PREVIEW]].

> [!note] Without a worker, Stylesheets read production
> With no `R2_PUBLIC_URL`, they load the templates in `styles/`, which point at
> `maps.tweed.nz`, the production worker. Use the Maps, Contours, Hillshade and
> Terrain options to look at a local build, or the sandbox to see the generated
> style.

What to look for:

- **Hillshade and 3D terrain:** spikes, pits or terracing that follow contour
  lines (encoding corruption); straight-line seams along whole-degree lines
  (tile edges, full builds only); flat holes where land should be (nodata).
- **Contours:** lines that stay continuous across zooms 8–14. Visibly stepped,
  grid-following lines mean the smoothing pass didn't run. Gaps in dense
  alpine areas mean features were dropped.
- **Base:** the test base map is clipped to 146–149°E, 38–36°S. Outside it the
  style draws only its background colour, the land colour, so sea and land look
  the same there. That's expected.
- **The mask** (generated styles only): two clear holes, a dashed edge line on
  each region boundary and nowhere else, labels sharp above the mask, nothing
  at z3 and full strength by z5.

---

## 4 · Worker

```bash
cd worker
npm run typecheck     # worker source and tests, separately
npm test              # vitest against the real test archives in tiles/
```

Both run automatically before `deploy-worker.sh dev` and `production`, which
abort on failure.

To run the worker itself locally against the test archives, use the sandbox
([[#3 · Look at it]]). It loads the archives into the R2 emulation and starts the
worker, and you can query it directly while it runs:

```bash
./scripts/sandbox.sh

curl -s http://localhost:8787/                                  # archive index
curl -s http://localhost:8787/squiggly.v1.terrain.test-bright.json   # TileJSON: check bounds + attribution
curl -s http://localhost:8787/styles/squiggly-outdoor.json            # the generated test style
```

`./scripts/deploy-worker.sh --local` starts the worker alone, against whatever the
emulation already holds. It passes `--local-upstream localhost:8787`; without
that, `wrangler dev --env dev` presents requests as arriving on `dev.tweed.nz`,
and TileJSON would send clients to the real dev worker for tiles.

`./scripts/deploy-worker.sh --local-remote` runs the same worker against a
**real** bucket, read-only: dev's by default, or production's with
`--local-remote production`. The production form is how new worker code meets
production's real archives before it's deployed. It can't check a new *archive*
before it goes live, because anything in the production bucket is already served.
Layout, config and deploy targets are in [[worker/README]].

---

## 5 · Pre-flight and the full build

- [ ] The changed pipeline passes steps 1–3 in test mode.
- [ ] **Disk:** `df -h .` Needs on top of what's already there:
  - Terrain, measured on the October 2026 build: a 24 GB merged GeoTIFF, a 49 GB
    MBTiles, a conversion temp file that grows to about the MBTiles' size, and a
    52 GB PMTiles. Allow about 175 GB.
  - Contours: the smoothed DEM tiles, about 50 MB each uncompressed (≈ 45 GB
    for 868), held until the run finishes, plus the GeoJSON.
- [ ] **Docker's own disk:** big temporary files must go to a bind mount, not the
  container's `/tmp`. Docker Desktop's VM disk is 58 GB and shared with every
  image. The terrain convert step passes `--tmpdir` for this reason
  ([[GENERATION#Problem 2 — the temp file landed on Docker's small disk]]).
- [ ] **Docker resources:** CPUs and memory set as above. Override the terrain
  worker count with `RGBIFY_WORKERS=N` if needed.
- [ ] **Time:** terrain for all of Australia, measured with 8 workers: 17 min to
  merge and 5 h 20 min to encode. Then hours more to convert, until the missing
  index is fixed ([[GENERATION#Problem 1 — no index on the tiles table]]).
  Contours take hours.
- [ ] **Keep the Mac awake:** prefix the command with `caffeinate -is`.
- [ ] **Keep the current archive for rollback,** outside `tiles/`. Martin serves
  everything in `tiles/`.
  ```bash
  mkdir -p datasets/tmp/previous
  cp tiles/squiggly.v1.terrain.australia.pmtiles datasets/tmp/previous/
  ```
  The terrain script only replaces `tiles/squiggly.v1.terrain.australia.pmtiles`
  once the new one is fully written, so the old archive keeps serving locally
  until then.

```bash
caffeinate -is ./scripts/generate-terrain-tiles.sh --region australia
```

### The global base map

The planet build checks Java and disk itself and stops before the disk fills, so
its pre-flight is short:

- [ ] **Java 25 or later** (`java -version`; `brew install openjdk@25`).
- [ ] **Disk:** 250 GB free, or 350 GB if `datasets/sources/planet.osm.pbf` isn't
  downloaded yet. Delete that file first if you want fresh OSM data.
- [ ] **Time:** about 5.5 hours including the download, so start it overnight. It
  keeps the Mac awake itself.
- [ ] **Nothing else using Planetiler's temp directory** (`datasets/tmp/planetiler/`),
  such as a `--test` base-map build: Planetiler empties it.

```bash
./scripts/generate-osm-tiles.sh
docker compose restart martin   # then check tiles/squiggly.v1.base-global.pmtiles in the preview
```

> [!note] Docker can keep a replaced archive's disk space
> After an archive in `tiles/` is replaced, Docker Desktop's file sharing can
> keep the old file open, so its space isn't freed even after Martin restarts.
> Restarting Docker Desktop releases it.

## 6 · Check the full output

Run the same checks as step 2 at full scale:

```bash
node scripts/check-terrain.ts --region australia --sample 40
docker compose run --rm pmtiles show /data/tiles/squiggly.v1.terrain.australia.pmtiles
docker compose restart martin && ./scripts/preview.sh
```

In the preview, visit places the test regions can't represent: the Kimberley, the
Flinders Ranges, Tasmania, the Great Dividing Range. Also check a whole-degree
line or two for seams.

---

## 7 · Publish

Dev and production each have their own bucket, and every publishing command names
one (`openspec/specs/serving/environments/` has the rules):

> [!warning] Not yet: dev still serves production's archives
> Until every client has moved from `dev.tweed.nz` to `maps.tweed.nz`, dev stays
> bound to `squiggly-maps-v1` (see `worker/wrangler.toml`). Binding it to the test
> bucket early took users' tiles away on 2026-11-24. `upload-tiles.sh dev` still
> fills `squiggly-maps-dev`, but nothing serves it yet. What follows is how it
> works once dev has switched.

- **dev** (`dev.tweed.nz`, bucket `squiggly-maps-dev`) holds the test data and
  nothing else: the same test archives the sandbox serves, plus a style pointed at
  them. Use it to see a change on the real edge and Workers runtime, which the
  sandbox can't reproduce.
- **production** (`maps.tweed.nz`, bucket `squiggly-maps-v1`) holds the real
  archives and never receives test data.

### Test data to dev

```bash
./scripts/upload-tiles.sh dev        # the test regions' archives and squiggly.v1.base-test → squiggly-maps-dev
./scripts/deploy-worker.sh dev       # when the worker code or regions.yaml changed
./scripts/upload-style.sh dev        # the test regions' style, coverage file and sprite, on dev.tweed.nz
```

Every upload is multipart (`--s3-upload-cutoff 0`, 64 MB parts), even for a
15 MB test archive, so dev's ETags take the same `<hash>-<parts>` form as
production's and the version code is derived the same way
([[CACHING#^assumption-2|Assumption 2]]). Verify on dev:

```bash
curl -s https://dev.tweed.nz/                                   # exactly the test archives
curl -sD- -o /dev/null https://dev.tweed.nz/squiggly.v1.terrain.test-bright.json | grep -i etag   # ends in -<parts>
R2_PUBLIC_URL=https://dev.tweed.nz ./scripts/preview.sh         # real browser, real edge
```

### Real archives to production

```bash
./scripts/upload-tiles.sh production --dry-run    # check what would go, then without --dry-run
./scripts/deploy-worker.sh production --dry-run   # check the allowlist, then without --dry-run
./scripts/upload-style.sh production              # refuses until the worker serves every archive
```

`upload-tiles.sh production` uploads `squiggly.v1.base-global` and each production
region's archives from `tiles/`, as `regions.yaml` lists them, and nothing else
there; rclone skips unchanged ones. To upload just the archive that changed, the
explicit form leaves no doubt:

```bash
source .env
rclone copyto tiles/squiggly.v1.terrain.australia.pmtiles \
  "$R2_REMOTE:$R2_BUCKET_PRODUCTION/squiggly.v1.terrain.australia.pmtiles" \
  --progress --s3-no-check-bucket --s3-upload-cutoff 0 --s3-chunk-size 64M
```

Keep the 64 MB part size. A multipart ETag depends on it, and the tile version
code is taken from the ETag.

> [!danger] There is no staging for production archives
> Dev holds test data, not a copy of production, so nothing previews a new
> production archive: the moment an upload to `squiggly-maps-v1` completes, it is
> live. Tiles at the new version are cached `immutable` for a year, so a bad
> archive pins itself until the next upload
> ([[CACHING#Hazard: a bad deploy pins itself for a year]]). Steps 1–6 are the
> only gate for an archive. New *worker code* is different: run it against
> production's real archives first with
> `./scripts/deploy-worker.sh --local-remote production` ([[#4 · Worker]]).

A new region is different: deploy the worker, so its allowlist names the
region's archives, then publish the style, which gains the region's sources and
a hole in the mask. Its allowlist comes from `regions.yaml` on every deploy.

Re-uploading an existing archive needs nothing else: no worker redeploy, no style
upload, no purge. The new ETag moves every tile to a new URL. The worker notices
within 60 s, and TileJSON's 5-minute cache does the rest
([[CACHING#Versioning and redeploys]]).

**Rollback** means re-uploading the previous archive from
`datasets/tmp/previous/` the same way. It gets a new ETag, so it's a forward move
to new URLs, not a cache restore.

---

## Committing

- Docs change in the same commit as the code they describe. [[CLAUDE]] has the
  checklist of which doc covers what.
- Worker changes: `npm run typecheck && npm test` pass before committing, not
  just before deploying.
- Generated output never goes in git: `tiles/`, `datasets/sources/` and
  `datasets/tmp/` are ignored wholesale.

---

## Adding a region

Regions are config, not code: add one to `regions.yaml` and build it with
`--region <id>`. The steps are in [[REGIONS#Adding a region]].

The base map isn't per region. It's built from the Australia extract
(`scripts/download-osm-base-vectors.sh`), so a region outside Australia waits
for the global base map.
