## Why

The worker treats every `/{name}.json` request as a TileJSON request for an archive, so `/squiggly-outdoor.json` returns 404 "Unknown archive". The published style only works today because `maps.tweed.nz` still points at the bucket's public URL. Moving that domain to the worker, which is planned, would break the style. `regional-terrain` also adds a coverage file and a sprite that clients must be able to load from the same host.

## What Changes

- **The worker serves a fixed set of static assets from R2:** published styles, the coverage file, and sprite files (JSON index and PNG, at 1× and 2×).
- **Assets live under paths that can't be mistaken for an archive's TileJSON**, such as a `/styles/` prefix. Existing tile and TileJSON URLs don't change.
- **Only listed asset paths are servable.** The static route never serves arbitrary bucket objects, and in particular never a whole `.pmtiles` archive, which is far over Cloudflare's cacheable-object limit.
- **Assets get TileJSON's cache policy:** a short lifetime (minutes) with revalidation, and no edge caching. Styles, the coverage file and sprites all change only when a region or the style is republished, and must reach clients as quickly as TileJSON does.
- **Assets carry the same CORS headers as tiles**, so MapLibre can load them from any page.
- **`upload-style.sh` uploads the style under `styles/`**, where the worker serves it. The coverage file and sprite don't exist yet: `regional-terrain` generates them, uploads them to these paths and references them from the generated styles.

## Capabilities

### New Capabilities
- `serving/static-assets`: which non-tile files the worker serves, at which paths, with which cache lifetimes and headers, and what it refuses to serve.

### Modified Capabilities
- `map-generation/styles`: the published style is uploaded to the path the worker serves it from, instead of the bucket root. `serving/tiles` is unchanged; the new route sits alongside it.

## Impact

- **Worker:** `worker/src/router.ts` (a route that runs before the TileJSON pattern), `worker/src/handler.ts`, config for the asset list and lifetimes, tests.
- **Scripts:** `upload-style.sh`, plus whatever uploads the coverage file and sprite (from `regional-terrain`).
- **Styles:** asset URLs in the style template.
- **Docs:** `worker/README.md`, `docs/SERVING.md`, `docs/CACHING.md` (cache rules for assets).
- **Sequencing:** needed before `maps.tweed.nz` moves to the worker, and ideally before `regional-terrain` publishes its coverage file and sprite.
- **Not in scope:** changes to tile serving itself (`serving/tiles`).
