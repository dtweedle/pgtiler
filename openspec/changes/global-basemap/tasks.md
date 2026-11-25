# Tasks

Groups 1–3 change only the repo and local files. Group 4 uploads to the production bucket, which serves nothing until group 5. Each task in group 5 waits for the user's go-ahead; dev.tweed.nz is never deployed.

## 1. Name the global archive in the tooling

- [x] 1.1 In `scripts/lib/regions.ts`, add `squiggly.v1.base-global`:
  - the production upload (`publishedArchives`) sends it instead of `squiggly.v1.base`;
  - the allowlist names it alongside `squiggly.v1.base-test`.

  Add `squiggly.v1.base` to `regions.yaml`'s `still_served`. Verify with `npm --prefix scripts test`, the updated cases showing `archives production` lists `squiggly.v1.base-global` and the allowlist keeps `squiggly.v1.base`.
- [x] 1.2 In `scripts/lib/styles.ts`, make the production set's base source `squiggly.v1.base-global`; dev and test keep `squiggly.v1.base-test`. Verify with `npm --prefix scripts test` (the production sources case), and MapLibre's style validator on the generated production style.
- [x] 1.3 Update the docs:
  - `docs/REGIONS.md`: the archives, and `still_served`;
  - `docs/SERVING.md`: how a style consumes the base map;
  - `scripts/SCRIPTS.md`;
  - `CLAUDE.md`'s tile sources.

  Verify every wikilink resolves.

## 2. The planet build in `generate-osm-tiles.sh`

- [x] 2.1 Without `--test`, make `generate-osm-tiles.sh` build the global base map as design decisions 2–5 describe:
  - check for Java 25 or later and enough free disk (250 GB, plus 100 GB if the planet must be downloaded);
  - fetch the pinned Planetiler jar into `datasets/sources/planetiler/` and verify its SHA-256;
  - download the planet if it's missing;
  - run Planetiler natively with the measured settings, under a watchdog that stops it below 20 GB free;
  - name the result with `pmtiles edit`;
  - move it into `tiles/squiggly.v1.base-global.pmtiles` only on success.

  `--test` is unchanged. `OSM_PBF` overrides the input, for testing. Verify by running the native path with `OSM_PBF=datasets/sources/australia.osm.pbf` and a scratch output name: the jar is fetched and checked, the build completes, the metadata name is set, and the archive lands in `tiles/` only at the end. Also verify the resource check refuses when the threshold is raised above the free disk, and a corrupted jar is refused. Delete the scratch outputs afterwards.
- [x] 2.2 Update the docs:
  - `docs/GENERATION.md`: pipeline 1, the source data, regeneration cost and the measured trial;
  - `docs/DEVELOPING.md`: pre-flight for a planet build;
  - the README's prerequisites (Java 25) and disk figures.

  Verify every documented command runs as written, apart from the 4-hour build itself.

## 3. The first global archive

- [x] 3.1 Name the 2026-11-25 trial build, already at `tiles/squiggly.v1.base-global.pmtiles`, as the script would: set its metadata name with `pmtiles edit`. Verify:
  - `pmtiles show` reports the name, world bounds, z0–14 and the OpenStreetMap attribution;
  - a sample of tiles across the world is byte-identical before and after;
  - Martin serves it.
- [x] 3.2 Check it before it leaves the Mac. Render it through the preview at Bir, Queenstown, London, the Victorian Alps and the whole world, and compare tile sizes around Bright with `squiggly.v1.base`. Verify every view draws its expected features, and the Australian tiles are within a few percent of the old ones.

## 4. Upload

- [x] 4.1 Run `./scripts/upload-tiles.sh production --dry-run`, then for real. Verify:
  - only `squiggly.v1.base-global` is sent (about 85 GB, about 1,300 parts of 64 MB);
  - the bucket's other objects and their version codes are unchanged;
  - maps.tweed.nz doesn't serve it yet.

## 5. Release (each task needs the user's go-ahead)

- [x] 5.1 Deploy the production worker with the generated allowlist, after recording its current version for rollback. Verify:
  - `squiggly.v1.base-global`'s TileJSON answers on maps.tweed.nz with its name and world bounds;
  - the other archives' TileJSON and sampled tiles are identical to before;
  - dev.tweed.nz is unchanged.

  Done 2026-11-26: version `0d7848ab` (kept for rollback) replaced by `0b548b6c`, the same code with `squiggly.v1.base-global` added to the allowlist. Its TileJSON gives the name, bounds -180,-90,180,90 and z0–14, and its tiles answer at z0–14. The other five archives' TileJSON and sampled Bright tiles at z5, z8, z10 and z12 hash the same as before, and so does everything dev.tweed.nz serves.
- [x] 5.2 Save the published style to the change's `rollback/`, then publish with `./scripts/upload-style.sh production`. Verify:
  - the published style's base source is `squiggly.v1.base-global`;
  - a headless render of the live style draws the base map at Bir and Queenstown, masked, and in Victoria with hillshade and contours.

  Done 2026-11-26: the published style and coverage file are in `rollback/`, with how to restore them and the previous worker. The only difference in the new style is the base source's URL; the coverage file and sprite are unchanged. Headless renders of the live style show the base map at Bir (z11) and Queenstown (z10) under the hatching, hillshade over Victoria (z9) and contours at Mount Buffalo (z12), with no console errors or failed requests.

## Workflow follow-up

- Archive the change after the release.
- `squiggly.v1.base` is retired with the other pre-regions names, when the user has moved the clients that read them.
- Rebuild every few months: `caffeinate -is ./scripts/generate-osm-tiles.sh` overnight, after deleting `datasets/sources/planet.osm.pbf` for fresh data, then repeat groups 3–5 (naming is then done by the script).
