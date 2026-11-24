# Visual inspection: region assumptions

A reference for checking `regional-terrain`'s real output against, view by view. Captured on 2026-11-25 by `spike-region-assumptions`. Each view gives its centre and zoom, what the spike showed, and what a correct render looks like. The answers these images support are recorded in `regional-terrain/design.md`.

## How these were made

- **Page.** Our own `styles/squiggly-outdoor.json`, with its base source pointed at `squiggly.v1.base` (the full Australia base map) on local Martin. The style's own terrain and contour sources were removed. One `raster-dem` source and hillshade layer was added per spike archive, at the position of the style's hillshade layer and with its paint. World copies were on.
- **Mask.** A hand-written coverage file:
  - a world polygon (-180..180, ±85.0511) with one hole per test region: `test-bright` 146–147°E, 38–36°S, and `test-kosciuszko` 148–149°E, 37–36°S;
  - one outline line per region.

  It was drawn as a `fill-pattern` at opacity 0.7, fading in from z4 (0) to z5 (0.7), with a dashed edge line (`#5c4a2a`, 2 px) from the outlines. Both layers sit directly below the first label (symbol) layer.
- **Terrain archives**, built with the real pipeline from explicit DEM tile lists:

  | Archive | DEM cells | Box |
  |---|---|---|
  | `spike.terrain-a` | all four of S37/S38 × E145/E146 | 145–147°E, 38–36°S |
  | `spike.terrain-l` | the same less S37/E145, which is left at 0 m | the same box |
  | `spike.terrain-k` | S37/E148 (= `test-kosciuszko`) | 148–149°E, 37–36°S |

- **Browser.**
  - MapLibre GL JS 4.7.1, in Chrome 158, at 1200×800 px and device scale 1.
  - Headless Chrome renders with SwiftShader (software WebGL). Question 4's view was also taken in a normal Chrome window on the Mac's GPU.
  - Images are JPEG at quality 60. The pixel comparisons below were made on separate PNG captures, which were thrown away with the scratch files.

> [!note] What differs from the real build
> - **The hatching is a placeholder.** Its 32 px canvas tile doesn't repeat seamlessly, which shows as a faint square grid over the mask. That's the image, not MapLibre. The real pattern must tile seamlessly.
> - **The base map.** The spike used the full Australia base map. The real sandbox uses the test base map, clipped to 146–149°E, 38–36°S, so outside that box it shows only the style's background colour.
> - **Terrain under the mask.** `spike.terrain-a` spans 145–147°E, so hillshade shows faintly under the mask west of 146°E. Real `test-bright` terrain stops at 146°E.

## Results at a glance

| Question | Answer | Evidence |
|---|---|---|
| 1. Do flat (0 m) tiles shade anything? | **No.** Over the empty cell, hillshade on and off are pixel-identical at z8, z10 and z12. In a data cell, the same clip changes on 64–77% of pixels. | PNG pixel diffs; views 1.1–1.4 |
| 2. Does MapLibre request tiles outside a source's bounds? | **No.** None outside `spike.terrain-k`'s bounds, at z1–12, including a world copy 360° east. | Network log; table below |
| 3. Does the mask render as designed? | **Yes**, with merged holes. Overlapping (unmerged) holes break it badly. A wrongly wound hole makes no difference at all. | Views 3.1–3.9 |
| 4. Do neighbouring regions show a seam or darkening? | **No.** Adding one source over the other changes pixels by at most 1 of 255 in one channel, headless and on the GPU. | PNG pixel diffs; views 4.1–4.4 |
| 5. How much does encoding zeros cost? | A zero cell costs ≈0.68 of a data cell to encode and ≈15% to store. | Build timings; see `regional-terrain/design.md` |

---

## 1. Flat tiles and the data-to-zero edge

Page: `?hs=terrain-l`, no mask.

### 1.1 The empty cell

![Empty cell S37/E145 at z10: base map only, no shading](q1-empty-cell-z10.jpg)

- **Centre / zoom:** 145.5°E, 36.5°S, z10. The view lies inside the missing cell S37/E145 (Shepparton, Mount Major).
- **Shows:** the base map with no shading at all, although the archive's box covers this cell.
- **Correct:** no hillshade anywhere in a cell that has no DEM data. Mount Major (381 m) is real relief, but it isn't in the archive, so it must not shade.

### 1.2 The edge between data and 0, at z9

![The edge between the empty cell and data at 146°E, z9](q1-edge-data-to-zero-z9.jpg)

- **Centre / zoom:** 146°E, 36.5°S, z9. The empty cell is on the left and data cell S37/E146 on the right.
- **Shows:** shading starts abruptly at 146°E (x = 600), with a thin straight grey line along the boundary. That's the drop from ~170 m to 0 drawn as a cliff.
- **Correct:** a straight 1–2 px line where data meets 0, and no shading on the zero side. In the real build, region edges are drawn with the mask's dashed edge line on top of this line.

### 1.3 The same edge, at z12

![The edge between data and 0 at z12, beside Benalla](q1-edge-data-to-zero-z12.jpg)

- **Centre / zoom:** 146°E, 36.6°S, z12, just south of Benalla.
- **Shows:** the line stays 1–2 px wide at z12. It doesn't widen with zoom.
- **Correct:** the same as 1.2.

### 1.4 The L-shape at z7

![The L-shaped archive at z7: three shaded cells, one empty](q1-l-shape-z7.jpg)

- **Centre / zoom:** 146°E, 37.5°S, z7.
- **Shows:** three cells shaded and the north-west cell (Shepparton–Seymour) unshaded. The archive's outer edges and the empty cell's two inner edges are faint straight lines. The lines are darker on the east and south sides of the data, which face away from the light.
- **Correct:** shading inside data cells only. Faint straight lines along the edges between data and 0, never a dark band or a fill over the empty cell.

---

## 2. Requests outside a source's bounds

Page: `?hs=terrain-k`, no mask. Requests to `spike.terrain-k` were logged per view. "Outside" means a tile whose box doesn't touch 148–149°E, 37–36°S.

| View | Centre | Zoom | Tiles requested | Outside bounds |
|---|---|---|---|---|
| world | 0°, 0° | 1 | 2 | 0 |
| world | 148.5°E, 20°S | 2 | 1 | 0 |
| Perth | 115.86°E, 31.95°S | 5 | 0 | 0 |
| Perth | 115.86°E, 31.95°S | 8 | 0 | 0 |
| Sydney, near but outside | 151.2°E, 33.87°S | 8 | 0 | 0 |
| Perth | 115.86°E, 31.95°S | 12 | 0 | 0 |
| `test-kosciuszko` in the next world copy | 508.5°E (148.5 + 360), 36.5°S | 5 | 1 | 0 |
| inside `test-kosciuszko` | 148.5°E, 36.5°S | 10 | 9 | 0 |

**Correct:** a region's terrain and contour sources are only requested where the view overlaps that region's bounds, at every zoom and in every world copy. Nothing is drawn in this check, so there are no images.

---

## 3. The mask

Page: `?hs=terrain-a,terrain-k&mask=merged`, unless a view says otherwise. In every variant, the fill and the edge line sat directly below the first label layer (layer indices 37, 38 and 39).

### 3.1 Two holes

![Two holes at z7, test-bright and test-kosciuszko](q3-two-holes-z7.jpg)

- **Centre / zoom:** 147.5°E, 37°S, z7.
- **Shows:**
  - two clear holes: a 1×2° hole for `test-bright` (Albury down to the Thomson) and a 1×1° hole for `test-kosciuszko` (Jindabyne);
  - a strip of mask between them;
  - a dashed edge line around each hole, and none anywhere else.

  Roads, rivers and land cover outside the holes are under the mask. Place names (Shepparton, Melbourne, Traralgon) are drawn sharp over it.
- **Correct:** exactly this. Each region is clear and bounded by the dashed line, and the mask between and around them is uniform. Labels sit above the mask, and every other layer is beneath it.

### 3.2 The edge line and labels, close up

![The mask's edge at 146°E with labels above it, z9](q3-edge-and-labels-z9.jpg)

- **Centre / zoom:** 146.15°E, 36.6°S, z9, on `test-bright`'s west edge.
- **Shows:** the mask ends in a dashed line at 146°E. Mooroopna, Kialla, Violet Town and Euroa are crisp over the mask. Benalla sits on the edge, unaffected. The hillshade under the mask belongs to the spike's wider archive (see the note above).
- **Correct:** a crisp dashed line along the region boundary, with labels on both sides equally legible. In the real build there's no hillshade under the mask, because `test-bright`'s terrain stops at 146°E.

### 3.3 The fade, z3

![z3: no mask yet](q3-fade-z3.jpg)

- **Centre / zoom:** 147.5°E, 37°S, z3.
- **Shows:** no mask and no edge line. The two hillshade patches are just visible as specks in Victoria. East of 180°E (right of x = 970) the map is the plain background colour, since the spike's base map stops there (see 3.6).
- **Correct:** no trace of the mask below z4. The global view stays clean.

### 3.4 The fade, z4.5

![z4.5: mask half faded in](q3-fade-z4.5.jpg)

- **Centre / zoom:** 147.5°E, 37°S, z4.5.
- **Shows:** the mask at about half strength, with the holes and their edge lines already readable.
- **Correct:** a partial mask, between the z3 and z5 views.

### 3.5 The fade, z5

![z5: mask at full strength](q3-fade-z5.jpg)

- **Centre / zoom:** 147.5°E, 37°S, z5.
- **Shows:** the mask at full strength (0.7) over land and sea, with both holes clear. The faint square grid is the placeholder pattern's seam.
- **Correct:** full strength from z5 up, still see-through enough to read coastlines and place names.

### 3.6 Antimeridian, z2: the base map's own edge

![z2 at 180°: no mask; the base map ends at 180°](q3-antimeridian-z2.jpg)

- **Centre / zoom:** 180°, 25°S, z2.
- **Shows:** no mask, because it isn't drawn below z4. What is visible is the base map's edge. Our base archive only has tiles around Australia. At z2 those are two tiles, 0–180°E by 0–66.5°S, so the edge runs along 180°E and the equator here. Beyond the edge, the style draws only its background colour, which is the land colour, so open ocean outside the archive looks like land.
- **Correct, today:** this same picture, until `global-basemap` lands. After that, a seamless world. The test base map will show the same effect outside 146–149°E, 38–36°S.

### 3.7 Antimeridian, z4.6

![z4.6 at 180°: mask continuous across the antimeridian](q3-antimeridian-z4.6.jpg)

- **Centre / zoom:** 180°, 25°S, z4.6.
- **Shows:** the hatching runs straight across 180°E (x = 600) with no seam, gap or line. The change in colour underneath is the base map's edge from 3.6, not the mask.
- **Correct:** no line, gap or pattern break at ±180°.

### 3.8 Antimeridian with the mask forced on, z1 and z2

The mask normally starts at z4. For these two views it was forced on at all zooms at 0.7, to check that the world polygon joins its world copies cleanly.

![z1, mask forced on: continuous across world copies](q3-antimeridian-forced-z1.jpg)

![z2, mask forced on: continuous across 180°](q3-antimeridian-forced-z2.jpg)

- **Centre / zoom:** 180°, 25°S, z1 and z2.
- **Shows:** unbroken hatching across 180°E and across the join between world copies at z1. The two holes appear as specks in Victoria.
- **Correct:** no seam if the fade is ever moved below z4.

### 3.9 Mistake: overlapping holes left unmerged

![Unmerged overlapping holes at z7: wrong areas cleared, part of a region masked](q3-mistake-unmerged-z7.jpg)

- **Page:** `mask=unmerged`. `test-bright`'s two rectangles are cut as two separate, overlapping holes: the 2×1, plus its northern cell again.
- **Centre / zoom:** 147.5°E, 37°S, z7.
- **Shows:** the fill's triangulation breaks:
  - a large wedge from Bendigo to Kilmore and Healesville is cleared;
  - a band from Albury to Jindabyne is cleared;
  - most of `test-bright`'s southern cell and the south of `test-kosciuszko` are masked.
- **Correct:** never this. If any render resembles it, the coverage generator has stopped merging rectangles before cutting holes. `test-bright` is written as two overlapping rectangles precisely so this would show.

### Mistake: a hole wound the wrong way

`mask=winding`, with `test-kosciuszko`'s hole wound counter-clockwise, the same way as the outer ring. At 147.5°E, 37°S, z7 it rendered **byte-identical** to view 3.1, so it isn't stored twice. MapLibre's GeoJSON source decides outer ring and hole by their position in the polygon, not by their winding. The generator should still write RFC 7946 winding, for other consumers of `coverage.geojson`. But a winding bug won't show up in the map.

---

## 4. Neighbouring regions

Page: `?hs=terrain-a,terrain-k`, no mask. The two archives' boxes are one degree apart. At z4–7 their 512 px tiles overlap: one tile covers both, each zero-filled where the other has data. At z8 and above, no tile is shared.

| Zoom | 60 px clip over A: both vs A alone | 60 px clip over K: both vs K alone |
|---|---|---|
| 4 | 81 of 3,600 pixels differ by 1 of 255 | identical |
| 6 | 163 of 3,600 pixels differ by 1 of 255 | identical |
| 7 | 172 of 3,600 pixels differ by 1 of 255 | identical |

Headless (SwiftShader) and GPU runs agree. A difference of 1 of 255 in one channel is below what an eye can see. It's consistent with blending rounding from drawing a second, transparent layer on top. It's not a seam or darkening.

### 4.1 z4

![Both archives at z4](q4-neighbours-z4.jpg)

- **Centre / zoom:** 147°E, 37°S, z4.
- **Shows:** two small shaded patches in north-east Victoria, nothing between or around them.
- **Correct:** each region shaded and nothing else. No dark box around either region at low zoom, where each region's tile carries the other's area as zeros.

### 4.2 z6

![Both archives at z6](q4-neighbours-z6.jpg)

- **Centre / zoom:** 147°E, 37°S, z6.
- **Shows:** the A box (145–147°E) and K box (148–149°E) shaded, with the gap column clear. Each box's edge is a faint line, darker on its east and south sides.
- **Correct:** two independently shaded areas, with no tone shift where their tiles overlap and nothing drawn in the gap between them.

### 4.3 z6, on the GPU

![Both archives at z6, normal Chrome on the GPU](q4-neighbours-z6-gpu.jpg)

- **Centre / zoom:** 147°E, 37°S, z6, in a normal Chrome window.
- **Shows:** the same as 4.2. No difference visible between software and GPU rendering.
- **Correct:** the same as 4.2.

### 4.4 z7

![Both archives at z7](q4-neighbours-z7.jpg)

- **Centre / zoom:** 147°E, 37°S, z7, the highest zoom where the two archives share a tile.
- **Correct:** the same as 4.2, at larger scale.
