## Why

There's no quick way to see the whole chain working locally: build a small area, serve it the way production does, and look at it on a map. The pieces exist but don't join up. The preview reads tiles from Martin, a different server from production. The real worker runs locally (`deploy-worker.sh --local`), but its R2 emulation has to be filled by hand, one archive at a time. And the preview's worker options only use the full-size archive names, so pointed at a local worker holding test archives they show nothing. As regions, the coverage mask and generated styles arrive, the thing to check is more and more the published style itself, and that needs a production-like path to look at.

## What Changes

- **One command brings up the sandbox:** `./scripts/sandbox.sh [--rebuild]`.
  1. Builds the test outputs if they're missing, or always with `--rebuild`. It runs the real pipeline scripts on the small test area. If the test DEM tile isn't on disk, it downloads only that tile, through a new `--test` mode on the DEM download, rather than requiring the full 27 GB download first.
  2. Loads them into the local worker's R2 emulation.
  3. Starts the local worker on `:8787` and the preview pointed at it.

  The generated style, coverage file and sprite don't exist yet. The changes that create them (`regional-terrain`, `worker-static-assets`) add them to what the sandbox loads, so the sandbox then shows the published style with its mask.
- **The preview lists what the worker serves**, from the worker's index (`GET /`), instead of hard-coded options. Test archives appear without any wiring, and so does each new region later.
- **The base map comes from OpenFreeMap**, matching the production plan.
- **The test area:** until `regional-terrain` lands, the sandbox uses today's `--test` archives (the Bright tile). Afterwards it uses the two test regions: a 2×2 block at Bright and a 1×1 tile at Kosciuszko, one tile apart. That gives seams between DEM tiles to inspect and two separate holes in the mask.

Not in scope: watching the download and build as they run, automated or business-case tests, visual regression, real devices, sharing previews. Martin stays in `docker-compose.yml`; the sandbox simply doesn't need it.

## Capabilities

### New Capabilities
<!-- none: the sandbox capability already holds test-mode builds -->

### Modified Capabilities
- `sandbox`: adds the one-command local sandbox (what it builds, what it loads into the local worker, what the preview offers), and a `--test` mode on the DEM download that fetches only the test tile. The test area itself is unchanged here; `regional-terrain` redefines it.

## Impact

- **Scripts:** a new `scripts/sandbox.sh`. It reuses `deploy-worker.sh --local` and the existing generation scripts, and any logic beyond orchestration is TypeScript.
- **Preview:** `preview/index.html` builds its option list from the worker's index; `preview.sh` can target the local worker.
- **Worker:** no change. Local mode already uses the dev environment, whose allowlist includes the test archives. Two production behaviours a local worker can't reproduce stay with `--local-remote` and dev: multipart ETags and the edge cache.
- **Docs:** `docs/DEVELOPING.md` (the sandbox replaces the manual seeding steps in "4 · Worker" and much of "3 · Look at it"), `preview/PREVIEW.md`, `scripts/SCRIPTS.md`.
- **Sequencing:** can land first, on today's test archives. It picks up `regional-terrain`'s test regions and `worker-static-assets`' style, coverage file and sprite as they arrive. `spike-region-assumptions` can use it for its scratch style and mask checks.
