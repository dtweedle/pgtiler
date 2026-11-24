// The extent the terrain merge writes for a region: its outer box, snapped
// onto the DEM's pixel grid so gdalwarp copies pixels rather than resampling.
// Called by generate-terrain-tiles.sh.
//
// Usage:
//   gdalinfo -json <region>-terrain.vrt | node scripts/terrain-extent.ts --region <id>
//
// Prints one line, the values for gdalwarp -te and -tr:
//   west south east north xres yres
// See lib/grid.ts.

import { readFileSync } from "node:fs";
import { alignedExtent, type GeoTransform } from "./lib/grid.ts";
import { ConfigError, SelectionError, loadConfig, outerBox, parseSelection, selectRegions } from "./lib/regions.ts";

try {
  const { selection, rest } = parseSelection(process.argv.slice(2));
  if (selection.region === undefined || rest.length > 0) {
    process.stderr.write("usage: gdalinfo -json <vrt> | node scripts/terrain-extent.ts --region <id>\n");
    process.exit(2);
  }
  const box = outerBox(selectRegions(loadConfig(), selection));
  const info = JSON.parse(readFileSync(0, "utf8")) as { geoTransform?: GeoTransform };
  if (!Array.isArray(info.geoTransform)) throw new Error("gdalinfo output has no geoTransform");
  const e = alignedExtent(box, info.geoTransform);
  process.stdout.write(`${[e.west, e.south, e.east, e.north, e.xres, e.yres].join(" ")}\n`);
} catch (e) {
  if (e instanceof ConfigError || e instanceof SelectionError) {
    process.stderr.write(`Error: ${e.message}\n`);
    process.exit(1);
  }
  throw e;
}
