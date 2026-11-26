# Tasks

Starts once `global-basemap` is live. Groups 1–4 are local; group 5 touches production, and its deploy and publish each wait for the user's go-ahead. dev.tweed.nz is never deployed.

## 1. The regions in config

- [x] 1.1 Add `new-zealand` and `himalaya-karakoram` to `regions.yaml`, with the rectangles, spot heights and sea point from design decisions 1 and 2, and a comment on each saying why it's shaped as it is. Verify:
  - `node scripts/regions.ts check` lists both;
  - `tiles --region himalaya-karakoram` gives 93 tiles, and `box` gives 73 26 96 37;
  - `tiles --region new-zealand` gives 182.

  Done 2026-11-26, after `global-basemap`'s release, with all three checks as stated. Everest's and Namcha Barwa's entries carry a comment saying the check always flags them (3.2).
- [x] 1.2 Update the script tests that assert the production region list, the production upload, the allowlist and the production coverage file, and add a case showing the Himalaya's six rectangles merge into one hole. Verify `npm --prefix scripts test` passes.

  Done: the CLI, regions, coverage and styles tests list the new regions and archives, the CLI tests check 93 tiles, 182 cells and the Himalaya box, and a new coverage case checks the six rectangles make one 18-cornered hole. 102 tests pass.
- [x] 1.3 Update `docs/REGIONS.md` with the new regions and why they're shaped as they are, and `CLAUDE.md`. Verify every wikilink resolves.

  Done: REGIONS gains "The regions", with each region's rectangles and why, and a note on the two summits that always read low; its base-map callout no longer says regions wait for a global base map. GENERATION gains the terrain measurements (4.2 adds the contours) and the fade beside the contour parameters. Every wikilink resolves.

## 2. The contour fade in the style

- [x] 2.1 Change `contours-line`'s opacity in `styles/squiggly-outdoor.json` to design decision 3's expression: index lines from z9, minor lines from z11. Verify:
  - the generated production style passes MapLibre's style validator;
  - in the sandbox, at z10 over `test-bright` only index lines show, and at z12 both.

  Done: the template and the generated production and test styles pass `gl-style-validate`. Headless renders of the sandbox at Mount Buffalo show only the 100 m lines at z10, the minor lines fading in at z11.5, and every line, labelled, at z12.

## 3. Build and check

- [x] 3.1 Download the DEM tiles with `./scripts/download-copernicus-dem.sh --region new-zealand` and `--region himalaya-karakoram`, which also builds their VRTs. Verify both VRTs exist and record how many tiles each has on disk.

  Done 2026-11-26, with `REGIONS_FILE` pointing at a copy of `regions.yaml` holding the new regions (`regions.yaml` itself changes in 1.1, after `global-basemap`'s release). New Zealand: 2 min, 65 of its 182 cells have a DEM tile (the rest is sea). Himalaya–Karakoram: 5 min, all 93. Both VRTs list those tiles.
- [x] 3.2 Build terrain with `./scripts/generate-terrain-tiles.sh --region new-zealand` and `--region himalaya-karakoram`, then run `node scripts/check-terrain.ts --region <id> --sample 40` on each. Verify the bounds are each region's box. Record the times, sizes and spot heights; investigate any summit more than 100 m out before going on (design decision 2).

  Done 2026-11-26, the same way. Bounds are each region's box on the DEM's half-pixel grid: 165.999861,-47.999861 to 178.999861,-33.999861, and 72.999861,26.000139 to 95.999861,37.000139. Both z0–12.

  | Region | Terrain build | Archive | z12 tiles |
  |---|---|---|---|
  | new-zealand | 53 min | 3.0 GB | 31,886 |
  | himalaya-karakoram | 71 min | 8.7 GB | 38,924 |

  Spot heights at z12: Aoraki 3657 m (3724), Ruapehu 2771 (2797), Taranaki 2489 (2518), Tasman Sea 0; K2 8570 (8611), Nanga Parbat 8101 (8126), Nanda Devi 7803 (7816), Kangchenjunga 8563 (8586). Two are more than 100 m out, and in both the source DEM is the cause, not the build:
  - **Everest 8736 m (8849).** The Copernicus tile's highest cell within 0.01° of the summit is 8738 m.
  - **Namcha Barwa 7352 m (7782).** Its whole Copernicus tile, N29 E095, peaks at 7355 m.

  The 40-tile spike scans found no jumps over 150 m.
- [x] 3.3 Build contours with `./scripts/generate-contours.sh --region new-zealand` and `--region himalaya-karakoram`. Verify `pmtiles show` gives each archive's name and attribution. Record the times and archive sizes, and the sizes of the z8, z10, z12 and z14 tiles at Bir and Everest.

  Done 2026-11-26. Both archives carry their name and `© Copernicus DEM`, and cover z8–14.
  - **new-zealand:** 15 min, 0.79 GB.
  - **himalaya-karakoram:** 41 min, 3.24 GB.

  Tiles as stored, z8 / z10 / z12 / z14:
  - **Bir:** 1.63 MB / 292 KB / 30 KB / 6 KB.
  - **Everest:** 1.63 MB / 322 KB / 60 KB / 11 KB.
  - **Mount Buffalo,** from Australia's live archive, for comparison: 1.10 MB / 198 KB / 35 KB / 4 KB.

  The Himalayan z8 tiles were fetched but not drawn, since the fade starts at z9. The user approved giving `contours-line` `minzoom: 9` before release. MapLibre now loads no contour tiles at z8.5 over Bir and four at z9.5; the spec delta has a scenario for it.

## 4. Inspect locally

- [x] 4.1 Serve both regions with Martin, and the production style generated for local use, and capture an inspection report in this change's `inspection/`, in the format of the earlier ones. Views:
  - both regions' holes in the mask;
  - Bir at z9, z11 and z13, showing hillshade, contours and the contour fade;
  - Everest and the Karakoram;
  - Queenstown and Aoraki;
  - a region edge where terrain meets mask.

  Verify every view matches what its "correct" line describes, and the images total under 5 MB.

  Done: `inspection/index.md`. It has eleven views, 1.7 MB in all, with no console errors or failed requests, and every view matches its "correct" line. Three findings are recorded in it:
  - **Faint hillshade under parks and ice.** Base-map styling, left for later by the user.
  - **A 228–268 m step in the source DEM near Aoraki.**
  - **Contours break at every whole-degree DEM tile edge.** This is the pipeline's per-tile tracing, so Australia's archive has it too. Its fix is a separate change; see GENERATION's known gaps.
- [x] 4.2 Record the measured builds in `docs/GENERATION.md`: times, sizes, contour tile sizes in steep terrain, and any summit readings out of tolerance. Verify every wikilink resolves.

  Done: "Building New Zealand and the Himalaya–Karakoram" covers terrain and contours, the tile sizes, and the two low summits. Known gap 6 is the tile-edge breaks. Every wikilink resolves.

## 5. Release (deploy and publish each need the user's go-ahead)

- [x] 5.1 Upload with `./scripts/upload-tiles.sh production --dry-run`, then for real. Verify only the four new archives are sent, and the bucket's other objects and version codes are unchanged.

  Done 2026-11-26, with the user's go-ahead. The bucket gained exactly the four archives, each the same byte size as the local file. Every other object's size and time, and every live archive's version code, are unchanged. The Australia archives were skipped as identical.
- [x] 5.2 Deploy the production worker. Verify:
  - the four new archives' TileJSON answers on maps.tweed.nz;
  - the existing archives' TileJSON and sampled tiles are identical to before;
  - dev.tweed.nz is unchanged.

  Done: version `0b548b6c` (kept for rollback) replaced by `ac494472`, the same code with the four names added to the allowlist.
  - The four TileJSONs answer.
  - Tiles at Bir (z12) and Queenstown (z11, z12) match the local archives byte for byte.
  - Every other archive's TileJSON and sampled tiles hash the same as before, and so does everything dev.tweed.nz serves.
- [x] 5.3 Save the published style to this change's `rollback/`, then publish with `./scripts/upload-style.sh production`. Verify with a headless render of the live style:
  - hillshade and contours at Bir and Queenstown;
  - three holes in the mask;
  - the contour fade at z10 and z12.

  Done: the previous style and coverage file are in `rollback/`, with how to restore them and the previous worker. The published style:
  - adds four sources and six layers;
  - changes only Australia's contour line layer (the fade and `minzoom: 9`);
  - comes with a coverage file of three holes.

  Headless renders of the live style show:
  - index lines only at Bir at z10, and every line, labelled, at z12;
  - contours and hillshade at Queenstown;
  - the Himalaya's hole at z5, and Australia's and New Zealand's at z4.6, where no contour tiles load.

  No console errors or failed requests.

## Workflow follow-up

- Archive the change after the release, and repoint any links into it.
- If Himalayan contour tiles prove too heavy, build-time zoom limits for minor lines become a follow-up change.
- Fix the contour breaks at whole-degree DEM tile edges (GENERATION's known gap 6) as its own change, then rebuild every region's contours. The user chose to release first (2026-11-26).
