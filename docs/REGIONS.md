---
tags:
  - architecture
  - regions
  - coverage
aliases:
  - Regions
  - Coverage
  - regions.yaml
related:
  - "[[GENERATION]]"
  - "[[SERVING]]"
  - "[[GLOSSARY]]"
  - "[[scripts/SCRIPTS]]"
updated: 2026-11-26
---

# Regions

> [!abstract]
> A [[GLOSSARY#Region|region]] is a named set of whole-degree rectangles where the
> map has detail: terrain, hillshade and contours. `regions.yaml` at the repo root
> lists them, and every output that depends on coverage comes from it. Outside
> every region, the base map still shows, under a "no map here" mask. Adding a
> region is an edit to that file plus a build, not a script change.

> [!info] Live on `maps.tweed.nz` since 2026-11-25
> - **Regions:** `australia` since 2026-11-25; `new-zealand` and
>   `himalaya-karakoram` since 2026-11-26 (OpenSpec change `add-nz-himalaya-regions`),
>   the first built at full scale by the per-region pipeline. See [[#The regions]].
> - **Archives:** `squiggly.v1.terrain.<region>` and `squiggly.v1.contours.<region>`.
>   Australia's are the pre-regions archives copied and renamed, with
>   byte-identical tiles, rather than a rebuild.
> - **Style:** the published `styles/squiggly-outdoor.json` is the generated one,
>   with the mask, coverage file and sprite.
> - **Old names:** `squiggly.v1.terrain` and `squiggly.v1.contours` are still
>   served (`still_served`) for clients with their own styles.
> - **dev.tweed.nz** is unchanged until the dev switch.
>
> Each release keeps the style it replaced, with the command to restore it, in its
> change's `rollback/`: most recently
> `openspec/changes/archive/2026-11-27-extend-himalaya-to-punjab/rollback/`.

---

## Why regions

The map is for pilots anywhere: a global view at low zoom, detailed terrain wherever
the app supports flying, and a clear "no map here yet" everywhere else. Supported
areas are added one at a time as users arrive, starting after Australia with New
Zealand and the Himalaya–Karakoram.

Only terrain and contours are built per region. The base map is one archive of our
own, `squiggly.v1.base-global`, covering the whole world; production has served it
since 2026-11-26 (OpenSpec change `global-basemap`). It's
commodity data in a published schema, and building it per region would mean
merging overlapping OSM extracts and clipping them to region edges. Terrain and
contours are where our quality and our build cost sit. There's deliberately no
third-party base map to fall back on: where our base map has no tiles, nothing is
drawn.

The full reasoning, including the options rejected, is in
[[openspec/changes/archive/2026-11-25-regional-terrain/design|regional-terrain's design]].

## What a region is

- **Whole-degree rectangles,** `[west, south, east, north]`. The DEM comes in
  1°×1° tiles, so terrain edges have 1° resolution whatever shape is chosen.
  Rectangles are easy to write and review, and trivial to test points against.
- **Several rectangles, not one box.** Around the Himalaya–Karakoram arc a single
  bounding box would be 253 DEM tiles and take in the Gangetic plain, against 93
  for the six rectangles it was first drawn with. A polygon would add nothing at
  1° resolution.
- **Rectangles may overlap,** within a region and between regions. The mask
  merges them before cutting holes; overlapping holes would break it.
- **Its own archives:** `squiggly.v1.terrain.<id>` and `squiggly.v1.contours.<id>`,
  each one source in the generated styles. Regions may sit next to each other:
  each source is only requested where the view overlaps its bounds.
- **Built as its outer box.** The terrain build encodes the smallest box holding
  all the region's rectangles. Cells outside the rectangles, like open ocean, are
  0 m, which draws no hillshade. They cost about 0.68 of a data cell to encode;
  see [[GENERATION#What the 0 m fill looks like, and what it costs]].

## The regions

| Region | Rectangles | DEM tiles | Status |
|---|---|---|---|
| `australia` | one box, 112–154°E, 44–10°S | 1,428 cells | live since 2026-11-25 |
| `new-zealand` | one box, 166–179°E, 48–34°S | 182 cells, 65 with data | live since 2026-11-26 |
| `himalaya-karakoram` | seven, 69–96°E, 26–37°N | 126 | live since 2026-11-26; the Punjab rectangle since 2026-11-27 |

**`new-zealand`** is one box holding both main islands and Stewart Island. Most of
it is sea, which encodes as 0 m like any ocean. The Chathams, at 176°W, are left
out: they'd need a second rectangle across the antimeridian, which is untested.

**`himalaya-karakoram`** follows the main range and the paragliding areas around
Bir rather than the ranges' full extent. Missing some terrain at the edges is
acceptable; showing terrain where there's no base map isn't, and one box around
the arc would be 253 tiles taking in the Gangetic plain. The Punjab rectangle
was added at the user's request, following a square they drew on a map
(OpenSpec change `extend-himalaya-to-punjab`).

| Rectangle | Covers |
|---|---|
| 73–78°E, 34–37°N | Karakoram: K2, Nanga Parbat, Hunza, Gilgit, Skardu, Leh |
| 74–79°E, 31–34°N | western Himalaya: **Bir**, Dharamshala, Manali, Kashmir, Spiti |
| 78–81°E, 29–32°N | Garhwal and Kumaon: Nanda Devi |
| 80–89°E, 27–30°N | Nepal and Sikkim: Pokhara, Kathmandu, Everest |
| 89–96°E, 26–30°N | Bhutan and Arunachal: Namcha Barwa |
| 88–89°E, 26–27°N | Darjeeling (27.04°N), just below the Nepal rectangle's edge |
| 69–75°E, 28–34°N | Pakistan's Punjab and the Sulaiman range: Islamabad, Faisalabad, Multan, Bahawalpur |

The western Himalaya and Garhwal rectangles share a cell, as do Garhwal and
Nepal, and the Punjab rectangle overlaps the western Himalaya's west column by
three cells, so there are 126 tiles. The mask merges the seven into one hole.
The terrain build's box is 69–96°E, 26–37°N: 297 cells.

> [!note] Two Himalayan summits always read low
> Copernicus is a surface model filled from other sources where radar couldn't
> see, and the highest peaks are where that happens. Everest decodes to 8736 m
> (8849) and Namcha Barwa to 7352 m (7782), and Copernicus's own highest cells
> there are 8738 m and 7355 m, so the build is faithful to its source. The terrain
> check flags both on every build; they're expected, not failures. See
> [[GENERATION#Building New Zealand and the Himalaya–Karakoram]].

## The config

`regions.yaml` has two keys: `regions` and `still_served`.

| Region field | Meaning |
|---|---|
| `id` | Kebab-case. Names the region's archives and its `--region` flag |
| `name` | For people |
| `rectangles` | One or more `[west, south, east, north]` in whole degrees |
| `spot_heights` | Known summits (`name`, `lat`, `lon`, `height` in m) that the terrain check decodes and compares |
| `sea_points` | Points (`name`, `lat`, `lon`) that must decode to 0 m |
| `test` | `true` for a [[GLOSSARY#Test region|test region]]. Optional |

Every script that reads the config validates all of it first, and stops before
building anything if any of these fails, naming the region and the problem:
- ids are unique and kebab-case;
- every region has at least one rectangle;
- each rectangle has whole-degree corners, west < east and south < north, inside
  -180..180 and -85..85;
- each spot height and sea point lies inside its region;
- there are no unknown keys, so a misspelt field can't be silently ignored.

Check it by hand with `node scripts/regions.ts check`.

### Selecting regions

Every per-region script takes the same selection:

| Flag | Selects |
|---|---|
| `--region <id>` | that one region |
| `--test` | every test region |
| neither | every region not flagged `test` |

An unknown id is an error listing the defined ones.

`node scripts/regions.ts` prints what the shell scripts need from a selection, one
value per line: `ids`, `tiles` (Copernicus tile names), `box`, `archives
<dev|production>` and `allowlist`. See [[scripts/SCRIPTS|Scripts]].

## The test regions

Two small regions replace the single Bright tile the sandbox used to build. Three
DEM tiles in all, built in a few minutes, placed so the sandbox shows what one
tile can't:

| Region | Rectangles | DEM tiles | Checks |
|---|---|---|---|
| `test-bright` | `[146, -38, 147, -36]` plus `[146, -37, 147, -36]` again | S37/E146, S38/E146 | A seam between two DEM tiles along 37°S. Written as overlapping rectangles, so the mask's merge step is exercised: if it fails, that cell renders masked |
| `test-kosciuszko` | `[148, -37, 149, -36]` | S37/E148 | A second, separate hole in the mask, one tile column east, with mask between |

Test regions are built like any other, and published only to dev, never to
production. The test base map is the Australia extract clipped to their combined
box, 146–149°E, 38–36°S, so test terrain always has a base map beneath it.

## Old archive names: `still_served`

Before regions, terrain and contours were single archives, `squiggly.v1.terrain`
and `squiggly.v1.contours`, and the base map was the Australia-only
`squiggly.v1.base`; the published style now reads `squiggly.v1.base-global`.
Users' maps request the old names today. `still_served` lists archives the worker
keeps allowing while clients move to the new names, so a deploy with a generated
allowlist can't take users' tiles away.

Retiring them is the user's call, once the clients that read them have moved:
then remove them from `still_served`, redeploy and delete the objects.

## The coverage file and the mask

`coverage.geojson` says where the map has detail, for the style and for the app:

| Feature | Properties | Geometry |
|---|---|---|
| The mask, first | `kind: "mask"` | The world, -180..180 and ±85.0511 (the Web Mercator limit), with a hole for each covered area |
| One per region | `kind: "region"`, `id`, `name` | The area the region covers |

Each set of styles has its own file: the production regions' for production, the
test regions' for dev and the sandbox. A test region never appears in production
coverage.

How it's built (`scripts/lib/coverage.ts`):
- **Rectangles become 1° cells,** and the boundary of their union is traced
  cell edge by cell edge. Overlapping rectangles, within a region or between
  regions, merge exactly. That's required, not tidiness: in the spike, two
  overlapping holes broke the fill's triangulation, clearing areas far from any
  region and masking parts of the regions (inspection view 3.9).
- **Areas touching only at a corner stay separate holes,** rather than one ring
  pinched at a point.
- **A gap enclosed by regions is masked too,** as a polygon of its own.
- **Rings follow RFC 7946:** outer rings counter-clockwise, holes clockwise.
  MapLibre renders a wrongly wound hole exactly like a correct one, so only the
  tests would catch a winding bug.

The app can test whether a point (a flight, a launch) is covered against the
region features; they're polygons.

> [!note] A region reaching ±180° is untested
> Its hole would touch the world ring's edge. None is planned: mainland New
> Zealand is 166–179°E. A region crossing the antimeridian has to be written as
> two rectangles, since each needs west < east.

### How the style draws it

Both layers sit directly below the first label layer, so place names stay sharp
above the mask while everything else (roads, rivers, land cover, hillshade) is
under it:
- **The fill** uses the sprite's `no-coverage` pattern at opacity 0.7, at every
  zoom. Zoomed out, the world view shows where the map has detail. Zoomed in,
  someone who wanders out of a region can still find their way.
- **The edge line** is drawn from the region features, never the mask, whose
  world ring would put a line down the antimeridian. Dashed, 2 px, `#5c4a2a`,
  at every zoom.

Until 2026-11-26 both faded in between z4 and z5, to keep the global view
clean. With three regions on three continents, a world view with no mask looked
as if the map had detail everywhere, so the fade was dropped (OpenSpec change
`mask-at-all-zooms`). The spike had already checked the mask at every zoom: it's
continuous across the antimeridian and between world copies.

The pattern is a placeholder: pale diagonal hatching. Final artwork is still
open. Whatever replaces it must tile seamlessly at its pixel size; the spike's
first placeholder didn't, and showed as a faint square grid. The zooms, opacity
and colours are style values, tunable without a rebuild.

`spike-region-assumptions` verified this rendering: holes, labels, edge line,
fade and the antimeridian. See its inspection report (link below).

## Generated styles

The files in `styles/` are templates. Each names one base, terrain and contour
source, as the styles did before regions. `scripts/generate-styles.ts` turns
them into a set, the styles plus the coverage file and sprite they use, for one
place they're served from:

| Set | Regions | Base map | Host | Used by |
|---|---|---|---|---|
| `production` | every non-test region | `squiggly.v1.base-global` | `--host`, `PRODUCTION_URL` | `upload-style.sh production` |
| `dev` | the test regions | `squiggly.v1.base-test` | `--host`, `DEV_URL` | `upload-style.sh dev` |
| `test` | the test regions | `squiggly.v1.base-test` | `http://localhost:8787` | the sandbox |

A set is written to `build/<set>/` (gitignored, replaced on each run) at the
paths the worker serves it from: `styles/<name>.json`, `coverage.geojson` and
`sprites/squiggly{,@2x}.{json,png}`.

For each template the generator:
- points the base source at the set's base archive;
- replaces the terrain and contour sources with one pair per region, named
  `<source>-<region>`, and repeats every layer reading them once per region, in
  place, as `<layer>-<region>`;
- drops the 3D `terrain` block and its source. 3D needs one terrain source
  covering every region, so it waits until coverage is global;
- adds the coverage source and the two mask layers;
- sets the sprite to `{host}/sprites/squiggly`, and records the set and regions
  in the style's `metadata`.

```bash
node scripts/generate-styles.ts test                                     # build/test/
node scripts/generate-styles.ts production --host https://maps.tweed.nz  # build/production/
```

Edit the template, never a generated file. Every generated style is checked by
`npm --prefix scripts test`, including that it reaches no host but its own
(apart from the glyphs).

## Adding a region

1. Add it to `regions.yaml` and run `node scripts/regions.ts check`.
2. Download its DEM tiles, then build its terrain and contours, each with
   `--region <id>`.
3. Check the terrain build against the region's spot heights.
4. Upload the archives, deploy the worker (its allowlist comes from the config),
   and publish the style, which gains the region's sources and a hole in the mask.

> [!important] Terrain needs a base map underneath
> There's no fallback base map. Since 2026-11-26 ours is global
> (`squiggly.v1.base-global`), so a region can go anywhere; before then, only
> Australia had one.

## What's been verified

`spike-region-assumptions` checked the MapLibre behaviour this design relies on,
on 2026-11-25: flat terrain draws no hillshade, sources aren't requested outside
their bounds, the mask renders as designed, and neighbouring regions show no seam.
Its [[openspec/changes/archive/2026-11-25-spike-region-assumptions/inspection/index|inspection report]]
holds a screenshot of each view, with what a correct render looks like. Later
changes are checked against it.
