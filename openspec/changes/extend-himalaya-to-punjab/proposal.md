## Why

The user wants the Himalaya–Karakoram region to take in Pakistan's Punjab and the Sulaiman range, marked as a red square on a map they shared (2026-11-26). The area is masked today, from Islamabad and the country south of Peshawar down past Multan and Bahawalpur.

## What Changes

- **`himalaya-karakoram` gains a seventh rectangle,** `[69, 28, 75, 34]`.
  - The rectangle follows the red square. Its east edge is at 75°E, so the strip south of Lahore that the red line takes in is covered (the user's choice).
  - It overlaps the western Himalaya rectangle at three cells, so the region grows from 93 to 126 DEM tiles. Its outer box grows from 73–96°E to 69–96°E.
  - The green outline on the same map (Afghanistan and Balochistan to Karachi) is not included (the user's choice).
- **The region's terrain and contour archives are rebuilt,** with the existing pipeline. Under the same names, they replace the live ones on maps.tweed.nz.
- **The mask's Himalaya hole grows** to take in the new rectangle, as one hole. The published coverage file changes. The style's sources don't, and neither does the worker's allowlist, since no archive name changes.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
<!-- none: a region's rectangles are configuration, not a requirement. The change sets skip_specs. -->

## Impact

- **Config:** `regions.yaml`. The script tests that count the region's tiles, or check its box or the shape of its hole, change.
- **Data:** 33 more DEM tiles. The terrain build's box grows from 253 to 297 cells.
- **Builds:** the region's terrain (about 1.5 h) and contours (only new tiles are traced; tippecanoe reruns over the whole region).
- **Release:** upload the two archives, then publish the style set, which changes only the coverage file. Each step waits for the user's go-ahead. Upload must come first, so the hole never opens over terrain that isn't there yet. No worker deploy is needed, and dev.tweed.nz isn't touched.
- **Docs:** `docs/REGIONS.md` (the rectangles and counts) and `docs/GENERATION.md` (the rebuild's measurements).
