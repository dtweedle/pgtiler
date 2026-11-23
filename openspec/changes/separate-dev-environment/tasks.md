# Tasks

## 1. Configuration

- [ ] 1.1 Bind dev to `squiggly-maps-dev` in `worker/wrangler.toml`, leaving production on `squiggly-maps-v1`, and rewrite the file's header comment, which describes the shared bucket as deliberate. Verify with `npx wrangler deploy --env dev --dry-run` and `--env production --dry-run`: the R2 binding each lists is the right bucket. Nothing is uploaded.
- [ ] 1.2 Rewrite `.env.example`:
  - `R2_REMOTE`, `R2_BUCKET_DEV`, `R2_BUCKET_PRODUCTION`, `DEV_URL` and `PRODUCTION_URL`, each with a one-line comment;
  - `R2_PUBLIC_URL` kept only as the preview's target.

  Verify every variable the scripts read is listed, and none they no longer read.

## 2. Publishing per environment

- [ ] 2.1 Add `scripts/environment.sh`, sourced by both upload scripts. It:
  - reads `.env`;
  - takes `dev` or `production` as the first argument;
  - sets that environment's bucket and URL;
  - refuses a missing or unknown environment, an `.env` that only sets the old `R2_BUCKET`, or an unset bucket or URL, naming what's missing and `.env.example`;
  - prints the bucket it's about to write to.

  Verify each failure case exits non-zero before any `rclone` call, using a throwaway `.env` in a temp copy of the scripts.
- [ ] 2.2 Rework `scripts/upload-tiles.sh <env>`:
  - `dev` uploads exactly `tiles/squiggly.v1.*-test.pmtiles`;
  - `production` uploads `squiggly.v1.*.pmtiles` without them;
  - both use `--s3-upload-cutoff 0 --s3-chunk-size 64M`;
  - extra arguments (such as `--dry-run`) pass through to `rclone`;
  - the closing message prints the TileJSON URLs on that environment's host.

  Verify with `--dry-run` against your remote: `dev` lists only the three `-test` archives into `squiggly-maps-dev`, and `production` only the three full ones into `squiggly-maps-v1`.
- [ ] 2.3 Rework `scripts/upload-style.sh <env>`:
  - rewrite the host to `DEV_URL` or `PRODUCTION_URL`;
  - for `dev`, also map each `squiggly.v1.<layer>.json` source to `squiggly.v1.<layer>-test.json`;
  - upload to that environment's bucket at `styles/squiggly-outdoor.json`;
  - pass extra arguments through to `rclone`.

  Verify with `--dry-run`: the dev rewrite references only `https://dev.tweed.nz/squiggly.v1.*-test.json`, and the production one only `https://maps.tweed.nz/squiggly.v1.*.json`.
- [ ] 2.4 Update `scripts/SCRIPTS.md`'s rows for both upload scripts, and `CLAUDE.md`'s common commands, to show the environment argument. Verify the documented commands match the scripts' usage text.

## 3. Local tooling

- [ ] 3.1 Change `scripts/sandbox.sh`'s local bucket to `squiggly-maps-dev`, matching dev's binding. Verify `./scripts/sandbox.sh` starts, and its index check passes with the three test archives.
- [ ] 3.2 Give `scripts/deploy-worker.sh --local-remote` an optional target: `dev` (the default) or `production`, which runs `wrangler dev --env production --remote`. Any further arguments still go to `wrangler dev`. Verify `--local-remote production` serves `http://localhost:8787/` listing the production archives read from `squiggly-maps-v1`. If wrangler refuses because production has no route and `workers_dev = false`, record that and use the fallback from the design: a local config binding the production bucket.
- [ ] 3.3 Update the docs, bumping each note's `updated` date:
  - **`docs/DEVELOPING.md`:**
    - the abstract and the step 7 box in the diagram;
    - "4 · Worker", for the `--local-remote` targets;
    - "7 · Upload and verify on dev", which becomes publishing test data to dev to check the edge, then publishing production archives. Keep the "no staging bucket" warning, narrowed to production archives.
  - **`docs/CACHING.md`:** dev's role, and the open question about dev being unprotected, which now serves only test data.
  - **`worker/README.md`:** the deploy section, the ETag/edge table, and "Local dev".
  - **`CLAUDE.md`:** the production serving paragraph.

  Verify the wikilinks resolve and no doc still says dev and production share a bucket.

## 4. Cutover (each step needs your go-ahead: it changes Cloudflare)

- [ ] 4.1 Create the bucket with `npx wrangler r2 bucket create squiggly-maps-dev`. Verify `npx wrangler r2 bucket list` shows it.
- [ ] 4.2 Add the four variables to your `.env`. Verify `./scripts/upload-tiles.sh dev --dry-run` names `squiggly-maps-dev`.
- [ ] 4.3 Run `./scripts/upload-tiles.sh dev`. Verify `rclone lsf` on the dev bucket shows exactly the three test archives.
- [ ] 4.4 Run `./scripts/deploy-worker.sh dev`. Verify:
  - `https://dev.tweed.nz/` lists exactly the three test archives;
  - each TileJSON's `ETag` header ends in a `-<parts>` suffix;
  - a test tile at Bright returns 200 and then an edge-cache hit.
- [ ] 4.5 Run `./scripts/upload-style.sh dev`. Verify `https://dev.tweed.nz/styles/squiggly-outdoor.json` loads in a browser and renders the test area from dev's test archives.
- [ ] 4.6 Verify production is untouched: `rclone lsf` on `squiggly-maps-v1` shows the same objects as before the cutover, with no `-test` archives and no `styles/` from dev.

## Workflow follow-up

- Commit configuration, scripts and docs together, per `CLAUDE.md`.
- Then finish `worker-static-assets` (its task 4.2 now runs against dev's own bucket) and archive it, then archive this change, in that order (design decision 6).
