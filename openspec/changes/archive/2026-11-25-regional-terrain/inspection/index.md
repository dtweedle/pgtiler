# Visual inspection: the test regions

The reference for later region changes to be checked against, view by view: the sandbox's generated Squiggly Outdoor style over the real test regions. Captured on 2026-11-25 by `regional-terrain` (task 9.2), at the views of the spike's report in `openspec/changes/archive/2026-11-25-spike-region-assumptions/inspection/`, and compared with it. Each view gives its centre and zoom, what it shows, and what a correct render looks like.

## How these were made

- **Sandbox, from scratch:** the five test archives and `build/` deleted, then `./scripts/sandbox.sh --rebuild`. It took about 5 minutes: terrain 71 s, contours 91 s, the test base map 2 minutes.
- **Style:** the preview at `http://localhost:8080/#7/-37/147.5`, with **Stylesheets → Squiggly Outdoor**, the generated test style the worker serves. It has these sources:
  - `squiggly.v1.base-test`;
  - one terrain and one contour source per test region;
  - `coverage.geojson`.

  The mask fill and edge are layers 37 and 38, directly below the first label layer (39). The sprite's `no-coverage` pattern loaded, and there's no 3D terrain.
- **Browser:**
  - headless Chrome 158 (SwiftShader), with MapLibre 4.7.1 as the preview loads it;
  - screenshots clipped to the map, 1220×800 px at device scale 1, JPEG quality 60;
  - every request went to the local worker; no console errors.
- **Regions:**
  - `test-bright`, 146–147°E, 38–36°S, written as two overlapping rectangles;
  - `test-kosciuszko`, 148–149°E, 37–36°S.

> [!note] Expected differences from the spike's report
> - **The hatching is seamless.** The spike's placeholder showed a faint square grid; this pattern's period divides its size.
> - **No hillshade under the mask west of 146°E.** The spike's terrain archive spanned 145–147°E; `test-bright`'s stops at 146°E.
> - **The test base map ends.** It's the Australia extract clipped to 146–149°E, 38–36°S, so beyond the tiles covering that box the style draws only its background, the land colour. That edge follows the tile grid at each zoom, not the box itself, which is why the sea ends in straight-edged rectangles at z5–7. With the production base map there's no such edge in Australia.

---

## Two holes

![Two holes at z7](two-holes-z7.jpg)

- **Centre / zoom:** 147.5°E, 37°S, z7. Compare spike view 3.1.
- **Shows:**
  - two clear holes, `test-bright` (Albury down past Bright) and `test-kosciuszko` (Jindabyne), with hillshade inside each;
  - mask between and around them;
  - a dashed edge line on each region's boundary and nowhere else.

  Place names (Melbourne, Traralgon, Omeo) are drawn sharp over the mask; roads and rivers outside the holes are under it. `test-bright`'s two overlapping rectangles have merged into one hole.
- **Correct:** exactly this. A masked northern cell in `test-bright` would mean the coverage generator stopped merging rectangles (see the spike's view 3.9 for what that looks like).

## The edge line and labels

![The mask's edge at 146°E, z9](edge-and-labels-z9.jpg)

- **Centre / zoom:** 146.15°E, 36.6°S, z9, on `test-bright`'s west edge. Compare spike view 3.2.
- **Shows:** the mask ends in a dashed line at 146°E. Violet Town, Euroa and Benalla stay crisp. Hillshade starts at the line, with none under the mask. Left of about 145.6°E the test base map has no tiles, so roads stop there.
- **Correct:** a crisp dashed line on the region boundary, labels legible on both sides, and terrain only inside the region.

## The fade, z3

![z3: no mask](fade-z3.jpg)

- **Centre / zoom:** 147.5°E, 37°S, z3. Compare spike view 3.3.
- **Shows:** no mask and no edge line; the two regions' hillshade as specks in Victoria. The test base map covers one z3 tile, which ends at the equator and 135°E.
- **Correct:** no trace of the mask below z4.

## The fade, z4.5

![z4.5: mask half faded in](fade-z4.5.jpg)

- **Centre / zoom:** 147.5°E, 37°S, z4.5. Compare spike view 3.4.
- **Shows:** the mask at about half strength, with both holes and their edge lines readable.
- **Correct:** a partial mask, between the z3 and z5 views.

## The fade, z5

![z5: mask at full strength](fade-z5.jpg)

- **Centre / zoom:** 147.5°E, 37°S, z5. Compare spike view 3.5.
- **Shows:** the mask at full strength (0.7) over land and sea, with both holes clear. There's no grid in the hatching. The sea ends in a rectangle, the test base map's tile edge.
- **Correct:** full strength from z5 up, the pattern seamless, coastlines and labels still readable through it.

## The antimeridian

![z4.6 at 180°: the mask continuous](antimeridian-z4.6.jpg)

- **Centre / zoom:** 180°, 25°S, z4.6. Compare spike view 3.7.
- **Shows:** unbroken hatching across 180°E (x ≈ 610), with no line or seam. It sits over nothing but background, since the test base map is far away.
- **Correct:** no line, gap or pattern break at ±180°.

## The edge between data and 0

![test-bright's west edge, z9](data-to-zero-edge-z9.jpg)

- **Centre / zoom:** 146°E, 36.5°S, z9. Compare spike view 1.2.
- **Shows:** hillshade east of 146°E and none west of it. The drop to 0 m at the region's edge sits under the mask's dashed line rather than showing as its own line.
- **Correct:** the shaded area ends exactly at the dashed line, with nothing shaded beyond it.

## Neighbouring regions

![Both test regions at z6](neighbours-z6.jpg)

- **Centre / zoom:** 147°E, 37°S, z6. Compare spike view 4.2.
- **Shows:** both regions shaded through their holes, the strip between them masked, and no darkening or tone shift anywhere their low-zoom tiles overlap.
- **Correct:** two independently shaded regions, and nothing drawn between them but mask.
