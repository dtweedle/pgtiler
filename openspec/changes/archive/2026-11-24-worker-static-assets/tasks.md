# Tasks

## 1. Whole-object reads

- [x] 1.1 Make `range` optional in `GetOptions` (`worker/src/types.ts`), and have `FakeObjectStore.get` return the whole object when it's absent. Verify: `npm run typecheck` passes, and a new test reads a whole object through the fake and gets its bytes and ETag.

## 2. Serving assets

- [x] 2.1 Add an `asset` route kind to `worker/src/router.ts` carrying the R2 key and content type, for `/styles/{name}.json`, `/coverage.geojson` and `/sprites/{name}{@2x}.{json,png}`, with `{name}` checked like archive names. Verify in `router.test.ts`:
  - each shape parses to the right key and type, including `@2x` sprites;
  - `/styles/x.pmtiles` and names containing `..` are not-found;
  - `/squiggly.v1.base.json` still parses as TileJSON.
- [x] 2.2 Add `worker/src/services/asset-service.ts`: read a whole object through `ObjectStore` and return its bytes and ETag, or null. Verify with a test against `FakeObjectStore`, covering an existing object and a missing one.
- [x] 2.3 Add `handleAsset` to `worker/src/handler.ts`, add the asset service to `Deps`, and wire it in `worker/src/index.ts`. Responses get `baseHeaders`, the extension's content type, `Cache-Control: public, max-age=300, stale-while-revalidate=3600` and the object's ETag; a matching `If-None-Match` gets 304; a missing object gets `errorResponse` 404; nothing is written to the edge cache. Verify in `handler.test.ts`:
  - 200 with content type, cache headers, ETag and CORS;
  - 304 on a matching ETag;
  - 404 with `no-store` for a missing coverage file;
  - the edge cache stays empty after an asset request;
  - storage isn't read for a rejected name.

  `npm run typecheck` and `npm test` pass.
- [x] 2.4 Document the routes and cache policy:
  - the header comment in `worker/src/index.ts`;
  - the route list in `worker/README.md`;
  - `docs/SERVING.md` "URL schemes" and "How a style consumes it" (the style's URL is now `/styles/…`);
  - `docs/CACHING.md` (assets are handled like TileJSON: short lifetime, never written to the edge cache), bumping its `updated` date.

  Verify each statement against the tests from 2.1–2.3.

## 3. Publishing the style

- [x] 3.1 Change `scripts/upload-style.sh` to upload to `styles/squiggly-outdoor.json` and print `{R2_PUBLIC_URL}/styles/squiggly-outdoor.json`. Verify with `bash -n`, and by running its `rclone copyto` line with `--dry-run` against your remote, which should show the `styles/` destination without uploading.
- [x] 3.2 Update `scripts/SCRIPTS.md`'s `upload-style.sh` row, and add two steps to `worker/README.md`'s "Custom domain" procedure: switch clients to `/styles/squiggly-outdoor.json`, then delete the root `squiggly-outdoor.json` object. Verify the procedure reads in order.

## 4. Integration check

- [x] 4.1 Run `./scripts/sandbox.sh`. While it runs:
  - put `styles/squiggly-outdoor.json` and a small PNG at `sprites/test.png` into the local bucket with `wrangler r2 object put … --local`;
  - check through `http://localhost:8787` that both return 200 with the right content types, a repeat with `If-None-Match` returns 304, `/coverage.geojson` returns 404 with `no-store`, and `/squiggly.v1.terrain-test.json` is still TileJSON.
- [x] 4.2 With your go-ahead, since it changes the dev deployment and bucket: deploy with `./scripts/deploy-worker.sh dev`, run `./scripts/upload-style.sh dev` (the environment argument from `separate-dev-environment`, which replaced `R2_PUBLIC_URL` here), and confirm `https://dev.tweed.nz/styles/squiggly-outdoor.json` loads and renders the map in a browser. Existing tile and TileJSON URLs must answer as before. Done 2026-11-24 during `separate-dev-environment`'s cutover: the style serves with TileJSON's cache headers and renders the test area in headless Chrome, and tiles and TileJSON answer 200 with an edge-cache hit on repeat.

## Workflow follow-up

- Commit code, tests and docs together, per `CLAUDE.md`.
- Archive the change once 4.2 is done. That creates `serving/static-assets` and applies the `map-generation/styles` delta.
