## Why

`regional-terrain` rests on several things about MapLibre and the terrain build that we believe but haven't checked. Two of them would change the design if they turned out to be wrong. This spike checks each one cheaply, on test-sized data, before any implementation starts.

## What Changes

Nothing in the product. The spike runs experiments against small hand-made inputs (a few test-region archives, a hand-written coverage file, a throwaway style in the preview) and records the results. Each question below says what it decides.

1. **Do flat (0 m) terrain tiles draw any hillshade?** The design encodes a region's whole outer box and leaves the cells outside its rectangles at 0, relying on flat tiles shading nothing. If they do shade, the build has to delete tiles outside the rectangles instead (design decision 6).
2. **Does MapLibre skip tiles outside a source's TileJSON bounds?** One hillshade source per region is only cheap if regions don't generate requests elsewhere (design decision 3). Check it in the network log, at several zooms, with world copies on.
3. **Does the mask render as designed?** A translucent `fill-pattern` on a world polygon with holes: holes from merged overlapping rectangles, correct ring direction, no seam at ±180 with world copies, placed below the label layers so place names stay sharp, the edge line drawn from region outlines, and the fade-in between z4 and z5.
4. **Does a region next to another one still look right?** Two terrain sources whose boxes overlap at low zoom, side by side: no visible seam, no darkening where they overlap.
5. **How much does encoding zeros cost?** Build a small L-shaped test region two ways, as its outer box with zeros and as only its cells, and compare encoding time and archive size. Scale the ratio to the Himalaya draft (253 cells in its box, 92 with data) to decide whether the build needs limiting to the rectangles.
6. **Do our styles work on OpenFreeMap's tiles?** The published style takes its base map from OpenFreeMap until `global-basemap` lands. Load `squiggly-outdoor` and `hams-outdoor` against OpenFreeMap and list any layer or field that differs from our Planetiler output.

Results go into `regional-terrain/design.md`: each assumption is marked verified or wrong, and the design changes where an answer requires it. Anything that explains why the system is shaped as it is also goes into `docs/`, per the repo's documentation rules.

Out of scope: the cost of a planet-scale base-map build. `global-basemap`'s first build measures that, since it needs a rented machine rather than an afternoon.

## Capabilities

### New Capabilities
<!-- none: a spike changes no behaviour -->

### Modified Capabilities
<!-- none -->

## Impact

- **Throwaway artifacts only:** test archives under `datasets/tmp/`, a scratch style and coverage file, preview tweaks that aren't kept.
- **Updates:** `openspec/changes/regional-terrain/design.md` (assumptions resolved), possibly `docs/GENERATION.md` and `docs/SERVING.md`.
- **Blocks:** implementation of `regional-terrain`.
