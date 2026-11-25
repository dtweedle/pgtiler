## Why

The map needs a base map everywhere, so users outside supported regions can still find their way under the "no map here" mask. Our base-map archive covers only Australia, and the published style uses nothing else. There is deliberately no third-party fallback: where our archive has no tiles, the map shows nothing. So the global view, and any supported region outside Australia, need a global base archive of our own. See `regional-terrain`'s design, decision 1, for why the base map is global rather than built per region.

## What Changes

- **The base map is built from the OpenStreetMap planet file** instead of the Australia extract: one global archive in the same OpenMapTiles schema and zoom range (z0–14), so the styles work unchanged.
- **The global archive gets a new name, `squiggly.v1.base-global`.** `squiggly.v1.base`, the Australia-only archive, stays exactly as it is. Both hosts serve it from the same bucket, and dev.tweed.nz, which users' maps load today, must not change until every client has moved to maps.tweed.nz. Only the published production style switches to the global archive. `squiggly.v1.base` joins `still_served` and is retired with the other pre-regions names.
- **The build runs on the development Mac.** A trial on 2026-11-25 built the whole planet here in about 4 hours, peaking at about 224 GB of disk. That's well inside what this M1 Max (10 cores, 64 GB) has. Planetiler runs natively on Java 25 rather than in Docker, whose VM is capped at 8 GB. The base map changes slowly, so it's rebuilt occasionally, not continuously.
- **Test builds keep their small input.** The test base map is still the 882 MB Australia extract clipped to the test regions, built in Docker as today. The extract stays downloadable for that.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `map-generation/basemap`: full builds cover the whole world, from the planet file, as `squiggly.v1.base-global`, run natively with a resource check and a disk watchdog. The Australia extract remains only as the test build's input.
- `map-generation/styles`: the production set's base source is `squiggly.v1.base-global`; dev and test sets keep `squiggly.v1.base-test`.
- `map-generation/regions`: the worker allowlist names `squiggly.v1.base-global`, and `squiggly.v1.base` moves into `still_served`.

## Impact

- **Scripts:** `generate-osm-tiles.sh` gains the planet build (download, native Planetiler, rename, staging); `scripts/lib/regions.ts` and `scripts/lib/styles.ts` name the global archive for production. `upload-tiles.sh production` then sends `squiggly.v1.base-global` instead of `squiggly.v1.base`.
- **Measured, 2026-11-25** (Planetiler 0.10.2, Java 25, `-Xmx32g`, compressed temp files):
  - **Download:** 95.9 GB in 1 h 13 min from the AWS open-data copy.
  - **Build:** 4 h 07 min.
  - **Disk:** about 224 GB at peak, against Planetiler's own estimate of 431–479 GB.
  - **Output:** 85.1 GB, 276 million tiles.
- **Storage and upload:** about 85 GB more on R2, and about 40 minutes to upload at the 39 MiB/s seen today. 64 MB parts give about 1,300 parts, well inside R2's 10,000-part limit.
- **Worker:** no code change; the allowlist gains the new name.
- **dev.tweed.nz:** unchanged. It keeps serving `squiggly.v1.base` from the same bucket.
- **Docs:** `docs/GENERATION.md` (pipeline 1, source data, regeneration cost), `docs/DEVELOPING.md` (pre-flight for a planet build), `docs/REGIONS.md`, `scripts/SCRIPTS.md`, `CLAUDE.md`, the README's disk figures.
- **Sequencing:** a prerequisite for any region outside Australia, such as New Zealand or the Himalaya: terrain must never show without a base map underneath.
