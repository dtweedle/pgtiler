## Why

Pilots fly far beyond Australia, and the app should show terrain, hillshade and contours where they do. `regional-terrain` made adding a region a config edit plus a build, and `global-basemap` puts a base map under every part of the world. So New Zealand and the Himalaya–Karakoram, the two regions planned next, can now be added. Bir, in the western Himalaya, is the main paragliding area to capture there.

## What Changes

- **Two production regions in `regions.yaml`:**
  - **`new-zealand`:** one box, 166–179°E, 48–34°S. Both main islands and Stewart Island, not the Chathams; much of the box is sea.
  - **`himalaya-karakoram`:** six rectangles along the main range, 93 DEM tiles:

    | Rectangle | Covers | Tiles |
    |---|---|---|
    | 73–78°E, 34–37°N | Karakoram, K2, Nanga Parbat, Hunza, Gilgit, Skardu, Leh | 15 |
    | 74–79°E, 31–34°N | **Bir**, Dharamshala, Manali, Kashmir, Spiti | 15 |
    | 78–81°E, 29–32°N | Garhwal, Kumaon, Nanda Devi | 9 |
    | 80–89°E, 27–30°N | Nepal (Pokhara, Kathmandu, Everest), Sikkim | 27 |
    | 89–96°E, 26–30°N | Bhutan, Arunachal, Namcha Barwa | 28 |
    | 88–89°E, 26–27°N | Darjeeling's surroundings, below R4's edge | 1 |

    It's deliberately not one box around the arc, which would be 253 tiles taking in the Gangetic plain.

  Each region lists well-known summits as spot heights for the terrain check, and New Zealand a Tasman Sea point.
- **Their terrain and contours are built, checked, uploaded and published** with the existing per-region pipeline: `--region new-zealand`, `--region himalaya-karakoram`. The production worker's allowlist and the published style gain their archives, and the mask gains two holes.
- **Contours stay 20 m everywhere,** including in 5,000 m of Himalayan relief. Rather than a coarser interval or build-time zoom limits, the style fades the minor lines in later than the 100 m index lines, so low zooms stay legible. The contour density in steep terrain is measured on these builds rather than decided in advance.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `map-generation/styles`: minor contour lines appear at higher zooms than index lines.

## Impact

- **Config:** `regions.yaml`. The scripts' tests change where they assert the production region list.
- **Style template:** `styles/squiggly-outdoor.json`'s contour layers.
- **Data:** about 4–6 GB of new DEM tiles, downloaded with `--region`.
- **Builds:** terrain for both regions, roughly 1–2 hours each including their zero cells. The Himalaya box is 253 cells with 93 of data, about 2.2× the data alone. Contours for 93 steep tiles are likely the longest step, unmeasured.
- **R2:** two terrain and two contour archives; sizes measured on the builds.
- **Worker:** no code change; the generated allowlist gains four names.
- **dev.tweed.nz:** unchanged. Only production is deployed and published.
- **Sequencing:** after `global-basemap` is live, since terrain must never show without a base map underneath.
- **Docs:** `docs/REGIONS.md` (the regions and their rectangles), `docs/GENERATION.md` (measured builds), `CLAUDE.md`.
