import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type GeoTransform, alignedExtent } from "./grid.ts";

const ARCSEC = 1 / 3600;
const HALF = ARCSEC / 2;

/** A Copernicus GLO-30 VRT whose first tile has its south-west corner at (lon, lat). */
const copernicus = (westTile: number, northTile: number): GeoTransform =>
  [westTile - HALF, ARCSEC, 0, northTile + HALF, 0, -ARCSEC];

const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} should be ${expected}`);

describe("alignedExtent", () => {
  it("puts test-bright's box exactly on the DEM tiles' own edges", () => {
    const e = alignedExtent([146, -38, 147, -36], copernicus(146, -36));
    close(e.west, 146 - HALF);
    close(e.east, 147 - HALF);
    close(e.north, -36 + HALF);
    close(e.south, -38 + HALF);
    assert.equal(Math.round((e.east - e.west) / e.xres), 3600);
    assert.equal(Math.round((e.north - e.south) / e.yres), 7200);
  });

  it("extends the grid past the tiles on disk, for cells that are open ocean", () => {
    // australia's westmost tile on disk starts at 113°E; the box starts at 112°E.
    const e = alignedExtent([112, -44, 154, -10], copernicus(113, -10));
    close(e.west, 112 - HALF);
    close(e.east, 154 - HALF);
    close(e.south, -44 + HALF);
    close(e.north, -10 + HALF);
  });

  it("keeps edges that already sit on a grid line", () => {
    const e = alignedExtent([10, 0, 11, 1], [10, 0.25, 0, 1, 0, -0.25]);
    assert.deepEqual([e.west, e.south, e.east, e.north], [10, 0, 11, 1]);
  });

  it("refuses a rotated raster", () => {
    assert.throws(() => alignedExtent([0, 0, 1, 1], [0, 1, 0.1, 1, 0, -1]), /rotated/);
  });
});
