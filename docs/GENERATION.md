---
tags:
  - architecture
  - generation
  - pipeline
  - dem
  - terrain
  - contours
aliases:
  - Pipelines
  - Tile generation
  - How the pipelines work
related:
  - "[[DEVELOPING]]"
  - "[[SERVING]]"
  - "[[CACHING]]"
  - "[[GLOSSARY]]"
  - "[[scripts/SCRIPTS]]"
  - "[[TODO]]"
updated: 2026-11-26
---

# Generation

How source data becomes the three PMTiles archives, step by step, and why each
pipeline is shaped the way it is. It starts with the handful of ideas everything
else depends on, then walks each pipeline from download to finished archive.

What to run and how to check the output is [[DEVELOPING]]. Serving the result is
[[SERVING]], and terms are defined in [[GLOSSARY]].

> [!abstract] The short version
> Two downloads go in: an OpenStreetMap extract, and 868 squares of elevation data.
> Three archives come out: the base map, contour lines and terrain. Each is cut into
> map tiles at every zoom level, then packed into one PMTiles file that the worker
> serves. Every tool runs in Docker. Nothing is incremental: a change rebuilds the
> whole layer, and the terrain build takes most of a day.

---

## Shape of the thing

Three independent pipelines producing three archives. Two of them share a source.

```mermaid
flowchart TD
    G["OSM planet<br/>planet.osm.pbf"] --> P["Planetiler"] --> B[("squiggly.v1.base-global")]
    C["Copernicus GLO-30<br/>868 GeoTIFFs"] --> W1["gdalwarp smooth<br/>one tile at a time"] --> GC["gdal_contour"] --> T["tippecanoe"] --> CO[("squiggly.v1.contours")]
    C --> V["a VRT per region"] --> W2["gdalwarp merge over the region's box"] --> RG["rio-rgbify"] --> TE[("squiggly.v1.terrain.REGION")]
```

The OSM pipeline is one tool and one step. Both DEM pipelines read the same
1° tiles and differ only in what they pull out: separate labelled lines for
contours, a continuous height surface for terrain. Terrain is built once per
[[REGIONS|region]], from the tiles inside its rectangles: 868 for `australia`.

Nothing is incremental. Each pipeline rebuilds its archive from scratch, so the
practical unit of work is "regenerate a whole layer".

---

## The ideas you need first

### Elevation data is a grid of numbers

A [[GLOSSARY#DEM|DEM]] (digital elevation model) is a picture where each pixel is
a height in metres instead of a colour. Copernicus publishes the planet as 1°×1°
squares. Each one is a GeoTIFF of 3600 × 3600 pixels, and each pixel covers about
30 m × 30 m of ground.

Neither pipeline adds information. Contours draw lines through these heights, and
terrain re-encodes them so a browser can read them. Both can only be as good as
this grid.

### Maps are served as tiles, in a pyramid

A web map is never one image. It's a grid of small square **tiles**, and the
viewer downloads only the ones on screen. Each zoom level splits every tile into
four, so detail grows by 4× per level. That stack of levels is the
[[GLOSSARY#Tile pyramid|tile pyramid]].

```mermaid
flowchart TD
    Z0["z0 · 1 tile<br/>the whole world"] --> Z1["z1 · 4 tiles"] --> Z2["z2 · 16 tiles"] --> ZD["… each level has 4× the tiles …"] --> Z12["z12 · 16.7 million tiles worldwide<br/>about 19 m per pixel"]
```

Covering only Australia keeps this manageable. The terrain archive's counts per
zoom, from the October 2026 build. Its tiles are 512 × 512 pixels, and pixel
sizes are at the equator; across Australia they're 10–25% smaller.

| Zoom | Tiles | Roughly one pixel is |
|---|---:|---|
| 8 | 868 | 300 m |
| 9 | 3,416 | 150 m |
| 10 | 13,552 | 75 m |
| 11 | 53,520 | 38 m, about the source's 30 m |
| 12 | 213,155 | 19 m, finer than the source |
| **0–12** | **284,864** | |

Three-quarters of all tiles are in the deepest level. That's why the last zoom
level dominates the time and space of every pipeline.

### The file formats along the way

Each pipeline hands its data through several formats. Every one has a single job.

| Format | What it is | Where it lives |
|---|---|---|
| **GeoTIFF** (`.tif`) | An image of heights, with its position on Earth attached | `datasets/sources/copernicus-dem/`, and merged or smoothed copies in `datasets/tmp/` |
| **[[GLOSSARY#VRT\|VRT]]** (`.vrt`) | A small XML list that makes many GeoTIFFs look like one. It copies no pixels | `datasets/sources/` |
| **GeoJSON** (`.geojson`) | Lines and shapes as text. Used for contour lines between tracing and tiling | `datasets/tmp/contours/` |
| **[[GLOSSARY#MBTiles\|MBTiles]]** (`.mbtiles`) | A SQLite database with one row per tile. Easy for tools to write | `datasets/tmp/`, intermediate only |
| **[[GLOSSARY#PMTiles\|PMTiles]]** (`.pmtiles`) | One file holding every tile, in an order that lets any tile be fetched with a single byte-range read. Fast to serve | `tiles/`, then R2 |

MBTiles is what the tile-making tools know how to write. PMTiles is what the
[[SERVING|worker]] knows how to serve. So the last step of every pipeline except
OSM is the same: `pmtiles convert` repackages one as the other.

### Everything runs in Docker

No geospatial tools are installed on the Mac. Each step runs in a throwaway
container (`docker compose run --rm <service>`), which sees the project through
two shared folders.

```mermaid
flowchart LR
    subgraph MAC["Your Mac's disk · hundreds of GB free"]
        DS["datasets/"]
        TL["tiles/"]
    end
    subgraph VM["Docker Desktop's VM disk · 58 GB, shared with every image and volume"]
        TMP["the container's own /tmp"]
    end
    CT["A tool container<br/>gdal · rgbify · tippecanoe · pmtiles"]
    CT -- "/data/datasets" --> DS
    CT -- "/data/tiles" --> TL
    CT -- "/tmp" --> TMP
```

> [!important] Big temporary files must go to `/data/datasets`, never `/tmp`
> Anything a container writes outside the two shared folders lands on Docker's
> VM disk. That disk is small and already holds the images. The first full terrain
> build (October 2026) died at 81% of its final step because `pmtiles convert`
> staged a ~40 GB temp file in `/tmp`. The script now passes
> `--tmpdir=/data/datasets/tmp`. See [[#Step 4 — Convert to PMTiles]].

| Service      | Tool                                                          | Runs natively on Apple Silicon? |
| ------------ | ------------------------------------------------------------- | ------------------------------- |
| `gdal`       | GDAL: `gdalbuildvrt`, `gdalwarp`, `gdal_contour`              | Yes (arm64)                     |
| `rgbify`     | rio-rgbify, a 2018 image                                      | **No: amd64, emulated**         |
| `tippecanoe` | tippecanoe, built locally from `docker/tippecanoe.Dockerfile` | Yes (arm64)                     |
| `pmtiles`    | go-pmtiles                                                    | Yes (arm64)                     |
| `planetiler` | Planetiler (Java)                                             | Yes (arm64)                     |

Emulation makes rio-rgbify slower than it needs to be. It's the 5-hour step of
the terrain build, so a native build of it is the most promising speed-up. That's
unmeasured.

---

## Source data

| Dataset | Extent | On disk | Licence |
|---|---|---|---|
| OSM planet (AWS open-data copy) | the world, for the global base map | ~96 GB | ODbL — attribution required |
| OSM Australia (Geofabrik) | national extract, for the test base map | ~0.9 GB, plus ~1.4 GB of Planetiler's auxiliary downloads | ODbL — attribution required |
| Copernicus GLO-30 DEM | the regions' rectangles; `australia` is 112°–154°E, 44°–10°S | **27 GB, 868 tiles** for `australia` | Copernicus — attribution required |
| Natural Earth | global | fetched by Planetiler `--download` | public domain |

`download-copernicus-dem.sh` fetches every 1°×1° tile inside the selected
regions' rectangles (see [[REGIONS]]): `--region <id>`, `--test`, or every
production region. `australia`'s one rectangle is a 34 × 42 grid, so 1,428 tiles
are possible; 868 exist because the rest are open ocean and Copernicus doesn't
publish empty tiles. Each is a 1°×1° GeoTIFF of elevation in metres at 30 m
resolution. Tiles are stored once, under their Copernicus names, whichever
regions share them. `--dry-run` lists the selection and stops.

No AWS account is needed — `s3://copernicus-dem-30m` is public and the script
uses `--no-sign-request`, downloading 10 tiles in parallel via `xargs -P`. A
tile that doesn't exist fails quietly, since that's open ocean. The test regions
are all land, so there a missing tile is an error.

---

## The VRT layer

`gdalbuildvrt` produces an XML index that makes N GeoTIFFs look like one seamless
raster to every downstream GDAL tool. No pixel data is copied, so building it is
seconds and costs kilobytes.

The paths inside the VRT are **container paths** (`/data/datasets/...`), not host
paths. The VRT is only ever read from inside the `gdal` container, and this is
the reason it can't be used from the host without rewriting.

### One VRT per region

`build-vrts.sh` builds `datasets/sources/<region>-terrain.vrt` for each selected
region, over exactly the DEM tiles on disk inside its rectangles: 868 for
`australia`, two for `test-bright`, one for `test-kosciuszko`. Only the terrain
pipeline reads them. Contours read the GeoTIFFs directly.

Until 2026-11-25 it also built `australia-dem.vrt`, documented as the contour
pipeline's input but read by nothing, with the same 868 tiles as
`australia-terrain.vrt`. The two had differed when terrain covered only the
Snowy Mountains and a radius around Manilla, NSW. It's no longer built.

> [!info] The terrain archive now covers all of Australia
> Until October 2026 the terrain archive covered only the Eastern Seaboard
> (146–154°E, 27–37°S, 16,805 tiles from the March benchmark), although the
> config had been widened. The first full build ran on 2026-10-22–23. It spans
> 112–154°E, 10–44°S, passes `check-terrain.py`, and was uploaded to R2 on
> 2026-10-23 as version `dfc3ab18e2`. See [[#The first full-Australia build]].

---

## Pipeline 1 — OSM base map

```mermaid
flowchart LR
    A["planet.osm.pbf<br/>~96 GB · every road, river, building on Earth"] -->|"Planetiler, natively<br/>about 4 h"| B["squiggly.v1.base-global.pmtiles<br/>z0–14 · 16 layers · 85 GB"]
    ND["Natural Earth, water polygons,<br/>lake centrelines"] --> B
    T["australia.osm.pbf<br/>~900 MB"] -->|"Planetiler in Docker, --test<br/>about 2 min"| BT["squiggly.v1.base-test.pmtiles<br/>clipped to the test regions"]
```

The base map is one archive for the whole world, `squiggly.v1.base-global`,
built from the OpenStreetMap planet. The Australia extract is now only the test
build's input. `squiggly.v1.base`, the older Australia-only archive, is no
longer built; it stays in the bucket for clients that still read it.

**What happens, step by step:**

1. **Read the input.** Planetiler reads every OSM feature: roads, rivers,
   coastlines, place names, buildings.
2. **Sort features into layers.** Each feature goes into one of 16 layers of the
   [OpenMapTiles](https://openmaptiles.org/schema/) schema, such as
   `transportation`, `water` or `place`.
3. **Decide what each zoom shows.** At low zoom it drops small features and
   simplifies shapes: no footpaths at country scale, smooth coastlines. At z14
   nearly everything is kept.
4. **Write PMTiles directly.** Unlike the other two pipelines there's no MBTiles
   intermediate, so no conversion step.

Choosing a published schema rather than a bespoke one is what lets off-the-shelf
styles work against these tiles, and why `styles/` can be edited in Maputnik.

`--download` fetches the auxiliary datasets Planetiler needs (Natural Earth for
low-zoom land polygons, lake centrelines) on first run.

Test mode passes `--bounds` to clip to the [[REGIONS#The test regions|test regions']]
combined box, 146–149°E, 38–36°S, rather than using a separate input file. It
builds in about 2 minutes, most of it reading the whole extract.

> [!danger] Planetiler empties its temp directory
> Its temp directory is `datasets/tmp/planetiler/`, mounted at `/data/tmp`. Until
> 2026-11-25 the compose file mounted all of `datasets/tmp/` there, so every OSM
> build deleted every other intermediate: the terrain build's merged GeoTIFF and
> MBTiles, the contour cache, the rollback copy in `datasets/tmp/previous/`, logs.
> A `--test` build on 2026-11-25 did exactly that. Keep Planetiler's mount to a
> directory of its own.

Output: z0–14, 16 layers, attribution baked into the archive metadata.

### The planet build

`./scripts/generate-osm-tiles.sh` without `--test` builds the world. Measured on
2026-11-25, on the development Mac (M1 Max, 10 cores, 64 GB):

| Step | Time | Notes |
|---|---|---|
| Download | 1 h 13 min | 95.9 GB from the AWS open-data copy, 10 parallel 1 GB chunks |
| Read: node pass | 8 min | |
| Read: ways and relations | 1 h 33 min | |
| Sort | 7 min | |
| Write tiles | 2 h 16 min | |
| **Build total** | **4 h 07 min** | 85.1 GB out: 276 million tiles, 45.8 million unique |

Free disk fell from 395 GB to 171 GB during the build, a peak of about 224 GB.
Planetiler's own estimate was 431–479 GB, about twice that, so its warnings
aren't a useful gate.

How it runs, and why:
- **Natively, not in Docker.** The read phase needs a 28 GB heap, and Docker
  Desktop's VM has 8 GB. The script runs a pinned Planetiler release (0.10.2) on
  the host's Java 25 with `-Xmx32g`, leaving the rest of the RAM for the
  memory-mapped node cache. The jar is fetched to `datasets/sources/planetiler/`
  on first use and checked against the release's SHA-256; a mismatch stops the
  script. The test build stays in Docker.
- **Compressed temp files** (`--compress_temp`), to save disk.
- **A resource check first:** Java 25 or later, and 250 GB free, plus 100 GB if
  the planet still has to be downloaded.
- **A watchdog** stops the build if free disk drops under 20 GB.
- **Staged, named, then installed.** Planetiler writes to
  `datasets/tmp/base-global/`. `pmtiles edit` then sets the metadata name to
  `squiggly.v1.base-global`, since Planetiler always writes "OpenMapTiles"; that
  rewrite needs the archive's size again in free disk, briefly. Only then does
  the archive move into `tiles/`, so a failed build never replaces a working one.
- **The planet is reused** if `datasets/sources/planet.osm.pbf` exists. Delete it
  for fresh data.

A rented machine (16–64 vCPUs, 128 GB, 1 TB NVMe) would build it in 1–2 hours.
It stays the fallback if the planet, which grows about 10% a year, outgrows this
Mac. The resource check is what will say so.

---

## Pipeline 2 — Contours

```mermaid
flowchart TD
    A["the region's DEM tiles<br/>datasets/sources/copernicus-dem/"] -->|"Step 1 · gdalwarp cubicspline<br/>one tile per container, 8 at once"| B["smoothed GeoTIFFs<br/>datasets/tmp/smoothed-dem/"]
    B -->|"Step 2 · gdal_contour<br/>a line every 20 m"| C["one GeoJSON per DEM tile<br/>datasets/tmp/contours/, shared by every region"]
    C -->|"Step 3 · tippecanoe<br/>the region's files at once"| D["REGION-contours.mbtiles<br/>vector tiles, z8–14"]
    D -->|"Step 4 · pmtiles convert"| E["squiggly.v1.contours.REGION.pmtiles<br/>tiles/ · ~4.8 GB for Australia"]
```

**What happens, step by step:**

Contours are built once per [[REGIONS|region]] (`--region <id>`, `--test`, or every
production region), from the DEM tiles inside its rectangles only, whatever
else is on disk. The archive is `tiles/squiggly.v1.contours.<region>.pmtiles`,
named the same inside its metadata.

1. **Smooth each DEM tile.** `gdalwarp -r cubicspline` resamples each of the
   region's GeoTIFFs into `datasets/tmp/smoothed-dem/`. This softens the pixel grid so the traced
   lines don't come out stair-stepped. Eight tiles run at once, each in its own
   container.
2. **Trace the lines.** `gdal_contour -i 20` walks each smoothed tile and draws a
   line wherever the ground crosses a multiple of 20 m. Each line gets an
   `elevation` attribute. Output is one GeoJSON file per DEM tile.
3. **Cut into vector tiles.** Tippecanoe reads the region's GeoJSON files at
   once, simplifies the lines for each zoom, and writes vector tiles for z8–14
   into `datasets/tmp/<region>-contours.mbtiles`. Lines aren't joined across DEM
   tile edges: a contour crossing a 1° boundary stays two features, one per tile,
   drawn by the same layer.
4. **Convert to PMTiles.** `pmtiles convert` repackages the MBTiles. Tippecanoe's
   MBTiles has a proper index (`map_index`), so this step is quick, unlike terrain's
   ([[#Step 4 — Convert to PMTiles|see below]]).

Steps 1 and 2 skip any tile whose output already exists, so an interrupted run
resumes where it stopped. The traced GeoJSON is cached per DEM tile in one
directory for every region: a tile inside two regions is traced once, and the
second region only reruns steps 3 and 4. A trace is written under a `.partial`
name and moved into place when it succeeds, so an interrupted trace isn't taken
for a finished one. The smoothed GeoTIFFs are deleted at the end.

> [!warning] The cache doesn't know what parameters made it
> A cached tile counts as done whatever interval or smoothing traced it. After
> changing either, delete the cached GeoJSON of the tiles to retrace:
> `rm datasets/tmp/contours/<tile>.geojson`, or the whole directory to retrace
> everything. `sandbox.sh --rebuild` does this for the test regions' tiles.

### Why upsample before tracing

`gdal_contour` walks the raster grid, so at native 30 m resolution the traced
lines inherit the grid and come out visibly stepped. Resampling with cubic
spline (`-tr 0.000277778`) before tracing gives the tracer a smoother
surface and the lines follow the terrain rather than the pixels.

This is interpolation, not new information — it buys visual quality, not
accuracy. Resampling elevation is safe here in a way it explicitly is not for
terrain (see [[#Why rio-rgbify, despite being the slowest correct option|Pipeline 3]]).

> [!warning] It isn't actually a 3× upsample
> The source tiles are already 1 arc-second: 3600 × 3600 pixels at
> 0.000277778° (checked 2026-10-22 against the GeoTIFF headers of S37/E146,
> S12/E132 and S43/E146). So `-tr 0.000277778` resamples at the *native*
> resolution, not 3× finer. `SMOOTH_FACTOR=3` in the script is never used.
>
> It isn't a no-op either: GDAL's `cubicspline` is an approximating B-spline, so
> it still smooths the surface. The contours are smoothed, just not upsampled. A
> true 3× would be `-tr 0.0000925926 0.0000925926` — about 9× the pixels per
> tile, with the disk space and gdal_contour time to match. Test it on the
> `--test` tile before trying it at scale.

### Why per-tile, and why 8 at a time

Each of the 868 tiles is smoothed and traced independently, 8 containers at a
time via `xargs -P`. Per-tile work is what makes the parallelism possible at all,
and it makes the step **resumable** — both stages skip tiles whose output already
exists, so an interrupted run picks up where it stopped rather than restarting.

Tippecanoe then cuts the region's GeoJSON into one tile pyramid. Simplifying
each zoom over the whole region is what keeps neighbouring tiles' lines
consistent.

### Parameters

| Setting | Value | Why |
|---|---|---|
| Contour interval | 20 m | Fine enough for terrain reading, coarse enough to stay legible |
| Zoom range | 8–14 | Below z8 contours are unreadable; z14 matches the base map |
| `--simplification` | 4 | Douglas-Peucker tolerance; higher loses switchbacks |
| `--detect-shared-borders` | on | Keeps adjacent lines from separating under simplification |
| `--no-feature-limit`, `--no-tile-size-limit` | on | Dense alpine tiles legitimately exceed tippecanoe's defaults; dropping features would leave holes |

Output attributes are `elevation` (metres) and `ID` (a gdal_contour serial).

> [!note] There is no `is_major` attribute.
> `MAJOR_INTERVAL=100` exists in the script, but `gdal_contour` is only ever passed `-a elevation`, so nothing
> generates a major/minor flag. Confirmed against the published TileJSON — the
> layer's fields are `ID` and `elevation`. The script used to advertise
> `is_major` in its output; that message has been corrected. Style index
> contours with a modulo expression instead:
> `["==", ["%", ["get", "elevation"], 100], 0]`.

The archives carry every 20 m line from z8, and the style decides what's drawn.
Since `add-nz-himalaya-regions`, `contours-line` starts at z9 and fades the
100 m index lines in from z9 to z10 and the minor lines from z11 to z12, so 5,000 m of Himalayan
relief stays legible at low zoom without a coarser interval. If the low-zoom
tiles prove too heavy to serve, minimum zooms per line at build time are the
follow-up.

---

## Pipeline 3 — Terrain

```mermaid
flowchart TD
    A["868 GeoTIFFs<br/>27 GB"] --> V["australia-terrain.vrt<br/>an index, no pixels"]
    V -->|"Step 1 · gdalwarp merge<br/>17 min"| B["australia-dem-clean.tif<br/>one 151,200 × 122,400 grid · 24 GB"]
    B -->|"Step 2 · rio-rgbify<br/>5 h 20 min, 8 workers"| C["australia-terrain.mbtiles<br/>284,864 PNG tiles · 49 GB"]
    C -->|"Step 3 · metadata<br/>seconds"| C2["same file, plus name,<br/>attribution and bounds"]
    C2 -->|"Step 4 · pmtiles convert<br/>hours: see below"| D["squiggly.v1.terrain.pmtiles<br/>tiles/ · 52 GB"]
    C2 -.->|"check-terrain.ts"| K{"heights, coverage<br/>and spikes OK?"}
```

Times and sizes are from the first full-Australia build, 2026-10-22–23, with
Docker given 8 CPUs and 8 GB of memory, when the archive was a single
`squiggly.v1.terrain`.

The script builds each selected region in turn (`--region <id>`, `--test`, or
every production region), with everything named after the region:

| | `australia` | a test region |
|---|---|---|
| VRT | `datasets/sources/australia-terrain.vrt` | `test-bright-terrain.vrt` |
| Merged GeoTIFF | `datasets/tmp/australia-dem-clean.tif` | `test-bright-dem-clean.tif` |
| MBTiles | `datasets/tmp/australia-terrain.mbtiles` | `test-bright-terrain.mbtiles` |
| Archive | `tiles/squiggly.v1.terrain.australia.pmtiles` | `squiggly.v1.terrain.test-bright.pmtiles` |

Both test regions build in about 70 s together.

### Step 1 — Merge into one height map

`gdalwarp` reads the region's tiles through its VRT and writes a single GeoTIFF
covering the region's outer box: for all of Australia, 151,200 × 122,400 pixels,
DEFLATE-compressed, 24 GB. Wherever no DEM tile exists (open ocean, or a cell in
the box outside the region's rectangles), it writes 0, meaning sea level.

#### The extent is the region's box, on the DEM's pixel grid

The merge is given the region's outer box as its extent (`-te`), not left to the
VRT, whose extent is only the tiles present. So a region's archive always covers
its whole box, whatever's ocean, and its bounds are the box.

The box is snapped onto the DEM's pixel grid first. Copernicus tiles are offset
half a pixel: the tile for 146–147°E, 37–36°S spans 145.999861–146.999861°E and
36.999861–35.999861°S. An extent on whole degrees would shift every pixel by half
and resample the lot. `scripts/terrain-extent.ts` reads the VRT's geotransform
(`gdalinfo -json`) and moves each edge to the grid line a tile's own edge sits
on, and `-tr` keeps the DEM's pixel size. So the merge copies pixels: tiles
inside S37/E146 came out byte-identical to the earlier single-tile test build,
which had no `-te`. Archive bounds therefore read like 145.999861, not 146.

#### Why a merged GeoTIFF first

`rio-rgbify` does not respect GDAL nodata masks. Fed the VRT directly, the gaps
between tiles read as garbage floats and crash the encoder. `gdalwarp` merges
everything into one DEFLATE-compressed, tiled, BIGTIFF GeoTIFF with
`-dstnodata 0`, which flattens gaps to sea level. It took 73 s on the benchmark
subset and 17 minutes for all of Australia.

The log fills with `Value 0 in the source dataset has been changed to
1.4013e-45` warnings. Those are harmless: GDAL nudges real 0 m pixels by a
negligible amount so they aren't mistaken for gaps, and they still decode to
0 m.

#### What the 0 m fill looks like, and what it costs

Every 1° cell in the bounding box without a DEM tile becomes 0 m: open ocean
today, and with regions also any cell in a region's box that lies outside its
rectangles. `spike-region-assumptions` measured both sides of that on
2026-11-25.

- **It draws nothing.** A flat area has no slope, so MapLibre's hillshade is
  fully transparent there. Screenshots of an empty cell with the hillshade layer
  on and off were pixel-identical at z8, z10 and z12.
- **Where land meets the fill, there's a line.** The drop from real height to
  0 m shades like a cliff: a straight line 1–2 px wide at every zoom, darker on
  east- and south-facing edges, which face away from the light. At a coast it's
  invisible, since the land there is near 0 m anyway. Inland, it marks exactly
  where the data stops.
- **It isn't free to encode.** rio-rgbify encodes every tile in the box whatever
  it holds. A 0 m cell cost about **0.68** of a data cell's encoding time, and a
  data cell took about 19 s at z0–12. That's from a 2×2-cell box built twice,
  once with all four cells and once with one left at 0, each timed once.
- **It's nearly free to store,** at about 15% of a data cell. PMTiles stores the
  identical all-zero tiles once. What remains is mostly the tiles that mix data
  and 0 along the cell's edges.

The [[openspec/changes/archive/2026-11-25-spike-region-assumptions/inspection/index|spike's inspection report]]
has screenshots of the empty cell and the edge, at z7 to z12.

### Step 2 — Encode heights as colours (rio-rgbify)

This is the slow step. For every tile in the pyramid, z0 to z12, rio-rgbify:

1. **Works out which patch of Australia the tile covers.**
2. **Reads that patch from the merged GeoTIFF and resamples it** to 512 × 512
   pixels. At z11 that's close to the 30 m source. At z12 it's finer than the
   source, so pixels are interpolated between real readings. At z0 the whole
   continent is squeezed into a few pixels.
3. **Encodes each pixel's height as a colour** using
   [[GLOSSARY#Terrarium encoding|terrarium encoding]] (below), and saves the result
   as a PNG.
4. **Stores the PNG as one row in the MBTiles database.**

Eight worker processes share the tiles, one per CPU Docker has. Zoom levels are
written in order, z0 first, but within a zoom the rows land in whatever order the
workers finish. That matters in step 4.

#### Terrarium encoding

Elevation is packed into the RGB channels of an ordinary PNG:

```
elevation = (R × 256 + G + B ÷ 256) − 32768
```

Read it as a three-digit number in base 256. Add 32,768 so negative heights
(below sea level) still fit. Then R is the "256s" digit, G the units, and B the
fraction. A worked example for The Horn, at 1,703 m:

| | Value |
|---|---|
| 1,703 + 32,768 | 34,471 |
| R = 34,471 ÷ 256, rounded down | **134** |
| G = what's left over | **167** |
| B = fraction | **0** |
| Check: 134 × 256 + 167 − 32,768 | 1,703 m ✓ |

rio-rgbify parameterises this as `base_val + (R×65536 + G×256 + B) × interval`,
hence the `--base-val -32768 --interval 0.00390625` (1/256) in the script.

Nobody views the image. MapLibre's [[GLOSSARY#raster-dem|raster-dem]] source
decodes it back to heights for hillshade and 3D terrain.

#### Why rio-rgbify, despite being the slowest correct option

This was benchmarked properly (March 2026, Eastern Seaboard subset, 69 DEM tiles,
z0–12, 16,805 tiles). The constraint that decides it:

> [!important] Terrarium is a base-256 number, so resampling the encoded RGB breaks it.
> Averaging R, G and B independently is meaningless at every 256 m boundary where
> G wraps 255→0 and R increments. The carry relationship is destroyed and the
> error reaches 128 m — visible as spikes along contour lines. The only correct
> order is resample the raw elevation, *then* encode per pixel.

What that looks like across one boundary, averaging two neighbouring pixels to
make a lower zoom:

| | Height | R | G |
|---|---:|---:|---:|
| Pixel A | 255 m | 128 | 255 |
| Pixel B | 256 m | 129 | 0 |
| Average the *heights*, then encode | 255.5 m | 128 | 255 (+ B = 128) |
| Average the *colours* | **127 m** | 128 | 127 |

The right answer is 255.5 m. Averaging the colours gives 127 m. One step to the
side, the same mistake gives 384 m. Repeat that along every 256, 512 and 768 m
contour and you get the spiky terrain the March GDAL experiments produced. Those
experiment files were deleted on 2026-10-22, after one was found still in `tiles/`
as the `-test` archive ([[DEVELOPING#2 · Check the output]]).

| Approach | Time | Output | Verdict |
|---|---:|---:|---|
| **rio-rgbify (single, 10 workers)** | **1320 s** | 4.9 G | **Correct** — resamples then encodes |
| GDAL from terrarium VRT (bilinear) | 1027 s | 4.5 G | Broken — artifacts at 256 m boundaries |
| GDAL from terrarium VRT (nearest) | 151 s | 2.9 G | No artifacts, unacceptable aliasing |
| Custom Python tiler | 397 s | 4.8 G | Tile-boundary seams; 4 iterations, abandoned |
| rio-rgbify, zoom split 3 ways | 2244 s | 4.9 G | Correct but 1.7× slower |
| rio-rgbify, zoom split 6 ways | 21953 s | 4.9 G | 16.6× slower |

Two conclusions worth keeping:

- **gdal2tiles cannot do this at all** — it has no plugin point between resample
  and write, so it can only resample already-encoded values.
- **Splitting rio-rgbify across zoom levels makes it dramatically worse.** Each
  process re-reads the entire GeoTIFF, thrashing I/O and memory. Its internal
  `-j` workers are far more efficient than external parallelism. This is the
  opposite of the contour pipeline, where per-tile parallelism is the whole
  trick — the difference is that contour work partitions cleanly and terrain
  encoding does not.

The bottleneck within this step is tile encoding and PNG writing, not the warp.

> [!note] Worker count
> The benchmark ran 10 workers, but until October 2026 the script never passed
> `-j`, so real builds ran at rio-rgbify's default of 4. It now passes one worker
> per CPU Docker has (`RGBIFY_WORKERS=N` overrides).

Output: z0–12, 512 × 512 pixel tiles. z12 is about 19 m/pixel at the equator,
finer than the 30 m source; z11, at about 38 m, is the level that roughly
matches it. Checked 2026-10-23 against a tile's PNG header. Earlier notes said
~38 m at z12, which assumed 256-pixel tiles. Whether z12 is worth its 213,155
tiles is an open question in [[TODO]].

### Step 3 — Label the archive

rio-rgbify records nothing about what it made. A short Python script, run in the
`rgbify` container, writes the archive's name, description, attribution
(`© Copernicus DEM`), zoom range and bounds into the MBTiles `metadata` table.
The bounds come from the merged GeoTIFF's extent. `pmtiles convert` carries these
into the PMTiles header, and the worker builds TileJSON from them.

> [!warning] Terrain metadata was wrong, and it isn't cosmetic
> Archives built before October 2026 declare global bounds (`-180,-85 → 180,85`),
> carry an empty `name`, and have **no `attribution`**, although Copernicus
> requires it. Contours get theirs from tippecanoe's `--attribution` flag;
> rio-rgbify has no equivalent, so nothing set it. Clients that render attribution
> automatically from TileJSON show nothing for terrain.
>
> **Fixed in the script, October 2026,** by this step. Verified on the 2026-10-23
> full-build MBTiles: name, attribution and bounds 112–154°E, 10–44°S are all
> present. On R2 since 2026-10-23, so dev's TileJSON now carries them.

### Step 4 — Convert to PMTiles

`pmtiles convert` reads every tile back out of the MBTiles and writes it into
PMTiles order: a Hilbert curve, so tiles that are neighbours on the map are
neighbours in the file. It does this in two passes:

1. **List every tile** (z, x, y) in the database, which is quick, and sort them into
   PMTiles order.
2. **Fetch each tile's image, one at a time, in that order,** and append it to a
   temp file. Identical tiles, such as all-sea tiles, are stored once. Finally,
   write the header and directory and copy the tile data in behind them.

For contours this takes minutes. For terrain it currently takes hours, for two
separate reasons.

#### Problem 1 — no index on the tiles table

rio-rgbify creates its `tiles` table with no index on `(zoom_level, tile_column,
tile_row)`. The MBTiles spec recommends one, and tippecanoe creates one. Without
it, SQLite can find a tile only by reading through the table from the start until
it reaches the matching row:

```mermaid
sequenceDiagram
    participant C as pmtiles convert
    participant DB as australia-terrain.mbtiles
    Note over C,DB: Without an index (now)
    C->>DB: tile 12/3717/1597, please
    DB->>DB: read row 1, row 2, row 3 … until it matches
    DB-->>C: tile data, about 0.15 s later
    Note over C,DB: …repeated 284,864 times
    Note over C,DB: With an index
    C->>DB: tile 12/3717/1597, please
    DB->>DB: look it up in the index, jump to the row
    DB-->>C: tile data, a few disk reads later
```

rio-rgbify writes the zoom levels in order. In the 2026-10-23 MBTiles, z0–z11
fill the first 71,709 rows and z12 fills the remaining 213,155. Within a zoom,
rows are in whatever order the workers finished. The converter also works zoom
by zoom, so:

- **z0–z11 are quick.** Their rows are near the front, and the run started at
  about 115 tiles a second.
- **Every z12 lookup is slow.** It has to read past all 71,709 lower-zoom rows,
  then on average half of the z12 rows. The run slowed to about 7 tiles a second.

The total time grows roughly with the *square* of the tile count. The 16,805-tile
Eastern Seaboard archive converted without anyone noticing. At 284,864 tiles,
about 17 times as many, the same step takes hours.

**Verified (2026-10-23):**
- `EXPLAIN QUERY PLAN` on the converter's lookup reports `SCAN tiles`.
- One lookup run directly on the Mac, outside Docker, with the file cached, took
  about 0.2 s, which is slower than the converter manages inside Docker. **Docker
  is not the bottleneck here.**

**Proposed fix (not yet applied or measured):** create the index in step 3, before
converting:

```sql
CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row);
```

Building it means reading the table once. Expected: about a minute to build, and
the conversion limited by disk speed, minutes rather than hours. Both figures are
unmeasured.

#### Problem 2 — the temp file landed on Docker's small disk

Pass 2's temp file grows to about the size of the MBTiles. By default it goes in
the container's `/tmp`, which is Docker's 58 GB VM disk, not the Mac's disk (see
[[#Everything runs in Docker]]). With images and volumes already using 23 GB of
it, the first full conversion failed at 81% with
`write /tmp/pmtiles…: no space left on device`, after 4 hours.

**Fixed (2026-10-23):** the script passes `--tmpdir=/data/datasets/tmp`, so the
temp file goes on the Mac's disk. Checked on the test archive: the output is
byte-identical and the temp file is removed afterwards.

### Checking the result

`scripts/check-terrain.ts` reads a region's MBTiles after step 3, read-only, and
decodes real heights from it: metadata present, coverage per zoom, the summits
the region lists in `regions.yaml` within 100 m, its sea points at 0 m, and no
150 m+ jumps between neighbouring pixels. It needs only node: `node:sqlite` and
`node:zlib`, no GDAL or Docker. It replaced `check-terrain.py` on 2026-11-25,
reporting the same heights on the same points. How to run it is in
[[DEVELOPING#2 · Check the output]].

### The first full-Australia build

2026-10-22 to 2026-10-23, Docker with 8 CPUs and 8 GB of memory:

| Step | Time | Output |
|---|---|---|
| 1 · Merge | 17 min | `australia-dem-clean.tif`, 24 GB |
| 2 · Encode | 5 h 20 min | `australia-terrain.mbtiles`, 49 GB, 284,864 tiles |
| 3 · Metadata | seconds | name, attribution, bounds |
| 4 · Convert, attempt 1 | failed after 4 h 5 min at 81% | Docker VM disk full ([[#Problem 2 — the temp file landed on Docker's small disk\|problem 2]]) |
| 4 · Convert, attempt 2 | 6 h 8 min, slowing to ~7 tiles/s on z12 ([[#Problem 1 — no index on the tiles table\|problem 1]]) | `squiggly.v1.terrain.pmtiles`, 52.1 GB; 140,466 unique tiles after deduplication |
| Upload to R2 | 25 min at ~30–40 MiB/s, 776 parts of 64 MB | version `dfc3ab18e2`, live on dev 12 s after the upload completed |

`check-terrain.py --sample 40` on the MBTiles found no problems:
- Kosciuszko 2226 m, Hotham 1860 m, Ossa 1609 m, Zeil 1518 m and Uluru 856 m.
- Bluff Knoll 39 m and Bartle Frere 73 m below their true heights. Both are
  inside the tolerance, since Copernicus is a surface model.
- The Tasman Sea point at 0 m.
- The largest jump between neighbouring pixels was 25 m.

### Building New Zealand and the Himalaya–Karakoram

The first regions added through `regions.yaml`, and the first outside Australia
(OpenSpec change `add-nz-himalaya-regions`), built on 2026-11-26 on the
development Mac with Docker's defaults. Times come from the log and the
intermediates' timestamps.

| | `new-zealand` | `himalaya-karakoram` |
|---|---|---|
| DEM download | 2 min; 65 of the box's 182 cells have a tile | 5 min; all 93 |
| 1 · Merge | 1.5 min, `dem-clean.tif` 1.1 GB | 2.5 min, 3.2 GB |
| 2–3 · Encode and label | 43 min, MBTiles 3.1 GB | 55 min, 8.8 GB |
| 4 · Convert | 8 min | 14 min |
| Terrain archive | 3.0 GB, 31,886 z12 tiles | 8.7 GB, 38,924 z12 tiles |

Converting took minutes rather than the 6 hours of
[[#The first full-Australia build|Australia's first build]].

`check-terrain.ts --sample 40` found no spikes over 150 m in either region, and
these heights at z12, expected in brackets:
- **New Zealand:** Aoraki 3657 m (3724), Ruapehu 2771 m (2797), Taranaki
  2489 m (2518); the Tasman Sea point at 0 m.
- **Himalaya–Karakoram:** K2 8570 m (8611), Nanga Parbat 8101 m (8126), Nanda
  Devi 7803 m (7816), Kangchenjunga 8563 m (8586).
- **Out of tolerance, because of the source:**
  - Everest 8736 m (8849). Copernicus's highest cell within 0.01° of the summit is 8738 m.
  - Namcha Barwa 7352 m (7782). Its whole Copernicus tile, N29 E095, peaks at 7355 m.

  Copernicus is filled from other sources where radar couldn't see, and the
  highest peaks are where that happens. The check flags both on every build.

Contours, the same evening, 8 tracing containers at a time:

| | `new-zealand` | `himalaya-karakoram` |
|---|---|---|
| 1 · Smooth and trace | 1.5 min, GeoJSON 8.2 GB | 6 min, 36 GB (up to 630 MB a tile) |
| 2 · tippecanoe | 12 min, MBTiles 0.88 GB | 33 min, 3.5 GB |
| 3 · Convert | 1 min | 2 min |
| Contour archive | 0.79 GB, 111,929 tiles | 3.24 GB, 288,917 tiles |

The contours in steep terrain, as stored (gzip), with Mount Buffalo's from
Australia's live archive for comparison:

| Tile at | z8 | z10 | z12 | z14 |
|---|---|---|---|---|
| Bir | 1.63 MB | 292 KB | 30 KB | 6 KB |
| Everest | 1.63 MB | 322 KB | 60 KB | 11 KB |
| Aoraki | 537 KB | 237 KB | 49 KB | 9 KB |
| Mount Buffalo | 1.10 MB | 198 KB | 35 KB | 4 KB |

The Himalaya's heaviest tiles are about 1.5 times Australia's, at z8, where
the style draws no contours at all (the fade starts at z9). Until 2026-11-26
MapLibre fetched them anyway, because the contour layers had no minimum zoom.
They now have `minzoom: 9`, so below z9 the contour sources load nothing:
checked over Bir, no contour tiles at z8.5 and four at z9.5. The archives still
hold z8, unused by the published style.

**Extended to Pakistan's Punjab, 2026-11-27** (OpenSpec change
`extend-himalaya-to-punjab`). A seventh rectangle took the region from 93 DEM
tiles to 126, and its box from 253 cells to 297. Rebuilt from scratch except for
the 93 tiles' cached contour traces:

| | Before | After |
|---|---|---|
| Terrain | 71 min, 8.7 GB, 38,924 z12 tiles | 1 h 52 min, 12.0 GB, 45,584 z12 tiles |
| Contours | 41 min, 3.24 GB | 39 min, 3.57 GB, 365,138 tiles |

Tiles outside the new rectangle came out the same. Contour tiles at Bir,
Everest and the 74–75°E strip are byte-identical to the previous build. Terrain
tiles differ in at most two pixels per tile, by less than 1/256 m, the
encoding's step. Every summit decodes as before.

---

## Test mode

Every generation script takes `--test`, which builds the two
[[REGIONS#The test regions|test regions]] instead of the production ones:
`test-bright`, 2×1 DEM tiles around Bright, Mt Buffalo and Mt Buller, and
`test-kosciuszko`, one tile at Kosciuszko. That's alpine terrain, good
paragliding and plenty of relief to check contours against, plus a seam between
two DEM tiles and two separate holes in the mask. Their archives are named after
the regions (`squiggly.v1.terrain.test-bright`, …), and the base map is clipped
to their combined box as `squiggly.v1.base-test`.

This turns hours into minutes: from scratch, all five test archives build in
about 5 minutes. It's the only sane way to iterate on pipeline parameters. It is
also what the worker's test suite runs against: `squiggly.v1.base-test` and
`squiggly.v1.terrain.test-bright` are real PMTiles files, so parsing, directory
traversal and the `EtagMismatch` retry are genuinely exercised (see
[[worker/README|worker/README.md]]).

What test mode can't show is anything that only appears at scale. The terrain
conversion problems above are an example: on 284 tiles, a full table scan per
lookup costs nothing.

Uploads are always multipart, even for a small test archive, so test archives
on dev get the same `<hash>-<parts>` ETags as production's, which is what
version codes are derived from. Only the sandbox's local worker gives them plain
MD5 ETags.

---

## Regeneration cost

| Pipeline | Rough cost | Trigger |
|---|---|---|
| OSM base | about 5.5 h on the development Mac: 1 h 13 min to download the planet, 4 h 07 min to build | Every few months for fresher data, or a schema change |
| Contours | hours (868 tiles × 2 GDAL passes) | New DEM, interval or zoom change |
| Terrain | about 6 h to the MBTiles, plus hours to convert until the index fix lands | New DEM, zoom change |

All three are resumable only to the extent noted above — contours skip completed
tiles, the other two restart. Re-running any pipeline changes the archive bytes,
hence its R2 ETag, hence every tile URL it serves; see [[CACHING#Versioning and redeploys]].

---

## Known gaps

Collected from the walkthrough above, in rough order of how much they matter:

1. **The terrain MBTiles has no index, so conversion takes hours** — see
   [[#Problem 1 — no index on the tiles table]]. The one-line fix is proposed, not
   yet applied.
2. **rio-rgbify runs under x86 emulation** — the 5-hour step. A native arm64
   image is the most promising speed-up, unmeasured.
3. **No incremental regeneration** — a one-tile DEM update rebuilds everything.
4. **The contour "3× upsample" is really a same-resolution smoothing pass** — see
   [[#Why upsample before tracing]]. Fine as a smoother; the docs and the unused
   `SMOOTH_FACTOR` overstate it.
5. **The terrain encoder spends time on 0 m cells.** Each costs about 0.68 of a
   data cell, as described in [[#What the 0 m fill looks like, and what it costs]].
   - Australia's box has 1,428 cells, of which 868 have data. By that ratio,
     about 30% of the 5-hour encode goes on ocean. That's an estimate, not a
     measurement.
   - The Himalaya draft's box would cost 2.2× its rectangles.

   The fix is to encode only tiles that touch a DEM cell. Each such tile must
   still be read from the whole merged raster, or tiles on a cell's edge come
   out half empty.
6. **Contour lines break at every whole-degree line.**
   - Each DEM tile is traced on its own, and Copernicus tiles share no edge
     pixels: N27's top row of cells is centred on 28.0000°N, N28's bottom row on
     28.000278°N.
   - So every line stops about one cell, 30 m, short of the edge on each side.
   - It shows from about z13 where lines are dense: obvious on Everest's north
     face, faint at Mount Hotham. The [[openspec/changes/archive/2026-11-27-add-nz-himalaya-regions/inspection/index#A DEM tile edge, z14|inspection report]] has a close-up.
   - The fix is to trace each tile from the region's VRT, with its grid extended
     by one cell east and south so neighbours share an edge column.

Fixed along the way:
- Planetiler's temp mount was the whole of `datasets/tmp/`, which it empties, so
  every OSM build deleted the other pipelines' intermediates. It has its own
  directory since 2026-11-25; see [[#Pipeline 1 — OSM base map]].
- `australia-dem.vrt` was built but read by nothing. No longer built
  (2026-11-25), now that there's one VRT per region.
- The contour script advertised an `is_major` attribute it never generated.
- `init.sh` pointed at a `generate.sh` that does not exist.
- Terrain metadata (name, attribution, bounds), fixed in October 2026.
- The terrain conversion's temp file now goes on the Mac's disk, not Docker's VM
  disk (October 2026).
- Terrain covered only the Eastern Seaboard, with no attribution. The
  full-Australia archive replaced it on R2 on 2026-10-23.
