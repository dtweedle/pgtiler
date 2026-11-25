# Tasks

Starts once `global-basemap` is live. Groups 1–4 are local; group 5 touches production, and its deploy and publish each wait for the user's go-ahead. dev.tweed.nz is never deployed.

## 1. The regions in config

- [ ] 1.1 Add `new-zealand` and `himalaya-karakoram` to `regions.yaml`, with the rectangles, spot heights and sea point from design decisions 1 and 2, and a comment on each saying why it's shaped as it is. Verify:
  - `node scripts/regions.ts check` lists both;
  - `tiles --region himalaya-karakoram` gives 93 tiles, and `box` gives 73 26 96 37;
  - `tiles --region new-zealand` gives 182.
- [ ] 1.2 Update the script tests that assert the production region list, the production upload, the allowlist and the production coverage file, and add a case showing the Himalaya's six rectangles merge into one hole. Verify `npm --prefix scripts test` passes.
- [ ] 1.3 Update `docs/REGIONS.md` with the new regions and why they're shaped as they are, and `CLAUDE.md`. Verify every wikilink resolves.

## 2. The contour fade in the style

- [ ] 2.1 Change `contours-line`'s opacity in `styles/squiggly-outdoor.json` to design decision 3's expression: index lines from z9, minor lines from z11. Verify:
  - the generated production style passes MapLibre's style validator;
  - in the sandbox, at z10 over `test-bright` only index lines show, and at z12 both.

## 3. Build and check

- [ ] 3.1 Download the DEM tiles with `./scripts/download-copernicus-dem.sh --region new-zealand` and `--region himalaya-karakoram`, which also builds their VRTs. Verify both VRTs exist and record how many tiles each has on disk.
- [ ] 3.2 Build terrain with `./scripts/generate-terrain-tiles.sh --region new-zealand` and `--region himalaya-karakoram`, then run `node scripts/check-terrain.ts --region <id> --sample 40` on each. Verify the bounds are each region's box. Record the times, sizes and spot heights; investigate any summit more than 100 m out before going on (design decision 2).
- [ ] 3.3 Build contours with `./scripts/generate-contours.sh --region new-zealand` and `--region himalaya-karakoram`. Verify `pmtiles show` gives each archive's name and attribution. Record the times and archive sizes, and the sizes of the z8, z10, z12 and z14 tiles at Bir and Everest.

## 4. Inspect locally

- [ ] 4.1 Serve both regions with Martin, and the production style generated for local use, and capture an inspection report in this change's `inspection/`, in the format of the earlier ones. Views:
  - both regions' holes in the mask;
  - Bir at z9, z11 and z13, showing hillshade, contours and the contour fade;
  - Everest and the Karakoram;
  - Queenstown and Aoraki;
  - a region edge where terrain meets mask.

  Verify every view matches what its "correct" line describes, and the images total under 5 MB.
- [ ] 4.2 Record the measured builds in `docs/GENERATION.md`: times, sizes, contour tile sizes in steep terrain, and any summit readings out of tolerance. Verify every wikilink resolves.

## 5. Release (deploy and publish each need the user's go-ahead)

- [ ] 5.1 Upload with `./scripts/upload-tiles.sh production --dry-run`, then for real. Verify only the four new archives are sent, and the bucket's other objects and version codes are unchanged.
- [ ] 5.2 Deploy the production worker. Verify:
  - the four new archives' TileJSON answers on maps.tweed.nz;
  - the existing archives' TileJSON and sampled tiles are identical to before;
  - dev.tweed.nz is unchanged.
- [ ] 5.3 Save the published style to this change's `rollback/`, then publish with `./scripts/upload-style.sh production`. Verify with a headless render of the live style:
  - hillshade and contours at Bir and Queenstown;
  - three holes in the mask;
  - the contour fade at z10 and z12.

## Workflow follow-up

- Archive the change after the release, and repoint any links into it.
- If Himalayan contour tiles prove too heavy, build-time zoom limits for minor lines become a follow-up change.
