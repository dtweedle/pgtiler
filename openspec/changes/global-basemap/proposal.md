## Why

The map needs a base map everywhere, so users outside supported regions can still find their way under the "no map here" mask. Our base-map archive covers only Australia. Until this change, published styles take the base map from OpenFreeMap: free, the same OpenMapTiles schema, but donation-run with no SLA. Hosting our own global archive puts the base map under the same control, caching and serving as the rest of the tiles. See `regional-terrain`'s design, decision 1, for why the base map is global rather than built per region.

## What Changes

- **The base map is built from the OpenStreetMap planet file** instead of the Australia extract: one global archive, same OpenMapTiles schema and zoom range (z0–14), so existing styles work unchanged.
- **The archive keeps its name, `squiggly.v1.base`.** Its content becomes global and its version moves on upload, as with any rebuild; the allowlist and tile URL pattern don't change.
- **The full build runs on a machine sized for the planet**, which the development Mac and its Docker VM disk are not. It is refreshed occasionally rather than continuously; the base map changes slowly.
- **Test mode keeps a small input.** Downloading the planet to test a style is impractical, so base-map test builds use a small extract instead.
- **Published styles switch their base-map source** from OpenFreeMap to `squiggly.v1.base`.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `map-generation/basemap`: the archive covers the whole world, built from the planet file instead of the Australia extract, which is no longer downloaded for it.
- `sandbox`: base-map test builds use a small extract, since the full input becomes the planet.

## Impact

- **Scripts:** `download-osm-base-vectors.sh`, `init.sh`, `generate-osm-tiles.sh`, `upload-tiles.sh`; the build needs a documented way to run on a rented machine and bring the archive back.
- **Storage and upload:** roughly 100 GB on R2 (about $1.50 a month) and around an hour to upload at today's 30–40 MiB/s. These are estimates from public Planetiler and OpenMapTiles planet builds, not measured here. 64 MB parts give about 1,600 parts, well inside R2's 10,000-part limit.
- **Worker:** no change. It already serves archives of any size by range reads.
- **Styles:** the base-map source URL in the style template; `map-generation/styles` already requires a single global OpenMapTiles-schema source once `regional-terrain` lands, so its requirements don't change here.
- **Docs:** `docs/GENERATION.md` (pipeline 1, source data, regeneration cost), `docs/DEVELOPING.md` (pre-flight for a planet build), `scripts/SCRIPTS.md`, the README's disk figures.
- **Unverified:** the machine size and time for a planet build, and the archive size. A first build measures them.
- **Sequencing:** independent of the other changes. Until it lands, OpenFreeMap covers the base map.
