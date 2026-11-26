# Tasks

Groups 1–3 are local. Group 4 touches production, and each of its steps waits for the user's go-ahead. dev.tweed.nz is not touched.

## 1. Config

- [x] 1.1 Add `[69, 28, 75, 34]` to `himalaya-karakoram` in `regions.yaml`, with a comment saying what it covers. Verify `node scripts/regions.ts check` passes, `tiles --region himalaya-karakoram` gives 126, and `box` gives 69 26 96 37.
- [x] 1.2 Update the script tests that count the region's tiles or check its box and its hole's corners. Verify `npm --prefix scripts test` passes.

  Done 2026-11-26: the CLI test expects 126 tiles and box 69 26 96 37. The coverage test checks the hole's 20 corners, with the western Himalaya's 74°E edge now inside it. 103 tests pass.
- [x] 1.3 Update `docs/REGIONS.md`: the region's rectangle table, tile counts and box. Verify every wikilink resolves.

  Done: REGIONS lists the seventh rectangle and why it was added, along with the overlaps, 126 tiles and the 297-cell box. Every wikilink resolves.

## 2. Build

- [x] 2.1 Download the new DEM tiles with `./scripts/download-copernicus-dem.sh --region himalaya-karakoram`. Rebuild terrain with `generate-terrain-tiles.sh --region himalaya-karakoram`, and check it with `check-terrain.ts --sample 40`. Verify:
  - the bounds are 69–96°E, 26–37°N;
  - the existing summits read as before.

  Record the time and size.

  Done 2026-11-27. All 33 new tiles were downloaded, in 1.5 min. Terrain took 1 h 52 min and is 12.0 GB, bounds 68.999861,26.000139 to 95.999861,37.000139, z0–12. The check found every summit as before (Everest and Namcha Barwa low, as always) and no spikes. Tiles outside the new rectangle match the live ones to within 1/256 m.
- [x] 2.2 Rebuild contours with `generate-contours.sh --region himalaya-karakoram`. Verify the archive's name and attribution, and record the time and size.

  Done: 39 min, 3.57 GB, 365,138 tiles, with name `squiggly.v1.contours.himalaya-karakoram` and `© Copernicus DEM`. Tiles at Bir, Everest and the 74–75°E strip are byte-identical to the live archive's.

## 3. Inspect

- [x] 3.1 Render the generated production style locally, with the rebuilt archives from Martin and the live base map. Views:
  - the whole hole at z5, one shape with no seam;
  - Islamabad and the Margalla hills at z11;
  - the Sulaiman range at z10;
  - the new rectangle's west edge at z9;
  - Bir at z12, unchanged.

  Verify each, and add the measurements to `docs/GENERATION.md`.

  Done, with no console errors. The renders show:
  - one hole, with no seam at 74°E;
  - hillshade and contours over the Margalla Hills above Islamabad, and over Takht-e-Sulaiman;
  - hillshade stopping on the dashed edge at 69°E by Zhob;
  - Bir unchanged.

  GENERATION records the rebuild.

## 4. Release (each step needs the user's go-ahead)

- [x] 4.1 Upload with `./scripts/upload-tiles.sh production`. Verify:
  - only the two himalaya-karakoram archives change;
  - their new version codes serve the rebuilt tiles;
  - every other archive's version code is unchanged.

  Done 2026-11-27, with the user's go-ahead. Only the two himalaya-karakoram objects changed, each now the same size as its local file.
  - **New version codes:** terrain `2728c9bb2a` (was `f6e34fe15e`), contours `62c0d53233` (was `3932099844`). Both TileJSONs now give bounds from 69°E.
  - **Rebuilt tiles served:** at Islamabad, Takht-e-Sulaiman and Bir, production's tiles match the local build byte for byte.
  - **Everything else:** every other archive's version code is unchanged.
- [x] 4.2 Save the published style and coverage file to this change's `rollback/`, then publish with `./scripts/upload-style.sh production`. Verify:
  - only the coverage file differs;
  - a headless render of the live style shows terrain and contours in the new rectangle, inside the enlarged hole.

  Done: the previous coverage file and style are in `rollback/`.
  - **Only the coverage file changed:** the published style is byte-identical to the previous one. The live coverage file's Himalaya hole has 20 corners and reaches 69°E.
  - **Live renders:** one hole from Khost and Peshawar to Bahawalpur, merged with the rest of the region, and hillshade and contours over the Margalla Hills above Islamabad. No console errors.

## Workflow follow-up

- Archive the change after the release.
