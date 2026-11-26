# Tile worker

A Cloudflare Worker that serves individual tiles out of the PMTiles archives in R2.

## Why this exists

The archives used to be served straight from the R2 bucket, and MapLibre read
them with HTTP Range requests via `pmtiles://`. That caches badly: Cloudflare's
edge cache is keyed on the URL, not on the requested byte range, so responses
for `squiggly.v1.base.pmtiles` could be served back with bytes that didn't match
the range asked for — and re-uploading an archive left old byte ranges cached
under the same URL.

There was a second problem underneath that one: the archives are 1.3 GB to ~50 GB, and
Cloudflare will not cache an object over 512 MB on Free/Pro/Business plans (5 GB
on Enterprise). They were never eligible for the edge cache at all, so every
Range request went the whole way to R2 — and a Range miss on an oversized object
can be filled by fetching the entire file, which is where the occasional
full-archive response came from.

The worker reads the archive server-side and returns **one response per tile**.
Every tile is a few KB to a few hundred KB (terrain PNGs reach ~600 KB),
comfortably cacheable, with its own cache entry and `ETag`.

## Versioned tile URLs

Tile paths carry a version shortcode — the first 10 characters of the archive's
R2 ETag, which is already a content hash (MD5, or MD5-of-part-MD5s for multipart
uploads). Nothing needs to be tracked at upload time; `upload-tiles.sh` is
unchanged.

This is what makes tiles safely `immutable`. Folding the ETag into the *edge*
cache key alone would still leave browsers serving whatever they cached under a
stable URL until its `max-age` expired. Putting the version in the URL means a
re-upload moves every tile to a new address, and the old ones are simply never
requested again — no purge step.

TileJSON is the indirection point: it has a 5-minute TTL, is re-fetched on each
map load, and hands out the current version. So a redeploy propagates in minutes.

## Routes

| Route | What |
|-------|------|
| `GET /` | JSON index of servable archives |
| `GET /{archive}.json` | TileJSON — hands out the current version (5 min cache) |
| `GET /{archive}/{version}/{z}/{x}/{y}.{ext}` | A single tile, cached `immutable` for a year |
| `GET /{archive}/{z}/{x}/{y}.{ext}` | Unversioned; served, but only 60s cacheable |
| `GET /styles/{name}.json` | A published style (5 min cache, like TileJSON) |
| `GET /coverage.geojson` | The coverage file: the world with a hole per region |
| `GET /sprites/{name}.{json,png}`, `…@2x.{json,png}` | Sprite sheets, as MapLibre requests them for `"sprite": "{host}/sprites/{name}"` |

`{archive}` is the object name without `.pmtiles` — e.g. `squiggly.v1.base`.

The three asset routes read the whole R2 object at the same key (`styles/…`,
`coverage.geojson`, `sprites/…`) and nothing else in the bucket: only those path
shapes, names limited to letters, digits, `.`, `_` and `-`, and never a
`.pmtiles`. They're cached like TileJSON, not like tiles: `max-age=300`,
revalidated by ETag (`304`), and never written to the edge cache, because a
republished style or coverage file has to reach clients within minutes. A missing
asset is a `404` with `no-store`, so uploading it takes effect at once.
`{ext}` must match the archive's tile type: `.mvt` for vector, `.png` for the
terrain DEM. Tile bytes are served **uncompressed** — see Compression below. A tile that isn't in the archive returns `204`, which is cached too.

A request at a *superseded* version is answered from the current archive rather
than 404'd — a client whose map is already open keeps working through a redeploy
instead of showing holes — but gets the short TTL, since that URL no longer
describes the bytes it returns.

## Cache layers

| Layer | Scope | Governed by | Holds |
|-------|-------|-------------|-------|
| Browser | per user | `Cache-Control` on the response | tiles, TileJSON |
| `caches.default` | **per Cloudflare colo** | `Cache-Control` on the response passed to `cache.put` | tiles only |
| `pmtilesCache` | per isolate | LRU, 200 entries | archive header + directory pages |
| `archiveEtags` | per isolate | `ARCHIVE_TTL_SECONDS` | current ETag per archive |

Two things follow that aren't obvious:

**The Cache API is per-datacenter.** A tile warmed in Sydney is a miss in Perth.
R2 read volume scales with (unique tiles × PoPs seeing traffic), not unique
tiles. Fine for AU-centric traffic; worth knowing before assuming one global cache.

**`archiveEtags` memoisation can lag a re-upload by up to `ARCHIVE_TTL_SECONDS`.**
During that window an isolate believes a superseded ETag is current, while
pmtiles — whose reads are `onlyIf`-guarded and which retries on `EtagMismatch` —
transparently serves bytes from the *new* archive. Cache lifetime is therefore
decided from `R2Source.lastEtag`, the ETag that actually produced the bytes,
never from the memoised value. Getting this wrong stamps `immutable` on new bytes
under an old version's URL and pins the mismatch for a year.

TileJSON is deliberately **not** written to `caches.default`: it is the mechanism
by which a redeploy propagates, so it should stay as close to R2 as possible.
Adding a Cloudflare Cache Rule that catches `/*.json` on this route would
undermine that — the worker's own `Cache-Control` is the only thing that should
govern its lifetime.

## Layout

```
src/
  index.ts              entry point — wires dependencies, nothing else
  handler.ts            routing and HTTP encoding, takes its deps as arguments
  router.ts             path parsing (pure)
  config.ts             wrangler [vars] → typed Config, archive allowlist
  types.ts              shared types + the interfaces services are injected with
  services/
    archive-store.ts    R2 access, ETag memoisation, pmtiles directory cache
    tile-service.ts     tile + TileJSON logic, returns plain results
    tile-cache.ts       edge cache behind an interface (Edge/Memory/Null impls)
  utils/                version, compression, tile-format, http
  test-support/         fakes: object store, clock, archive loader
```

Three deliberate seams make this testable without a running worker:

- **Services take an `ObjectStore`, not an `R2Bucket`.** The interface in
  `types.ts` is the handful of methods actually used; `R2Bucket` satisfies it
  structurally, and `FakeObjectStore` serves real `.pmtiles` bytes from memory.
- **`TileService` returns results, not `Response`s.** Which bytes, which version,
  whether the URL is content-addressed — all assertable without parsing headers.
  `handler.ts` is the only place that knows about HTTP.
- **Per-isolate state lives on `ArchiveStore` instances, not module globals.**
  ETag memoisation and the pmtiles directory cache can't leak between tests, and
  the clock is injected so expiry is testable without sleeping.

## Testing

```bash
npm test              # vitest, plain Node — no workerd, no R2 emulation
npm run test:watch
npm run typecheck     # worker source and tests, separately
```

Tests run against the real `tiles/squiggly.v1.*-test.pmtiles` archives, so pmtiles
parsing, directory traversal and the `EtagMismatch` retry are genuinely
exercised. Generate them first if missing (`./scripts/generate-osm-tiles.sh
--test` and friends from the repo root).

`typecheck` runs two configs. `tsconfig.json` covers worker source with Workers
types only, so anything unavailable in workerd fails there rather than at deploy
time; `tsconfig.test.json` adds Node types for the tests.

What still needs a real runtime, and is therefore worth a `--remote` pass before
deploying: **multipart ETags**. Local archives are small enough to upload in one
part and get a plain MD5; production archives are multipart and get the
`<hash>-<parts>` form. `versionCode` handles both and is unit-tested on both, but
only `wrangler dev --remote` proves it end to end against R2.

## Deploy

```bash
# from the repo root
./scripts/deploy-worker.sh dev             # deploy to dev.tweed.nz
./scripts/deploy-worker.sh production      # deploy to maps.tweed.nz
./scripts/deploy-worker.sh --local         # run on :8787, local R2 emulation
./scripts/deploy-worker.sh --local-remote  # run on :8787, the real dev bucket, read-only
./scripts/deploy-worker.sh --local-remote production   # … the real production bucket, read-only
```

First time: `cd worker && npx wrangler login`.

`dev` and `production` run the same code and vars, but each reads its own
bucket and they never share a file:

- **dev** reads `squiggly-maps-dev`, which holds only the test data: the same
  test archives the sandbox serves, and a style pointed at them. It shows
  test changes on the real edge and Workers runtime.
- **production** reads `squiggly-maps-v1`, the real archives. It never
  receives test data.

Publishing names its environment (`upload-tiles.sh dev|production`), and every
upload is multipart, so dev's small test archives carry the same
`<hash>-<parts>` ETags as production's.

Dev is on `dev.tweed.nz`, the development subdomain, with `workers_dev` off
so the worker answers on exactly one hostname. Edge caching works there —
`X-Tile-Cache` goes `miss` then `hit`, with `CF-Cache-Status: HIT` alongside.
Dev doesn't reproduce the production hostname or the real archives. To run new
worker code against production's real archives before deploying it, use
`--local-remote production`.

| | Multipart ETags | Edge caching |
|---|:---:|:---:|
| `--local` | ✗ (single-part MD5) | ✓ |
| `--local-remote` (dev or production bucket) | ✓ | untested (runs on Cloudflare's preview) |
| `dev` (dev.tweed.nz, test data) | ✓ | ✓ |
| `production` | ✓ | ✓ |

**dev.tweed.nz is currently unprotected** — see Open questions in
`docs/CACHING.md`. It serves only the test archives, never production data.

Both deploy targets run `typecheck` and `test` first and abort on failure.

### Custom domains attach but never detach

**Wrangler adds a custom domain when config declares one, and leaves it in place
when config stops declaring it.** Removing `[[env.*.routes]]` from
`wrangler.toml` and redeploying does *not* detach the hostname — the worker
stays reachable there, and nothing in the repo explains why.

This already happened once: a deploy made while dev was briefly configured for
`maps-dev.tweed.nz` left that hostname bound to the dev worker across every
later deploy. Detaching is a dashboard action — Workers & Pages → the worker →
Settings → Domains & Routes — there is no wrangler command for it.

Check the deployed triggers, not just the config, when a hostname surprises you.

### Custom domain

`maps.tweed.nz` was the R2 bucket's public domain until 2026-11-24, when it
moved to the production worker. Steps 1–4 are done; 5 and 6 remain:

1. ✓ `./scripts/upload-style.sh production` — puts the
   style at `styles/squiggly-outdoor.json` in the bucket, where the worker will
   serve it.
2. ✓ `npx wrangler r2 bucket domain remove squiggly-maps-v1 --domain maps.tweed.nz`
   — the bucket no longer has a public domain; the worker reads it through its R2
   binding.
3. ✓ The `[[env.production.routes]]` block in `wrangler.toml` is active.
4. ✓ `./scripts/deploy-worker.sh production` (version `09401734`).
5. Move clients from `dev.tweed.nz` to `maps.tweed.nz` (same API, same archives,
   same version codes). The style is at `/styles/squiggly-outdoor.json`. Since
   2026-11-25 it's the generated per-region style. Since 2026-11-26 it reads
   `squiggly.v1.base-global` and the `australia`, `new-zealand` and
   `himalaya-karakoram` terrain and contour archives (worker version
   `ac494472`). A client with its own style keeps using the old names,
   served while `regions.yaml`'s `still_served` lists them. The old
   bucket-root URL, `/squiggly-outdoor.json`, now parses as TileJSON for an
   archive called `squiggly-outdoor` and 404s. Only once `dev.tweed.nz` has no
   client traffic does dev move to the test bucket.
6. Delete the root `squiggly-outdoor.json` object from the bucket
   (`rclone deletefile r2:squiggly-maps-v1/squiggly-outdoor.json`). It used
   `pmtiles://` sources and is no longer reachable without a public domain.

Rollback: remove the worker's custom domain in the dashboard (Workers → `pgtiler-tiles` →
Domains & Routes) and re-add the bucket's with
`npx wrangler r2 bucket domain add squiggly-maps-v1 --domain maps.tweed.nz --zone-id 5ecbde192cc98e7c2fbb2d6984f3ab31`.

## Local dev

`--local` uses a local R2 emulation, not the real bucket. The easy way to fill
it is `./scripts/sandbox.sh` from the repo root: it resets the emulation, loads
every `tiles/*-test.pmtiles`, starts the worker and opens the preview against it.
`curl http://localhost:8787/` shows what's being served.

`--local` passes `--local-upstream localhost:8787`. Without it, `wrangler dev
--env dev` presents requests as arriving on the dev route (`dev.tweed.nz`), so
TileJSON built from the request origin would send clients to the real dev
worker for tiles. Arguments after `--local` go on to `wrangler dev`.

`--local-remote` skips the seeding and reads a real bucket instead, read-only:
dev's by default, or production's with `--local-remote production`. It's slower,
but it exercises uploaded archives and their multipart ETags, and the production
form is how new worker code meets the real archives before it's deployed.

## Config (`wrangler.toml`)

Vars are defined **per environment** (`[env.dev.vars]`, `[env.production.vars]`)
and are currently identical between the two. Wrangler does not inherit `vars` or
bindings from the top level into named environments, so anything added must be
added to both.

| Var | Default | What |
|-----|---------|------|
| `ALLOWED_ARCHIVES` | generated, not in `wrangler.toml` | Comma-separated allowlist. `deploy-worker.sh` generates it from `regions.yaml` on every deploy and local run and passes it with `--var`: both base maps, every region's terrain and contours, and the `still_served` names. Empty = any `.pmtiles` in the bucket, which is what a bare `wrangler deploy` would get. |
| `CACHE_CONTROL` | `public, max-age=31536000, immutable` | Tiles requested at the current version. |
| `UNVERSIONED_CACHE_CONTROL` | `public, max-age=60, stale-while-revalidate=300` | Tiles requested with no version, or a superseded one. |
| `ARCHIVE_TTL_SECONDS` | `60` | How long an isolate reuses a cached archive ETag before re-checking R2. |
| `CORS_ORIGIN` | `*` | `Access-Control-Allow-Origin`. |

Responses carry `X-Tile-Cache: hit|miss` and `X-Tile-Version` — handy for
confirming the edge cache is doing its job and which archive version answered.

```bash
curl -sD- -o/dev/null https://dev.tweed.nz/squiggly.v1.base/<version>/6/57/38.mvt \
  | grep -iE 'cache-control|x-tile'
```
