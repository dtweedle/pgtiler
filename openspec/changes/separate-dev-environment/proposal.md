## Why

Dev (`dev.tweed.nz`) and production read the same R2 bucket. That made sense while the worker only read archives that are identical everywhere, but it no longer holds:
- **Every upload goes straight to production.** `docs/DEVELOPING.md` already warns that an uploaded archive "is live on dev **and** production the moment it lands".
- **Some files now differ by environment.** The published style contains a hostname, so dev and production overwrite each other's `styles/squiggly-outdoor.json`, and soon the coverage file will list different regions in each.

Dev's real job is to show the local sandbox's picture on Cloudflare's actual edge and runtime, which local testing can't reproduce. So it should hold the sandbox's test files, not a copy of production.

## What Changes

- **Dev gets its own bucket, `squiggly-maps-dev`, holding only test data:** the test archives, and a style pointed at `dev.tweed.nz` and at those test archives. It never holds production archives.
- **Production keeps `squiggly-maps-v1` and never receives test data.** **BREAKING** for anything pointed at `dev.tweed.nz`: it stops serving the full-Australia archives and serves only the test areas.
- **Publishing names its environment.** `upload-tiles.sh` and `upload-style.sh` take `dev` or `production`, with no default. `dev` publishes the test archives and the dev style to the dev bucket; `production` publishes the production archives and style to the production bucket.
- **Dev uploads are always multipart**, however small the file, so dev still exercises the multipart ETag form that production archives have and that version codes derive from.
- **`.env` names both buckets and both hosts**, replacing the single `R2_BUCKET`.
- **New worker code can still be run against production's real archives**, read-only, before it's deployed: `deploy-worker.sh --local-remote production` runs the worker locally against the production bucket. Plain `--local-remote` now reads dev's. A new production *archive* is still checked locally before upload, as today.
- There is no promotion step. Dev never holds production data, so nothing is copied between buckets.

## Capabilities

### New Capabilities
- `serving/environments`: what dev and production each hold, that they never share a bucket or a file, how publishing selects one, and how each can be checked before its data goes live.

### Modified Capabilities
- `sandbox`: test outputs are published to dev and only to dev; production uploads still skip them.
- `map-generation/styles`: publishing takes an environment. The dev style points at `dev.tweed.nz` and the test archives, the production style at `maps.tweed.nz` and the production archives, each in its own bucket.

## Impact

- **Cloudflare (outward-facing, each step confirmed when implemented):** a new R2 bucket; the test archives and the dev style uploaded to it; the dev worker redeployed, bound to it. The production bucket and worker are untouched.
- **Config:** `worker/wrangler.toml` (dev's bucket binding and allowlist), `.env.example` and each developer's `.env`.
- **Scripts:** `upload-tiles.sh`, `upload-style.sh`, `deploy-worker.sh` (the `--local-remote` target), and `sandbox.sh`, whose local bucket name follows dev's binding.
- **Docs:** `docs/DEVELOPING.md` ("Upload and verify on dev" becomes publishing test data to dev, and checking production with `--local-remote production`), `docs/CACHING.md` and `worker/README.md` (which explain the shared bucket as deliberate), `CLAUDE.md`, `scripts/SCRIPTS.md`.
- **Other changes:**
  - `worker-static-assets`' task 4.2 (deploy to dev and check the style there) waits for this change, then runs against dev's own bucket. `worker-static-assets` is archived before this change, because this change's `map-generation/styles` delta is written against its version of the publishing requirement.
  - `regional-terrain`'s deltas for publishing and for "test outputs are never published" move to match: its generated test set is built for `dev.tweed.nz` as well as `localhost:8787`.
