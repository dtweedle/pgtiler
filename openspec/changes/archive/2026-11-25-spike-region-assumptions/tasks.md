# Tasks

## 1. Scratch archives

- [x] 1.1 Create `datasets/tmp/spike/build-terrain.sh`, a copy of `scripts/generate-terrain-tiles.sh` that takes a VRT path and an output name instead of `--test`, writes to `tiles/spike.<name>.pmtiles`, and prints the wall-clock time of each step. Verify: it rebuilds the existing Bright test VRT into `tiles/spike.terrain-bright.pmtiles`, byte-identical to `tiles/squiggly.v1.terrain-test.pmtiles` apart from the metadata name.
- [x] 1.2 Build the three archives from design decision 2:
  - `spike.terrain-a`: the four tiles S37/S38 × E145/E146;
  - `spike.terrain-l`: the same box without S37/E145;
  - `spike.terrain-k`: S37/E148.

  Each VRT is made with `gdalbuildvrt` over an explicit tile list. Record each build's encoding time and archive size. Verify: `pmtiles show` reports the expected bounds for each, and `spike.terrain-l` still spans 145–147°E, 38–36°S.
- [x] 1.3 Start Martin (`docker compose up -d martin`) and confirm `http://localhost:3000/catalog` lists the three spike archives, each TileJSON carrying its own bounds.

## 2. Scratch page and checker

- [x] 2.1 Write `datasets/tmp/spike/index.html`: `styles/squiggly-outdoor.json` with its base source pointed at `squiggly.v1.base` on Martin and its own terrain and contour sources removed, plus hillshade layers for each spike archive, toggled by URL parameters, with `renderWorldCopies` on. Serve it from `datasets/tmp/spike/` on port 8090. Verify it renders `spike.terrain-a` hillshade over our base map.
- [x] 2.2 Extend `datasets/tmp/sandbox-verify/check-preview.mjs`, or a copy in `datasets/tmp/spike/`, to:
  - record every tile request with its z/x/y;
  - take screenshots clipped to a given screen rectangle;
  - run a list of views (centre, zoom) in one browser session.

  Verify against the scratch page that one view yields a screenshot and a request log.

## 3. Answer the questions

- [x] 3.1 **Question 1, flat tiles.** At z8–12 over the missing S37/E145 cell of `spike.terrain-l`, screenshot the same clip with its hillshade layer on and off. Verify by comparing: identical images mean flat tiles shade nothing. Also note what the edge between data and 0 looks like.
- [x] 3.2 **Question 2, requests outside bounds.** With only `spike.terrain-k` shown, view areas outside its bounds at z2, z5, z8 and z12, including a world copy panned 360° east. Verify from the request log that no `spike.terrain-k` tile outside its bounds was requested, or list the ones that were.
- [x] 3.3 **Question 3, the mask.** Hand-write `datasets/tmp/spike/coverage.geojson`: a world ring (-180..180, ±85.0511) with holes for the two test regions, plus region-outline features. Then add the mask to the scratch page: a translucent `fill-pattern` (placeholder image via `map.addImage`, `fill-opacity` around 0.7) inserted below the first symbol layer, an edge line drawn from the outlines, and a fade from z4 to z5. Verify with screenshots:
  - two separate holes;
  - place names sharp above the mask;
  - the edge line on the hole boundaries only;
  - nothing at z3, full strength by z5;
  - no seam at ±180 at z1–2 with world copies.

  Repeat once with test-bright's two overlapping rectangles left unmerged, and once with a hole wound the wrong way, to record what each mistake looks like.
- [x] 3.4 **Question 4, neighbouring regions.** Show `spike.terrain-a` and `spike.terrain-k` hillshades together. At z4–8, where their tiles overlap, screenshot the overlap with both on and with each alone. Verify no seam or darkening in the overlap, comparing against each alone. Check the same view once in a normal browser too, since headless Chrome renders without a GPU.
- [x] 3.5 **Question 5, encoding cost.** From 1.2, compare `spike.terrain-a` (4 data cells) with `spike.terrain-l` (3 data cells and 1 zero cell, same box): encoding time and archive size. Derive the cost of a zero cell relative to a data cell, and scale it to the Himalaya draft (253 cells in its box, 92 with data). Verify the numbers come from the logged timings, and state whether the build needs limiting to the rectangles.

## 4. Record and clean up

- [x] 4.1 Record each answer in `openspec/changes/regional-terrain/design.md`: replace the "assumed, not yet verified" line with verified or wrong plus the evidence, and change decisions 3, 4 or 6 wherever an answer requires it. Verify with `openspec validate regional-terrain`, apart from its still-missing specs.
- [x] 4.2 Add the findings a future reader needs to `docs/`:
  - the zero-cell encoding cost and the flat-tile behaviour in `docs/GENERATION.md`;
  - the bounds behaviour in `docs/SERVING.md`.

  Bump each note's `updated` date. Verify the wikilinks resolve to existing headings.
- [x] 4.3 Write the visual inspection report, which is requested as a reference for later work to be checked against: `openspec/changes/spike-region-assumptions/inspection/index.md`, with one compressed screenshot per view.
  - Each view gets its centre and zoom, what it shows, and what a correct render looks like.
  - It covers flat tiles, the data-to-zero edge, the mask (holes, labels, edge line, fade, antimeridian), the two mistake variants, and neighbouring regions.

  It's archived with the change, so `regional-terrain` can compare its real output against it. Verify the report opens in Obsidian with every image showing, and that the images total under 5 MB.
- [x] 4.4 Delete `tiles/spike.*` and `datasets/tmp/spike/`, then restart Martin (it was running before the spike). Verify `git status` shows only the recorded results from 4.1–4.3.

## Workflow follow-up

- Commit the recorded results together.
- Archive the change. It has no spec deltas, so archiving only moves it to the archive.
- Then write `regional-terrain`'s specs and tasks with the answers in hand.
