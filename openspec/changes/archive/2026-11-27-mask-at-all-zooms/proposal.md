## Why

The "no map here" mask fades in between z4 and z5, so the world view at z0–4 shows no mask at all. The user finds that odd (2026-11-26): zoomed out, the map looks like it has detail everywhere, and then the hatching appears as you zoom in. Now there are three regions on three continents, so the world view is where you'd expect to see where the map has detail.

## What Changes

- **The mask is drawn at every zoom** at its full opacity, 0.7, with no fade. The region edge lines are drawn at every zoom too.
- **Nothing else about the mask changes:** its pattern, its place directly below the first label layer, the edge drawn from region outlines rather than the mask polygon, and the coverage file.
- **The generator, its tests and the docs** that describe the fade change to match. The change ships by regenerating and republishing the style; no archive changes.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `map-generation/styles`: the mask requirement no longer fades in between z4 and z5. It's drawn at all zooms, and the global view shows it.

## Impact

- **Code:** `scripts/lib/styles.ts` (`maskLayers`) and `scripts/lib/styles.test.ts`.
- **Published styles:** production's `styles/squiggly-outdoor.json` is republished with the user's go-ahead. dev.tweed.nz is not touched.
- **Docs:** `docs/REGIONS.md` ("How the style draws it").
- **Verified already:** the spike forced the mask on at all zooms and found it continuous across the antimeridian and between world copies (`openspec/changes/archive/2026-11-25-spike-region-assumptions/inspection/`, views 3.7–3.8).
