## Context

The base map, `squiggly.v1.base`, is built from the Geofabrik Australia extract and covers nothing else. `regional-terrain` made the map global in every other respect: the mask covers the world, and regions outside Australia are blocked only by the base map. There's deliberately no third-party fallback.

Two facts shape this change more than the proposal first assumed:
- **dev.tweed.nz can't change.** Both workers read `squiggly.v1.base` from the same bucket, and dev.tweed.nz is what users' maps load until every client has moved to maps.tweed.nz. Replacing `squiggly.v1.base` would change their map.
- **The planet builds on the development Mac.** A trial on 2026-11-25 measured it:
  - **Setup:** Planetiler 0.10.2, native on Java 25, with a 32 GB heap and compressed temp files, on an M1 Max with 10 cores and 64 GB.
  - **Download:** the 95.9 GB planet in 1 h 13 min.
  - **Build:** 4 h 07 min. Reading took 1 h 42 min (the node pass 8 min, the way and relation pass 1 h 33 min), sorting 7 min, and writing tiles 2 h 16 min.
  - **Disk:** free space fell from 395 GB to 171 GB, so about 224 GB at peak. Planetiler had estimated 431–479 GB.
  - **Output:** 85.1 GB: 276 million tiles, 45.8 million unique, world bounds, z0–14, OSM data as of 2026-11-16.

  It rendered correctly in the preview at Bir, Queenstown, London and the whole world.

## Goals / Non-Goals

**Goals:**
- A global base map of our own, in the same schema, so the published style draws a base map everywhere.
- A rebuild an operator can run on this Mac, unattended, that can't fill the disk or replace a working archive with a broken one.
- Nothing changes for dev.tweed.nz.

**Non-Goals:**
- Continuous or incremental updates. The base map changes slowly; a rebuild every few months is enough.
- Changing the schema, zoom range or style.
- Retiring `squiggly.v1.base`. It joins the other pre-regions names, which the user retires once clients have moved.

## Decisions

### 1. A new archive, `squiggly.v1.base-global`

The global map is uploaded under a new name, and only the published production style switches to it. `squiggly.v1.base` stays as it is, Australia-only, and moves into `regions.yaml`'s `still_served`, so the generated allowlist keeps it.

Alternative considered: **keep the name `squiggly.v1.base`.** That was the proposal's first plan, since styles already read it. Rejected: the bucket is shared, so the upload would change what dev.tweed.nz's users see, before they've moved.

The name follows `squiggly.v1.base-test`: a variant of the base map, with a suffix. The archive's metadata name is set to match after the build, since Planetiler writes "OpenMapTiles" and has no option to change it.

### 2. Built on the development Mac, with Planetiler running natively

Planetiler runs as a pinned release jar on the host's Java 25, not in Docker. Docker Desktop's VM has 8 GB of memory, and the read phase needs a 28 GB heap; native Java gets all 10 cores and 64 GB. Test builds stay in Docker, as today, where an 882 MB extract fits easily.

Settings, as measured:
- `-Xmx32g`. Planetiler asked for 28 GB of heap in the read phase; 32 GB leaves the rest of the RAM for the memory-mapped node cache.
- `--compress_temp`, to cut temporary disk.
- The default memory-mapped storage and sparse-array node map.
- The temp directory `datasets/tmp/planetiler/`, which Planetiler empties, so it must stay its own directory.
- The z13 building merge stays on, as in today's base map.

The jar is downloaded on first use to `datasets/sources/planetiler/` and checked against the release's published SHA-256; a mismatch is fatal.

Alternatives considered:
- **A rented machine** (16–64 vCPUs, 128 GB, 1 TB NVMe). The proposal's first plan, estimated at 1–2 hours. Not needed: the Mac does it in about 4 hours, unattended, at no cost. It stays the fallback if the planet outgrows the Mac.
- **Docker with its VM memory raised to about 48 GB.** It needs a manual Docker Desktop setting, and bind-mount I/O for 200+ GB of temp files is untested. The native run is measured.

### 3. The planet comes from the AWS open-data copy, downloaded by Planetiler

`--area=planet --download --only_download`, with 10 threads and 1 GB chunks, writes `datasets/sources/planet.osm.pbf`. If the file is already there it's used as is. Deleting it fetches a fresh planet on the next build. It's the default source of Planetiler's planet guide, and it took 1 h 13 min here.

### 4. A resource check before the build, and a disk watchdog during it

Planetiler only warns when its estimates exceed what's available. Its estimates were about twice the measured peak, so they can't be the gate. Instead:
- **Before:** Java 25 or later, and at least 250 GB of free disk: the measured peak of 224 GB plus a margin. Add 100 GB when the planet still has to be downloaded.
- **During:** the build is stopped if free disk falls below 20 GB.

### 5. Staged, named, then moved into `tiles/`

Planetiler writes to `datasets/tmp/base-global/`. When it succeeds, `pmtiles edit` sets the metadata name; that rewrites the file, needing another 85 GB briefly, but by then the temp files are gone. Only then is the archive moved into `tiles/`. A failed or stopped build leaves the archive in `tiles/` untouched, as the terrain pipeline does.

### 6. Publishing

- **Upload:** `upload-tiles.sh production` sends `squiggly.v1.base-global` instead of `squiggly.v1.base`, which is frozen. About 85 GB, roughly 40 minutes at today's 39 MiB/s, in about 1,300 parts of 64 MB.
- **Allowlist:** the production worker's generated list gains `squiggly.v1.base-global` and keeps `squiggly.v1.base` through `still_served`.
- **Style:** the production set's base source becomes `squiggly.v1.base-global`; dev and test keep `squiggly.v1.base-test`.

The order is the one `regional-terrain` used: upload, deploy the production worker, save the currently published style as the rollback, then publish. Each step after the upload waits for the user's go-ahead. dev.tweed.nz isn't deployed.

The first release uploads the trial build from 2026-11-25. It was built with exactly these settings, by hand, before the script existed. It's named and staged by hand the same way the script will do it.

## Risks / Trade-offs

- [The planet grows, about 10% a year] → In a few years it may outgrow 64 GB of RAM or the free disk. The resource check says so before a build starts, and a rented machine is the fallback.
- [A bad base map is cached `immutable` for a year] → Check it before uploading: render it locally through Martin at a few places worldwide, and compare tile sizes in Australia against `squiggly.v1.base`. Rolling back means republishing the saved style, which reads `squiggly.v1.base`; a bad `squiggly.v1.base-global` is fixed by uploading a corrected one, which moves its tiles to new URLs.
- [About 85 GB more on R2] → About $1.30 a month at R2's standard storage rate. `squiggly.v1.base` goes when the pre-regions names are retired.
- [A rebuild ties up the Mac for about 5.5 hours, including the download] → Run it overnight under `caffeinate -is`.
- [Two base maps differ in data age] → The global map has newer OSM data (2026-11-16) than `squiggly.v1.base` (March 2026). Only clients still reading the old name see the older data, until they move.

## Migration Plan

1. Upload `squiggly.v1.base-global` to the production bucket. It isn't served until step 2.
2. Deploy the production worker with the generated allowlist.
3. Save the published style, then publish the generated production style, whose base source is now `squiggly.v1.base-global`.

Rollback: republish the saved style; `wrangler rollback` restores the previous worker.
