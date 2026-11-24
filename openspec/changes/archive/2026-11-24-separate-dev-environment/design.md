## Context

Both workers bind the same bucket (`worker/wrangler.toml`: `[[env.dev.r2_buckets]]` and `[[env.production.r2_buckets]]` both name `squiggly-maps-v1`). `CACHING.md` and `worker/README.md` explain this as deliberate: dev exercised the real archives, including their multipart ETags, and the worker only reads. `upload-tiles.sh` and `upload-style.sh` read one `R2_BUCKET` and one `R2_PUBLIC_URL` from `.env`.

Things that depend on dev's binding:
- **The sandbox:** `deploy-worker.sh --local` runs `wrangler dev --env dev`, and Miniflare names its local bucket after the binding's `bucket_name`. `sandbox.sh` loads archives into a local bucket called `squiggly-maps-v1` for that reason.
- **`--local-remote`:** runs the same config with `--remote`, so it reads whatever bucket dev is bound to.

Upload details:
- **ETags:** `rclone copyto` uses multipart only above `--s3-upload-cutoff`, 200 MiB by default. Files below that get plain MD5 ETags, which would include every test archive.
- **Production archives** are 1.3–52 GB, so they're always multipart.

## Goals / Non-Goals

**Goals:**
- Dev and production share no bucket and no file.
- Dev shows exactly the sandbox's test data, on the real edge, with production's ETag form.
- Publishing can't reach the wrong environment by default.
- New worker code can still be run against production's real archives before it's deployed.

**Non-Goals:**
- Moving `maps.tweed.nz` to the worker. That's still the procedure in `worker/README.md`.
- Generating the dev style from the regions config. Until `regional-terrain`, the dev style is the current style with its archive names mapped to the test archives; after it, `regional-terrain`'s dev set replaces that.
- Per-environment allowlists. Each bucket holds only its own archives, so allowlists listing both sets are harmless. `regional-terrain` generates the allowlist anyway.

## Decisions

### 1. A new dev bucket; production keeps its own

Dev binds a new bucket, `squiggly-maps-dev`. Production keeps `squiggly-maps-v1`, since R2 buckets can't be renamed, and its contents don't change. `sandbox.sh`'s local bucket name follows dev's binding to `squiggly-maps-dev`.

Alternatives considered:
- **Keep sharing and namespace by environment inside one bucket** (`dev/…`, `prod/…`). Rejected: the worker's keys would need a prefix per environment, and one mistaken credential or script still reaches both.
- **No dev at all.** Rejected: it's the only place the edge cache and the Workers runtime run with our data before production. The sandbox can't reproduce that.
- **Dev as a full copy of production** (about 58 GB). Rejected: dev's job is to show the sandbox's picture on the edge. Production's archives are checked with `--local-remote production` instead (decision 5).

### 2. Publishing takes an environment, with no default

`upload-tiles.sh <dev|production>` and `upload-style.sh <dev|production>`. A missing or unknown argument fails before anything is uploaded. Making the target explicit is the point: a default would make the wrong one easy.

| | `dev` | `production` |
|---|---|---|
| Bucket | `R2_BUCKET_DEV` (`squiggly-maps-dev`) | `R2_BUCKET_PRODUCTION` (`squiggly-maps-v1`) |
| Archives | exactly the test archives (`squiggly.v1.*-test.pmtiles`; test regions' archives once `regional-terrain` lands) | `squiggly.v1.*.pmtiles` minus the test archives |
| Style | sources on `DEV_URL`, archive names mapped to their `-test` counterparts | sources on `PRODUCTION_URL`, archive names unchanged |

`.env` gains `R2_BUCKET_DEV`, `R2_BUCKET_PRODUCTION`, `DEV_URL` and `PRODUCTION_URL`. An `.env` with only the old `R2_BUCKET` is refused with a message explaining the split, rather than guessed at. `R2_PUBLIC_URL` stays only as the preview's target (which worker `preview.sh` points at); nothing publishes with it.

### 3. Every upload is multipart

Both environments upload with `--s3-upload-cutoff 0` and 64 MB parts. A 15 MB test archive becomes one part with an ETag like `<hash>-1`, the same form as a 52 GB archive's `<hash>-776`. So dev exercises the version-code path production depends on, and the two environments' archives behave the same way. Production's archives are already above the cutoff, so applying it to production changes nothing there except making the rule uniform.

### 4. The dev style is the published style, pointed at dev's test data

Until `regional-terrain` generates styles, `upload-style.sh dev` takes `styles/squiggly-outdoor.json` and makes two substitutions: the host becomes `DEV_URL`, and each `squiggly.v1.<layer>.json` becomes `squiggly.v1.<layer>-test.json`. So dev renders the sandbox's test area through the published style. That also gives `worker-static-assets`' task 4.2 a style that actually renders on dev.

### 5. `--local-remote` takes a target

`deploy-worker.sh --local-remote` reads the dev bucket, as it always read dev's binding. `--local-remote production` runs `wrangler dev --env production --remote`, the real worker code reading `squiggly-maps-v1`. The worker never writes, so this is read-only by construction. It replaces dev as the way to run new worker code against production's real archives before deploying that code.

It is not a staging area for archives: anything in the production bucket is already live. A new production archive is still checked before upload with the local steps in `docs/DEVELOPING.md` (`check-terrain`, `pmtiles show`, the preview over Martin). The "no staging bucket" warning there stays, narrowed to production archives.

Arguments after the target still pass through to `wrangler dev`. A first extra argument of `dev` or `production` is taken as the target.

### 6. Archive order across changes

1. `separate-dev-environment` is implemented.
2. `worker-static-assets`' task 4.2 runs against dev's own bucket, and `worker-static-assets` is archived. That applies its `map-generation/styles` publishing requirement, which this change's delta is written against.
3. This change is archived.
4. `regional-terrain`, whose `sandbox` and `styles` deltas are written against this change's versions, comes after.

## Risks / Trade-offs

- **[Anything pointed at `dev.tweed.nz` loses the full-Australia archives]** → Intentional. `dev.tweed.nz` now shows the test areas only.
- **[`wrangler dev --env production --remote` may not run while production has no route and `workers_dev = false`]** → Checked in the tasks. If it doesn't, the fallback is a temporary local config binding the production bucket with `--remote`.
- **[Editing `.env` breaks the old variables for anyone else with a copy]** → There's one developer, and the scripts refuse the old form with a message saying what changed.
- **[A forgotten `R2_BUCKET_DEV` value pointing at production]** → The scripts print the bucket they're about to write to before uploading. The two bucket names differ visibly (`-dev` vs `-v1`).

## Migration Plan

Each Cloudflare step is outward-facing and confirmed before it runs:
1. Create the bucket: `npx wrangler r2 bucket create squiggly-maps-dev`.
2. Update `.env` with the four new variables.
3. `./scripts/upload-tiles.sh dev` uploads the test archives (about 125 MB today).
4. `./scripts/deploy-worker.sh dev` redeploys dev bound to the new bucket.
5. `./scripts/upload-style.sh dev` uploads the dev style.
6. Check that `https://dev.tweed.nz/` lists only the test archives, with multipart ETags, and that the style renders the test area.

Production's bucket and worker are untouched throughout.

Rollback: bind dev back to `squiggly-maps-v1` and redeploy. The new bucket can stay or be deleted.
