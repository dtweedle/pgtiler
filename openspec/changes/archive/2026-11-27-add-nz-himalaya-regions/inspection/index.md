# Visual inspection: New Zealand and the Himalaya–Karakoram

This is the reference to check future rebuilds of these two regions against. Each view shows the production Squiggly Outdoor style over the real regions, built locally before release. It was captured on 2026-11-26 by `add-nz-himalaya-regions` (task 4.1). For each view, the report gives its centre and zoom, what it shows, and what a correct render looks like.

## How these were made

- **Archives:** both regions' terrain and contours, served from `tiles/` by Martin. Each archive is the build recorded in the change's tasks 3.2 and 3.3.
- **Style:** the production set from `node scripts/generate-styles.ts production`, with four substitutions for local use:
  - region sources point at Martin (`http://localhost:3000/<archive>`);
  - the base map is the live `https://maps.tweed.nz/squiggly.v1.base-global.json`, since there's no local copy of the planet archive;
  - the coverage file and sprite come from a local server.

  Otherwise it is the style that would be published: three terrain and three contour sources, three holes in the mask, and the contour fade.
- **Browser:**
  - headless Chrome (SwiftShader), with MapLibre 4.7.1 as the preview loads it;
  - screenshots are 1220×800 px at device scale 1, JPEG quality 60;
  - there were no console errors and no failed requests.
- **Expected contour fade:**
  - none at z9;
  - only the 100 m index lines at z10–11;
  - the 20 m minor lines fade in from z11 to z12;
  - labels on index lines from z12.

> [!note] Known differences from a perfect map
> - **Faint hillshade under parks and ice.** The style draws hillshade beneath the base map's park fill (opacity 0.6–0.4) and the ice and rock fill (0.5). In alpine national parks, such as Aoraki/Mount Cook and Sagarmatha, the two stack, and the relief is washed out. This is base-map styling, not terrain, and is left for later (user, 2026-11-26).
> - **Everest and Namcha Barwa read low**, because Copernicus is low there (task 3.2).
> - **A steep step near Aoraki.** In the Aoraki view, a tight knot of contours west of Baker Saddle (43.613°S, 170.081°E) is where the source DEM jumps 228–268 m between neighbouring 30 m cells. It's in Copernicus, not the build.
- **Contours break at every whole-degree line.** See [the last view](#a-dem-tile-edge-z14). Each DEM tile is traced on its own, and Copernicus tiles share no edge pixels, so every line stops about one cell short of the edge on each side. This is how the pipeline has always traced, so Australia's live archive has the same breaks, fainter where its lines are sparser. Fixing it is a pipeline change, outside this one.

---

## The Himalaya–Karakoram hole

![The Himalaya–Karakoram hole at z5](himalaya-hole-z5.jpg)

- **Centre / zoom:** 84.5°E, 31.5°N, z5.
- **Shows:**
  - one hole along the range, from Gilgit-Baltistan to Arunachal, with hillshade inside;
  - a dashed edge around it that steps where the six rectangles meet: 74°E, 79°E, 81°E and 88°E;
  - the Darjeeling cell below Sikkim;
  - the hatched mask over the Tibetan plateau, the Gangetic plain and everything else.
- **Correct:**
  - one hole with no dashed line inside it;
  - the stepped outline following the six rectangles of `regions.yaml`;
  - no hillshade outside it.

  A dashed line between two rectangles would mean the coverage generator stopped merging them.

## The New Zealand hole

![The New Zealand hole at z4.8](new-zealand-hole-z4.8.jpg)

- **Centre / zoom:** 172.5°E, 41°S, z4.8, with the mask at about 0.56.
- **Shows:**
  - one rectangular hole, 166–179°E, 48–34°S, holding both main islands and Stewart Island, with faint hillshade on the Southern Alps;
  - the sea inside the box drawn plainly, and the sea outside it hatched;
  - the Chathams, at the right edge of the view, under the mask.
- **Correct:**
  - exactly this;
  - the Chathams stay masked until a region crosses the antimeridian.

## Bir, z9

![Bir at z9](bir-z9.jpg)

- **Centre / zoom:** 76.72°E, 32.05°N, z9. Dharamshala, Palampur, Bir (south-east of Baijnath), Kullu and Manali.
- **Shows:**
  - strong hillshade on the Dhauladhar and the Kullu valley;
  - no contours.
- **Correct:**
  - hillshade everywhere in the view;
  - no contour lines at all. Lines here would mean the fade isn't applied.

## Bir, z11

![Bir at z11](bir-z11.jpg)

- **Centre / zoom:** 76.72°E, 32.05°N, z11.
- **Shows:**
  - hillshade, plus the 100 m index lines at full strength, dense on the ridge above Bir up to Hanuman Garh (3071 m);
  - no thin minor lines, and no labels.
- **Correct:** index lines only. Lines four times as dense would mean minor lines are showing early.

## Bir, z13

![Bir at z13](bir-z13.jpg)

- **Centre / zoom:** 76.72°E, 32.05°N, z13. Bir, the landing area around Chaugan, and Billing, the take-off, at the upper right.
- **Shows:**
  - every 20 m line, with thicker index lines labelled 1400 m to 2600 m;
  - hillshade underneath;
  - the base map's villages and roads on top.
- **Correct:** minor and index lines both, labels on index lines only, and contours that agree with the hillshade's ridges and valleys.

## Everest, z12

![Everest at z12](everest-z12.jpg)

- **Centre / zoom:** 86.925°E, 27.988°N, z12.
- **Shows:**
  - Everest, Lhotse, Nuptse, the South Col and Rapu La;
  - contours from about 5300 m to 8700 m, labelled every 100 m;
  - very dense lines on the Lhotse face.

  The hillshade is faint under the ice fill. The 28°N tile edge crosses the view about 80 px above the centre, near the 7200 m label, where the lines break. See [the last view](#a-dem-tile-edge-z14).
- **Correct:**
  - contours closing around the summit;
  - labels readable.

## The Karakoram, z10

![K2 and the Baltoro at z10](karakoram-z10.jpg)

- **Centre / zoom:** 76.51°E, 35.88°N, z10, around K2.
- **Shows:**
  - index lines only, over the strongest hillshade in either region;
  - glaciers, the Baltoro and the Godwin-Austen, as pale ribbons between the ridges.

  At this zoom the view is about half contour lines.
- **Correct:**
  - index lines only, as at Bir;
  - this view is the densest the fade allows. If it's judged too heavy, the remedy is the build-time zoom limits named in the change's follow-ups.

## Queenstown, z12

![Queenstown at z12](queenstown-z12.jpg)

- **Centre / zoom:** 168.66°E, 45.03°S, z12.
- **Shows:**
  - Queenstown, Bob's Peak, Ben Lomond and the Remarkables' foothills;
  - every 20 m line, labelled 400 m to 1500 m;
  - hillshade underneath;
  - contours stopping at the lake shore.
- **Correct:**
  - contours on land only;
  - Lake Wakatipu plain;
  - labels on index lines.

## Aoraki / Mount Cook, z12

![Aoraki at z12](aoraki-z12.jpg)

- **Centre / zoom:** 170.14°E, 43.6°S, z12. Aoraki itself: Middle Peak (3717 m) at the centre, its High Peak label hidden by collision, Mount Dampier to the north, and the Tasman valley to the right.
- **Shows:**
  - dense contours, labelled 900 m to 3500 m;
  - hillshade washed out by the national-park and ice fills;
  - the knot west of Baker Saddle, from the source DEM's steep step (see the note above).
- **Correct:** contours continuous across the range, with no straight seams.

## A region edge, z10

![The Himalaya's southern edge at 31°N](edge-z10.jpg)

- **Centre / zoom:** 76.6°E, 31.0°N, z10, on the southern edge of the western Himalaya rectangle near Rupnagar and Nalagarh.
- **Shows:**
  - the dashed edge at 31°N;
  - hillshade and index contours above it, stopping exactly on the line;
  - the mask below it, with place names still sharp.
- **Correct:**
  - terrain and contours inside the region only;
  - a crisp edge;
  - labels legible on both sides.

## A DEM tile edge, z14

![Contours breaking along 28°N on Everest's north face](dem-tile-edge-z14.jpg)

- **Centre / zoom:** 86.905°E, 28.0°N, z14, on Everest's north face, where the N27 and N28 DEM tiles meet.
- **Shows:**
  - a horizontal row of breaks across the view at y ≈ 395, where each contour line stops short of 28°N and the next tile's line starts just past it;
  - continuous hillshade, since terrain is merged across tiles before it's encoded.
- **Correct, today:** this. N27's top row of cells is centred on 28.0000°N and N28's bottom row on 28.000278°N, so neither tile's lines cover the one cell between them, about 30 m.
- **Correct after a fix:** unbroken lines. That needs each tile traced with its neighbours' edge pixels, from the region's VRT.
