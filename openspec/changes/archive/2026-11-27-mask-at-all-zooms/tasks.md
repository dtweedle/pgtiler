# Tasks

Groups 1 and 2 are local. Group 3 publishes to production, which waits for the user's go-ahead. dev.tweed.nz is not touched.

## 1. The mask at every zoom

- [x] 1.1 In `scripts/lib/styles.ts`, draw the mask fill at opacity 0.7 and the edge line at opacity 1 at every zoom, with no `minzoom` and no fade. Update `scripts/lib/styles.test.ts` to match. Verify `npm --prefix scripts test` passes, and the generated production and test styles pass MapLibre's style validator.

  Done 2026-11-26: 103 tests pass, including a new one that the mask layers have no minimum zoom. The production, test and hams styles validate.
- [x] 1.2 Update `docs/REGIONS.md` ("How the style draws it") and anything else that describes the fade. Verify every wikilink resolves.

  Done: REGIONS describes the mask at every zoom and why the fade was dropped, and the glossary's Mask entry matches. The archived inspection reports keep the fade as it was then. Every wikilink resolves.

## 2. Check it locally

- [x] 2.1 Render the generated production style headlessly, with the live base map, at:
  - z1.5 over the world;
  - z3 over Asia and Oceania;
  - z2 across 180°;
  - z8 just outside Australia.

  Verify:
  - the mask is drawn at the same strength at every zoom;
  - the three regions are holes with their edge lines;
  - no line runs down the antimeridian;
  - labels stay above the mask;
  - there are no console errors.

  Done. The generated production style, served locally and reading the live archives, matches every item:
  - world at z1.5, and Asia and Oceania at z3: hatching everywhere but the three holes, each with its dashed edge, and labels above;
  - z2 across 180°: the hatching is continuous, with no line;
  - z8 at the Torres Strait: the mask stops at Australia's 10°S edge.

  No console errors.

## 3. Release (needs the user's go-ahead)

- [x] 3.1 Save the published style to this change's `rollback/`, then publish with `./scripts/upload-style.sh production`. Verify with a headless render of the live style that the mask shows at z2, and that the contours and hillshade at Bir are unchanged.

  Done 2026-11-26, with the user's go-ahead. The previous style is in `rollback/` with how to restore it. Against it, only the two mask layers changed: the sources and the other 58 layers are identical, and the coverage file and sprite are unchanged. In headless renders of the live style:
  - at z2, hatching covers the world except the three holes and their edges;
  - Bir at z12 renders to the same bytes as at the regions release;
  - there are no console errors.

## Workflow follow-up

- Archive the change after the release.
