## Context

The worker routes on the path alone (`worker/src/router.ts`): `/` is the index, `/{archive}.json` is TileJSON, and two- or four-segment numeric paths are tiles. Anything else is 404. A style uploaded to the bucket root, `/squiggly-outdoor.json`, therefore parses as TileJSON for an archive called `squiggly-outdoor` and fails the allowlist. The style only loads today because `maps.tweed.nz` still points at the bucket's public URL, not the worker.

Relevant existing pieces:
- **`ObjectStore`** (`worker/src/types.ts`) is the subset of `R2Bucket` the worker uses. Its `get` always takes a byte range, because archives are only ever read in ranges. `FakeObjectStore` implements it for tests over real bytes.
- **`ArchiveStore`** wraps it with ETag memoisation and the pmtiles directory cache, which are archive concerns.
- **`baseHeaders`** and **`errorResponse`** (`worker/src/utils/http.ts`) give every response CORS headers and every error a JSON body with `no-store`.
- **`docs/CACHING.md`** sets the policy this change follows: TileJSON is the document a redeploy reaches clients through, so it is never written to the edge cache and carries a short `Cache-Control` (`max-age=300, stale-while-revalidate=3600`).

## Goals / Non-Goals

**Goals:**
- Serve styles, the coverage file and sprites from the worker, so `maps.tweed.nz` can move to the worker without breaking the style, and the bucket needn't be public.
- Never let an asset route reach anything else in the bucket.
- Keep every existing tile and TileJSON URL's meaning.

**Non-Goals:**
- Generating or uploading the coverage file or sprite. `regional-terrain` creates them.
- Glyphs. Styles keep loading them from `fonts.openmaptiles.org`.
- Loading assets into the sandbox. The published style names the full-size archives on `maps.tweed.nz`, which the sandbox doesn't serve; `regional-terrain` adds a test style that does.
- Moving `maps.tweed.nz` to the worker. That's the dashboard procedure in `worker/README.md`, which this change unblocks.

## Decisions

### 1. Three fixed path shapes, mirrored as R2 keys

| Path | R2 key | Type |
|---|---|---|
| `/styles/{name}.json` | `styles/{name}.json` | `application/json; charset=utf-8` |
| `/coverage.geojson` | `coverage.geojson` | `application/geo+json` |
| `/sprites/{name}{@2x}.json` / `.png` | `sprites/{name}{@2x}.{json,png}` | JSON / `image/png` |

The key is the path without its leading slash, so what's uploaded where is obvious. `{name}` follows the archive-name rule (`[A-Za-z0-9][A-Za-z0-9._-]*`, no `..`). The sprite shape is MapLibre's: a style declares `"sprite": "{host}/sprites/squiggly"`, and MapLibre appends `.json`, `.png` and their `@2x` forms.

None of these can collide with existing routes. `/styles/x.json` has two segments, while TileJSON is a single segment ending in `.json`. `.geojson` doesn't end in `.json` after a dot. Tiles need three or four segments of numbers. So route order doesn't matter, although the router checks assets first for readability.

Alternatives considered:
- **Serve any bucket object under a prefix such as `/assets/*`.** Rejected: a typo or a stray upload becomes publicly servable, and the archive-only bucket's contents would need policing.
- **Keep the style at the bucket root and special-case it.** Rejected: it collides with TileJSON by shape, so every new top-level file would need another exception.
- **An allowlist in `wrangler.toml`.** Rejected for now: the three shapes are code that tests can pin down, and there's nothing per-environment about them.

### 2. Assets follow TileJSON's cache policy, not tiles'

Every asset gets `Cache-Control: public, max-age=300, stale-while-revalidate=3600`, the R2 ETag as its HTTP ETag, and a 304 for a matching `If-None-Match`. Assets are **not** written to the edge cache, exactly like TileJSON. A style, coverage file or sprite changes only when someone republishes it, and has to reach clients within minutes.

The cost is one R2 read per request that misses the browser cache. These are small objects fetched once per map load, so that's negligible next to tile traffic.

Alternatives considered:
- **Content-addressed asset URLs with immutable caching.** Rejected for now: the style is the entry point clients are configured with, so its URL has to stay fixed. Versioning the sprite and coverage URLs inside a generated style is possible later, in `regional-terrain`, if read volume ever matters.
- **Edge-cache assets for five minutes.** Rejected: on top of the browser lifetime, an upload could take up to ten minutes per PoP to appear, for no real saving.

### 3. A small asset service beside `ArchiveStore`

A new `AssetService` reads a whole object through `ObjectStore` and returns its bytes and ETag, or nothing. `ObjectStore.get`'s `range` becomes optional: `R2Bucket.get(key)` without a range already returns the whole object, and `FakeObjectStore` learns to do the same. `ArchiveStore` is left alone; its memoised ETags and pmtiles caches are for archives.

The handler gets an `asset` route kind, carrying the R2 key and content type, and a `handleAsset` that builds the response from `baseHeaders`, the cache policy and the ETag. The 304 check compares `If-None-Match` with the object's ETag after the read; the objects are small, so a conditional R2 request isn't worth the extra interface.

### 4. The style moves to `styles/` in the bucket

`upload-style.sh` uploads to `styles/squiggly-outdoor.json` and prints the worker URL `{R2_PUBLIC_URL}/styles/squiggly-outdoor.json`. The old root object `squiggly-outdoor.json` stays where it is: `maps.tweed.nz` still serves the bucket directly, and something may load it from there. It goes when `maps.tweed.nz` moves to the worker.

## Risks / Trade-offs

- [A client configured with the old root style URL] → It keeps working while `maps.tweed.nz` serves the bucket. Once the domain moves to the worker, `/squiggly-outdoor.json` becomes a TileJSON 404. Clients must switch to `/styles/squiggly-outdoor.json` as part of the domain move, and `worker/README.md`'s procedure gains that step.
- [Assets are read from R2 on every browser-cache miss] → Small and infrequent; revisit with versioned URLs if R2 read volume on assets ever shows up in the bill.
- [`R2Bucket.get` without a range on a huge object] → Only reachable through the three asset shapes, whose names can't end in `.pmtiles` once the type check requires `.json`, `.geojson` or `.png`.

## Migration Plan

1. Deploy the worker to dev. Existing tile and TileJSON URLs are unchanged.
2. Run `upload-style.sh` with `R2_PUBLIC_URL=https://dev.tweed.nz`, which uploads to `styles/`. Check the style loads from `https://dev.tweed.nz/styles/squiggly-outdoor.json` and renders.
3. Production gets the same worker on its next deploy. The root style object is removed as part of moving `maps.tweed.nz` to the worker.

Rollback: redeploy the previous worker. The `styles/` object is harmless to it.
