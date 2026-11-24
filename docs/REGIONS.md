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
updated: 2026-11-25
---

# Regions

> [!abstract]
> A [[GLOSSARY#Region|region]] is a named set of whole-degree rectangles where the
> map has detail: terrain, hillshade and contours. `regions.yaml` at the repo root
> lists them, and every output that depends on coverage comes from it. Outside
> every region, the base map still shows, under a "no map here" mask. Adding a
> region is an edit to that file plus a build, not a script change.

> [!warning] In progress: the pipelines don't read `regions.yaml` yet
> The config, its validation and `scripts/regions.ts` exist. The DEM download,
> terrain and contour builds, styles, uploads and sandbox still use the fixed
> Australia box and the single Bright test tile, until `regional-terrain`'s
> remaining task groups land. This note describes where that change is going.

---

## Why regions

The map is for pilots anywhere: a global view at low zoom, detailed terrain wherever
the app supports flying, and a clear "no map here yet" everywhere else. Supported
areas are added one at a time as users arrive, starting after Australia with New
Zealand and the Himalaya–Karakoram.

Only terrain and contours are built per region. The base map is one archive of our
own, global once `global-basemap` lands, and Australia-only until then. It's
commodity data in a published schema, and building it per region would mean
merging overlapping OSM extracts and clipping them to region edges. Terrain and
contours are where our quality and our build cost sit. There's deliberately no
third-party base map to fall back on: where our base map has no tiles, nothing is
drawn.

The full reasoning, including the options rejected, is in
[[openspec/changes/regional-terrain/design|regional-terrain's design]].

## What a region is

- **Whole-degree rectangles,** `[west, south, east, north]`. The DEM comes in
  1°×1° tiles, so terrain edges have 1° resolution whatever shape is chosen.
  Rectangles are easy to write and review, and trivial to test points against.
- **Several rectangles, not one box.** Around the Himalaya–Karakoram arc a single
  bounding box is 253 DEM tiles and takes in the Gangetic plain, against 92 for
  five rectangles. A polygon would add nothing at 1° resolution.
- **Rectangles may overlap,** within a region and between regions. The mask
  merges them before cutting holes; overlapping holes would break it.
- **Its own archives:** `squiggly.v1.terrain.<id>` and `squiggly.v1.contours.<id>`,
  each one source in the generated styles. Regions may sit next to each other:
  each source is only requested where the view overlaps its bounds.
- **Built as its outer box.** The terrain build encodes the smallest box holding
  all the region's rectangles. Cells outside the rectangles, like open ocean, are
  0 m, which draws no hillshade. They cost about 0.68 of a data cell to encode;
  see [[GENERATION#What the 0 m fill looks like, and what it costs]].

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
and `squiggly.v1.contours`. Users' maps request those names today. `still_served`
lists archives the worker keeps allowing while clients move to the per-region
names, so the first deploy with a generated allowlist can't take users' tiles away.

Once nothing requests them, remove them from `still_served`, redeploy both workers
and delete the objects.

## Adding a region

1. Add it to `regions.yaml` and run `node scripts/regions.ts check`.
2. Download its DEM tiles, then build its terrain and contours, each with
   `--region <id>`.
3. Check the terrain build against the region's spot heights.
4. Upload the archives, deploy the worker (its allowlist comes from the config),
   and publish the style, which gains the region's sources and a hole in the mask.

> [!important] A region outside Australia waits for `global-basemap`
> Terrain must never show without a base map underneath, and there's no
> fallback. Until the base map is global, it covers Australia only.

## What's been verified

`spike-region-assumptions` checked the MapLibre behaviour this design relies on,
on 2026-11-25: flat terrain draws no hillshade, sources aren't requested outside
their bounds, the mask renders as designed, and neighbouring regions show no seam.
Its [[openspec/changes/archive/2026-11-25-spike-region-assumptions/inspection/index|inspection report]]
holds a screenshot of each view, with what a correct render looks like. Later
changes are checked against it.
