## Context

Adding a region is meant to be a config edit plus a build (`docs/REGIONS.md`, "Adding a region"). These are the first regions added that way, and the first outside Australia. `global-basemap` puts a base map under them; it must be live before they are, since terrain never shows without a base map underneath.

## Goals / Non-Goals

**Goals:**
- Terrain, hillshade and contours for New Zealand and the main Himalaya–Karakoram range, Bir included, published on maps.tweed.nz.
- Measure what steep terrain does to contour archives, since the Himalaya is the first real test.

**Non-Goals:**
- Changes to the pipeline or the worker. If a build exposes a problem, it's fixed as a separate change.
- 3D terrain, which still waits for global coverage.
- dev.tweed.nz, which isn't deployed until clients have moved.

## Decisions

### 1. The rectangles

**`new-zealand`:** one box, `[166, -48, 179, -34]`. Mainland New Zealand and Stewart Island fit in it, and much of it is sea, which encodes as 0 m like any ocean. The Chathams (176°W) are left out: they'd need a second rectangle across the antimeridian, which is untested (`docs/REGIONS.md`).

**`himalaya-karakoram`:** the draft's five rectangles plus one cell:

```yaml
rectangles:
  - [73, 34, 78, 37]   # R1 Karakoram: K2, Nanga Parbat, Hunza, Gilgit, Skardu, Leh
  - [74, 31, 79, 34]   # R2 western Himalaya: Bir, Dharamshala, Manali, Kashmir, Spiti
  - [78, 29, 81, 32]   # R3 Garhwal and Kumaon: Nanda Devi
  - [80, 27, 89, 30]   # R4 Nepal and Sikkim: Pokhara, Kathmandu, Everest
  - [89, 26, 96, 30]   # R5 Bhutan and Arunachal: Namcha Barwa
  - [88, 26, 89, 27]   # Darjeeling (27.04°N) sits on R4's southern edge
```

R2 and R3 overlap at one cell, R3 and R4 at another, so there are 93 tiles. The outer box is 73–96°E, 26–37°N: 253 cells. The user chose to keep R5 out to 96°E and to add the Darjeeling cell (2026-11-26). The regions were drawn to capture the main range and the paragliding areas around Bir rather than the ranges' full extent. Missing some terrain at the edges is acceptable; showing terrain where there's no base map isn't.

### 2. Spot heights

Well-known summits, which the terrain check decodes and compares within 100 m:

| Region | Summit | Lat, lon | Height |
|---|---|---|---|
| new-zealand | Aoraki / Mount Cook | -43.5950, 170.1418 | 3724 |
| new-zealand | Mount Ruapehu | -39.2817, 175.5685 | 2797 |
| new-zealand | Mount Taranaki | -39.2968, 174.0634 | 2518 |
| himalaya-karakoram | K2 | 35.8825, 76.5133 | 8611 |
| himalaya-karakoram | Nanga Parbat | 35.2375, 74.5892 | 8126 |
| himalaya-karakoram | Nanda Devi | 30.3757, 79.9707 | 7816 |
| himalaya-karakoram | Mount Everest | 27.9881, 86.9250 | 8849 |
| himalaya-karakoram | Kangchenjunga | 27.7025, 88.1475 | 8586 |
| himalaya-karakoram | Namcha Barwa | 29.6308, 95.0550 | 7782 |

New Zealand gets one sea point in the Tasman Sea, -40.0, 168.0. The Himalaya has no sea.

Copernicus is a surface model filled from other sources where radar couldn't see, and the highest peaks are where that happens. A summit more than 100 m out is a reason to look at that tile, not proof the build is wrong. Any such reading is recorded with the build.

### 3. Contours: 20 m, faded by the style

The user chose to keep the 20 m interval everywhere (2026-11-26), and to fade the minor lines out at lower zooms rather than drop them at build time. Today `contours-line` fades all lines in together between z9 and z11. It becomes:

```json
"line-opacity": ["interpolate", ["linear"], ["zoom"],
  9, 0,
  10, ["case", ["==", ["%", ["get", "elevation"], 100], 0], 0.6, 0],
  11, ["case", ["==", ["%", ["get", "elevation"], 100], 0], 0.6, 0],
  12, 0.6]
```

So index lines fade in from z9 to z10, and minor lines from z11 to z12. Line widths stay as they are (index 1.2 px, minor 0.5 px), and so do the labels (index lines only, from z12).

Alternatives considered:
- **A coarser interval in steep regions.** Rejected for now by the user.
- **Minimum zooms set per line at build time,** which would shrink the low-zoom tiles. Deferred: the style fade decides what's drawn, and the builds here measure whether tile sizes make it necessary.

The archives still carry every 20 m line from z8, so z8–10 Himalayan tiles will be large. The builds record tile sizes, using the Bir and Everest tiles as references. If they're too big to serve or render well, build-time zoom limits become the follow-up.

### 4. Build, check and inspect before release

Each region is built with the existing scripts, `--region <id>`:
1. download its DEM tiles;
2. build its terrain;
3. check it with `check-terrain.ts`;
4. build its contours.

Then both are looked at locally through Martin and the preview: the regions with their mask holes, the edges where terrain meets mask, Bir, Everest and Queenstown. The views are saved as an inspection report in this change, as the reference for future rebuilds.

### 5. Release

The same steps as before, after the global base map is live:
1. upload with `upload-tiles.sh production`, which adds the four new archives;
2. deploy the production worker, whose allowlist gains them;
3. save the published style, then publish the new one: two more terrain and contour sources, two more holes in the mask, the contour fade.

Steps 2 and 3 each wait for the user's go-ahead; dev.tweed.nz isn't deployed.

## Risks / Trade-offs

- [Himalayan contour tiles are very large at z8–10] → Measured on the build. The style already hides minor lines there; build-time zoom limits are the follow-up if tiles are too big to serve or render.
- [Contour tracing and tippecanoe over 93 steep tiles take a long time] → Run overnight. Traced tiles are cached, so a failure resumes rather than restarts.
- [Copernicus voids at the highest peaks] → The spot-height check flags them; they're reviewed, not treated as build failures.
- [New Zealand's box is mostly sea] → Zero cells cost about 0.68 of a data cell to encode and almost nothing to store. Accepted, as for Australia.
- [The style gains six more sources] → Two TileJSON fetches per region at load, well within what the design allows before worker composition is needed.

## Migration Plan

1. Build, check and inspect both regions locally.
2. Upload, deploy the production worker, publish the style.

Rollback: republish the saved style. The new archives can stay in the bucket unused.
