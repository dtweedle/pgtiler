/**
 * Snapping a region's box onto a raster's pixel grid.
 *
 * The terrain merge (gdalwarp) writes the region's outer box, so cells outside
 * its rectangles and open ocean are filled with 0 m and the archive's bounds
 * are the box. If the box didn't fall on the DEM's own pixel grid, gdalwarp
 * would resample every pixel. Copernicus tiles are offset half a pixel: the
 * tile for 146–147°E, 37–36°S actually spans 145.999861–146.999861°E and
 * 36.999861–35.999861°S. So each edge moves to the grid line a DEM tile's own
 * edge would sit on, and the output pixels are the input pixels, copied.
 */

import type { Rectangle } from "./regions.ts";

/** A GDAL geotransform: [originX, pixelWidth, rotation, originY, rotation, -pixelHeight]. */
export type GeoTransform = [number, number, number, number, number, number];

export interface Extent {
  west: number;
  south: number;
  east: number;
  north: number;
  /** Pixel size in degrees, for gdalwarp -tr. */
  xres: number;
  yres: number;
}

/** Tolerance for floating-point error when an edge lands exactly on a grid line. */
const EPSILON = 1e-6;

export function alignedExtent([west, south, east, north]: Rectangle, gt: GeoTransform): Extent {
  const [x0, xres, rotX, y0, rotY, negYres] = gt;
  if (rotX !== 0 || rotY !== 0) throw new Error("the raster is rotated; expected a north-up grid");
  const yres = -negYres;
  if (!(xres > 0 && yres > 0)) throw new Error(`unexpected pixel size ${xres} × ${negYres}`);

  // Grid lines in x run east from x0; in y, south from y0. Each edge moves to
  // the line at or just before it in that direction, which is where a DEM
  // tile's own edge sits.
  const snapX = (x: number) => x0 + Math.floor((x - x0) / xres + EPSILON) * xres;
  const snapY = (y: number) => y0 - Math.floor((y0 - y) / yres + EPSILON) * yres;
  return { west: snapX(west), south: snapY(south), east: snapX(east), north: snapY(north), xres, yres };
}
