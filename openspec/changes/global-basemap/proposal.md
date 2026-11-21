## Why

The map needs a base map everywhere, so users outside supported regions can still find their way under the "no map here" mask. Our base-map archive covers only Australia, and the published style uses nothing else. There is deliberately no third-party fallback: where our archive has no tiles, the map shows nothing. So the global view at low zoom, and any supported region outside Australia, need a global base archive of our own. See `regional-terrain`'s design, decision 1, for why the base map is global rather than built per region.

## What Changes

- **The base map is built from the OpenStreetMap planet file** instead of the Australia extract: one global archive, same OpenMapTiles schema and zoom range (z0–14), so existing styles work unchanged.
- **The archive keeps its name, `squiggly.v1.base`.** Its content becomes global and its version moves on upload, as with any rebuild; the allowlist and tile URL pattern don't change.
- **The full build runs on a machine sized for the planet**, which the development Mac and its Docker VM disk are not. It is refreshed occasionally rather than continuously; the base map changes slowly.
- **Test builds keep their small input.** Downloading the planet to test a style is impractical, so base-map test builds keep reading the 882 MB Australia extract, clipped to the test regions (see `regional-terrain`, design decision 11). The Australia extract stays downloadable for that, though full builds no longer use it.
- **Styles don't change.** They already read `squiggly.v1.base`, which becomes global under the same name.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `map-generation/basemap`: full builds cover the whole world, built from the planet file; the Australia extract remains only as the test builds' input.

## Impact

- **Scripts:** `download-osm-base-vectors.sh`, `init.sh`, `generate-osm-tiles.sh`, `upload-tiles.sh`; the build needs a documented way to run on a rented machine and bring the archive back.
- **Storage and upload:** roughly 100 GB on R2 (about $1.50 a month) and around an hour to upload at today's 30–40 MiB/s. These are estimates from public Planetiler and OpenMapTiles planet builds, not measured here. 64 MB parts give about 1,600 parts, well inside R2's 10,000-part limit.
- **Worker:** no change. It already serves archives of any size by range reads.
- **Styles:** no change; they already read `squiggly.v1.base`.
- **Docs:** `docs/GENERATION.md` (pipeline 1, source data, regeneration cost), `docs/DEVELOPING.md` (pre-flight for a planet build), `scripts/SCRIPTS.md`, the README's disk figures.
- **Unverified:** the machine size and time for a planet build, and the archive size. A first build measures them.
- **Sequencing:** a prerequisite for any region outside Australia, such as New Zealand or the Himalaya. Terrain must never show without a base map underneath, and there's no fallback. Otherwise independent of the other changes.
