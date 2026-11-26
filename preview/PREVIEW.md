# preview/

The MapLibre GL JS preview page for visually inspecting tile sources served by Martin or by the tile worker.

## Files

- `index.html` — main preview page with sidebar controls for toggling basemaps, styled maps, and raw tile layers
- `outdoor-style.json` — standalone Squiggly Outdoor map style (OpenMapTiles schema), editable in [Maputnik](https://maputnik.github.io/)

## Running

```bash
./scripts/preview.sh        # starts on http://localhost:8080
```

Or manually:

```bash
python3 -m http.server 8080 --directory preview
```

A local HTTP server is needed to avoid CORS issues when fetching from Martin on `localhost:3000`.

## How it works

The sidebar has radio-button groups. Besides a few fixed options, they're built from whatever Martin and the worker serve:

- **Maps** — basemap: None, Street (OpenFreeMap), Satellite (ESRI), Topo (OpenTopoMap), then each base archive
- **Contours** — none, then each contour archive (one per region)
- **Hillshade** — none, each terrain archive (one per region), ESRI
- **Terrain** — 3D extrusion: none, then each terrain archive
- **Stylesheets** — `squiggly-outdoor` and `hams-outdoor`: with a worker, the styles it serves, generated for its regions with the "no map here" mask; without one, the templates in `styles/` as-is

The Martin options come from Martin's `/catalog` on `localhost:3000` and each archive's TileJSON, so every region's archives appear once they're in `tiles/` and Martin has restarted. The *Tile catalog* link opens that catalog.

If `R2_PUBLIC_URL` is set, the page also reads that tile worker's index (`GET /`) and each archive's TileJSON, and adds an option marked `(worker)` per archive. Both sources are grouped the same way:

| TileJSON | Appears under |
|---|---|
| vector tiles with a `contours` layer | Contours |
| other vector tiles | Maps, drawn with the embedded outdoor style |
| raster tiles (terrarium terrain) | Hillshade and Terrain |

So a new archive or region shows up without editing the page. If Martin's catalog or the worker's index can't be fetched, its sections say *unreachable* and the rest of the sidebar still works.

With a worker, the page opens on the worker's own base archive instead of OpenFreeMap, so nothing is requested from a third-party base map. It's `squiggly.v1.base-global` in production, `squiggly.v1.base-test` in the sandbox and on dev, and the old Australia-only `squiggly.v1.base` only if neither is served. Without a worker, it opens on OpenFreeMap.

`preview.sh` writes `config.js` from `.env` on startup, and an exported value takes precedence, so you can target dev without editing `.env`:

```bash
R2_PUBLIC_URL=https://dev.tweed.nz ./scripts/preview.sh
R2_PUBLIC_URL=https://maps.tweed.nz ./scripts/preview.sh   # production, read-only
```

`./scripts/sandbox.sh` points it at a local worker serving the test regions and their generated style; see `docs/DEVELOPING.md`.

> **Without a worker, the Stylesheets options show production.** The templates'
> sources point at `https://maps.tweed.nz`, the production worker, so they draw
> production's archives rather than a local build.

## Styling

The Squiggly Outdoor style is embedded in `index.html`, inspired by MapTiler Outdoor and written for the OpenMapTiles schema. `outdoor-style.json` is a standalone copy for editing in [Maputnik](https://maputnik.github.io/). Font glyphs come from `fonts.openmaptiles.org` (Open Sans Regular, Bold and Italic). The production style templates live in `styles/`; `scripts/upload-style.sh` publishes the style generated from them.
