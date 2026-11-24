## Context

See `proposal.md` for the six questions and what each decides. The spike needs three things the repo doesn't have yet: terrain archives for areas other than the single Bright tile, a coverage file with holes, and a style using both. Building them properly is `regional-terrain`'s job, so here they're made by hand and thrown away.

Constraints that shape the method:
- **The sandbox's local worker can't serve arbitrary archives.** The dev allowlist names six archives, and the sandbox fails if the worker serves anything it didn't load.
- **`upload-tiles.sh` uploads every `squiggly.v1.*.pmtiles` that isn't `-test`,** so a scratch archive with that prefix could reach R2 by accident.
- **The terrain pipeline only knows one test area.** `generate-terrain-tiles.sh --test` reads `australia-terrain-test.vrt`, whose area is fixed in `test-config.sh`.
- **The questions are about MapLibre and the encoder, not about the worker.** Any server that hands out TileJSON with correct bounds answers them.

## Goals / Non-Goals

**Goals:**
- Answer each question with an observation: a screenshot, a network log, a timing, a byte count. Opinions don't count.
- Leave the repo exactly as it was, apart from the recorded results.

**Non-Goals:**
- Building any of `regional-terrain`'s machinery: the regions config, generators, the published style.
- Measuring the planet-scale base-map build.

## Decisions

### 1. Scratch archives are named `spike.*` and served by Martin

The spike's archives go in `tiles/` as `spike.terrain-a.pmtiles` and similar:
- the upload only matches `squiggly.v1.*`, so they can never reach R2;
- the sandbox only loads `squiggly.v1.*-test`, so they never trip its check;
- Martin auto-serves anything in `tiles/`, with TileJSON bounds taken from the archive header, which is exactly what MapLibre needs for question 2.

They're deleted at the end.

### 2. Terrain builds come from a throwaway copy of the pipeline

`datasets/tmp/spike/build-terrain.sh` is a copy of `generate-terrain-tiles.sh` that takes a VRT and an output name as arguments instead of `--test`. VRTs are built with `gdalbuildvrt` over an explicit list of DEM tiles, so an L-shape is just three files in a 2×2 box. `datasets/tmp/` is gitignored, so nothing tracked changes.

| Archive | DEM tiles | Box | For |
|---|---|---|---|
| `spike.terrain-a` | S37/S38 × E145/E146 (all 4) | 145–147°E, 38–36°S | questions 4 and 5 (baseline) |
| `spike.terrain-l` | the same minus S37/E145 (3 of 4) | the same box | questions 1 and 5 (one zero cell) |
| `spike.terrain-k` | S37/E148 | 148–149°E, 37–36°S | question 4 (a neighbour one column away) |

`spike.terrain-k` is exactly the planned `test-kosciuszko` region. `spike.terrain-a` is larger than the planned 2×1 `test-bright`, because the zero-cell measurement needs a box with one cell left empty.

### 3. A scratch page, checked in headless Chrome

`datasets/tmp/spike/index.html` loads `styles/squiggly-outdoor.json` with its base source pointed at our own `squiggly.v1.base` on Martin and its terrain and contour sources removed, then adds the spike's sources, the hand-written `coverage.geojson` and the mask layers. Using our own style means the mask is checked against the label layers we actually ship, and the base map is ours, as it will be in production. It's served from `datasets/tmp/spike/` on a spare port.

The headless-Chrome helper from the sandbox work (`datasets/tmp/sandbox-verify/check-preview.mjs`) is extended to:
- record tile requests, for question 2;
- take screenshots clipped to a region, for questions 1, 3 and 4;
- run with a calibrated view list.

Pixel comparisons compare screenshot bytes of the same clip with a layer on and off.

### 4. Where answers go

Each answer is recorded in `regional-terrain/design.md`: the "assumed, not verified" line in its Context, and decisions 3, 4 and 6. Where an answer changes the design, the decision changes in the same edit. Anything a future reader needs to understand the system goes into `docs/` as well: the encoding cost in `docs/GENERATION.md`, the bounds behaviour in `docs/SERVING.md`.

The screenshots are kept as a visual inspection report in `inspection/`, inside this change, so they're archived with it. Each view records its centre, its zoom, and what a correct render looks like, so `regional-terrain`'s real output can be compared against it view by view. The images are saved as JPEG to keep the repo light. The byte-for-byte comparisons in questions 1 and 4 use separate PNG captures, which are thrown away with the rest of the scratch files.

## Risks / Trade-offs

- [Headless Chrome renders WebGL with SwiftShader, not a GPU] → Fine for "is anything drawn here" and for request logs. Subtle colour differences may differ from a real GPU, so question 4's darkening check also gets a look in a normal browser.
- [Encoding times on this Mac aren't the build machine's] → Question 5 needs a ratio (box with a zero cell vs all cells), not absolute times. The ratio is what scales to the Himalaya.
- [Scratch files left behind] → The last task deletes `tiles/spike.*` and `datasets/tmp/spike/`, and checks `git status` is clean apart from the recorded results.
