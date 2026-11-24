// Sanity-check a terrarium terrain MBTiles before converting or uploading it.
//
// Usage:
//   node scripts/check-terrain.ts --region test-bright           datasets/tmp/test-bright-terrain.mbtiles
//   node scripts/check-terrain.ts --region australia --sample 40
//   node scripts/check-terrain.ts FILE.mbtiles                    region taken from the archive's name
//   ... --at -36.4559,148.2636                                    report an extra point (repeatable)
//   ... --spike 150                                               jump that counts as suspicious, metres
//
// Reads the intermediate MBTiles written by generate-terrain-tiles.sh, read-only,
// and reports:
//   1. metadata     name, attribution, bounds (set by the script's metadata step)
//   2. coverage     tile count and lon/lat extent per zoom level
//   3. spot heights the highest decoded point within 1.5 km of each summit the
//                   region lists in regions.yaml, plus its sea points, which
//                   must decode to 0 (the nodata fill)
//   4. spike scan   the largest jump between neighbouring pixels in a sample of
//                   max-zoom tiles. Resampling *encoded* terrarium corrupts
//                   heights at 256 m boundaries; that shows up as jumps of
//                   100+ m between adjacent ~38 m pixels.
//
// Exits 1 if anything is flagged. Needs only node: no GDAL, image libraries or
// Docker. Ported from check-terrain.py, which it replaces.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { type Region, REPO_ROOT, ConfigError, SelectionError, loadConfig, selectRegions } from "./lib/regions.ts";
import { decodeTerrarium, elevationAt, highestNear, maxJump, sample, tileLat, tileLon } from "./lib/terrain.ts";

// node:sqlite still announces that it's experimental, which means nothing to
// someone checking a build. Drop that one warning, then load it.
const emitWarning = process.emitWarning;
process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
  if (String(warning).includes("SQLite is an experimental feature")) return;
  (emitWarning as (...a: unknown[]) => void).call(process, warning, ...rest);
}) as typeof process.emitWarning;
const { DatabaseSync } = await import("node:sqlite");

const SUMMIT_RADIUS_KM = 1.5;
const SUMMIT_TOLERANCE_M = 100;
const SEA_TOLERANCE_M = 5;

const USAGE = "usage: node scripts/check-terrain.ts [FILE.mbtiles] [--region <id>] [--sample N] [--spike M] [--at LAT,LON]...";

function usage(message: string): never {
  process.stderr.write(`Error: ${message}\n${USAGE}\n`);
  process.exit(2);
}

// ── Arguments ─────────────────────────────────────────────────────────────

let file: string | undefined;
let regionId: string | undefined;
let sampleSize = 12;
let spike = 150;
const extra: [string, number, number][] = [];

const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  const value = () => args[++i] ?? usage(`${arg} needs a value`);
  if (arg === "-h" || arg === "--help") {
    process.stdout.write(`${USAGE}\n`);
    process.exit(0);
  } else if (arg === "--region") regionId = value();
  else if (arg === "--sample") sampleSize = Number(value());
  else if (arg === "--spike") spike = Number(value());
  else if (arg === "--at") {
    const spec = value();
    const [lat, lon] = spec.split(",").map(Number);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) usage(`--at takes LAT,LON, not "${spec}"`);
    extra.push([spec, lat, lon]);
  } else if (arg.startsWith("--")) usage(`unknown option ${arg}`);
  else if (file === undefined) file = arg;
  else usage(`unexpected argument ${arg}`);
}
if (!Number.isInteger(sampleSize) || sampleSize < 0) usage("--sample takes a whole number");
if (!Number.isFinite(spike)) usage("--spike takes a number of metres");

let region: Region | undefined;
try {
  const config = loadConfig();
  if (regionId !== undefined) region = selectRegions(config, { region: regionId })[0];
  if (file === undefined) {
    if (region === undefined) usage("give an MBTiles file or --region <id>");
    file = join(REPO_ROOT, "datasets", "tmp", `${region.id}-terrain.mbtiles`);
  }
  if (!existsSync(file)) {
    process.stderr.write(`Error: ${file} doesn't exist. Build it with ./scripts/generate-terrain-tiles.sh${region ? ` --region ${region.id}` : ""}\n`);
    process.exit(1);
  }

  // ── Report ────────────────────────────────────────────────────────────

  const db = new DatabaseSync(file, { readOnly: true });
  const tileQuery = db.prepare("SELECT tile_data FROM tiles WHERE zoom_level = ? AND tile_column = ? AND tile_row = ?");
  // MBTiles rows are TMS: flipped relative to XYZ
  const read = (z: number, x: number, y: number) => {
    const row = tileQuery.get(z, x, 2 ** z - 1 - y) as { tile_data: Uint8Array } | undefined;
    return row ? row.tile_data : null;
  };
  const problems: string[] = [];
  const out = (line = "") => process.stdout.write(`${line}\n`);

  out("\nMetadata");
  const meta = Object.fromEntries(
    (db.prepare("SELECT name, value FROM metadata").all() as { name: string; value: string }[]).map((r) => [r.name, r.value]),
  );
  for (const key of ["name", "attribution", "bounds", "center", "minzoom", "maxzoom", "format"]) {
    out(`  ${key.padEnd(12)} ${meta[key] ?? "—"}`);
  }
  for (const key of ["name", "attribution", "bounds"]) {
    if (!meta[key]) problems.push(`metadata has no ${key}`);
  }

  // Without --region, the archive's own name says which region it is.
  if (region === undefined) {
    const match = /^squiggly\.v1\.terrain\.(.+)$/.exec(meta.name ?? "");
    region = match ? config.regions.find((r) => r.id === match[1]) : undefined;
  }

  out("\nCoverage");
  out(`  ${"zoom".padStart(4)} ${"tiles".padStart(9)}  ${"longitude".padEnd(20)} latitude`);
  const zooms = db
    .prepare(
      "SELECT zoom_level AS z, COUNT(*) AS count, MIN(tile_column) AS x0, MAX(tile_column) AS x1, " +
        "MIN(tile_row) AS r0, MAX(tile_row) AS r1 FROM tiles GROUP BY zoom_level ORDER BY zoom_level",
    )
    .all() as { z: number; count: number; x0: number; x1: number; r0: number; r1: number }[];
  const f2 = (v: number, w: number) => v.toFixed(2).padStart(w);
  for (const { z, count, x0, x1, r0, r1 } of zooms) {
    const n = 2 ** z;
    out(
      `  ${String(z).padStart(4)} ${String(count).padStart(9)}  ${f2(tileLon(x0, z), 7)} .. ${f2(tileLon(x1 + 1, z), 7)}   ` +
        `${f2(tileLat(n - r0, z), 6)} .. ${f2(tileLat(n - 1 - r1, z), 6)}`,
    );
  }
  out(`  total ${zooms.reduce((sum, r) => sum + r.count, 0)} tiles`);
  if (zooms.length === 0) {
    process.stderr.write("no tiles\n");
    process.exit(1);
  }
  const maxz = zooms[zooms.length - 1].z;

  out(`\nSpot heights (z${maxz}${region ? `, ${region.id}` : ", no region: only --at points"})`);
  type Check = { name: string; lat: number; lon: number; expected: number | null; summit: boolean };
  const checks: Check[] = [
    ...(region?.spotHeights ?? []).map((p) => ({ name: p.name, lat: p.lat, lon: p.lon, expected: p.height, summit: true })),
    ...(region?.seaPoints ?? []).map((p) => ({ name: p.name, lat: p.lat, lon: p.lon, expected: 0, summit: false })),
    ...extra.map(([name, lat, lon]) => ({ name, lat, lon, expected: null, summit: false })),
  ];
  const width = Math.max(20, ...checks.map((c) => c.name.length));
  for (const { name, lat, lon, expected, summit } of checks) {
    const value = summit ? highestNear(read, maxz, lon, lat, SUMMIT_RADIUS_KM) : elevationAt(read, maxz, lon, lat);
    if (value === null) {
      out(`  ${name.padEnd(width)} not covered`);
      continue;
    }
    let line = `  ${name.padEnd(width)} ${value.toFixed(1).padStart(7)} m`;
    if (expected !== null) {
      line += `   (expect ~${expected})`;
      if (Math.abs(value - expected) > (summit ? SUMMIT_TOLERANCE_M : SEA_TOLERANCE_M)) {
        line += "   ← CHECK";
        problems.push(`${name} decodes to ${value.toFixed(0)} m, expected ~${expected}`);
      }
    }
    out(line);
  }

  out(`\nSpike scan (${sampleSize} z${maxz} tiles, threshold ${spike.toFixed(0)} m)`);
  const keys = db
    .prepare("SELECT tile_column AS col, tile_row AS row FROM tiles WHERE zoom_level = ? ORDER BY tile_column, tile_row")
    .all(maxz) as { col: number; row: number }[];
  for (const { col, row } of sample(keys, sampleSize)) {
    const y = 2 ** maxz - 1 - row;
    const heights = decodeTerrarium(read(maxz, col, y)!);
    const jump = maxJump(heights);
    let low = Infinity;
    let high = -Infinity;
    for (const m of heights.metres) {
      if (m < low) low = m;
      if (m > high) high = m;
    }
    const flag = jump > spike ? "   ← CHECK" : "";
    out(`  ${maxz}/${col}/${y}  min ${low.toFixed(1).padStart(7)}  max ${high.toFixed(1).padStart(7)}  max jump ${jump.toFixed(1).padStart(6)} m${flag}`);
    if (flag) problems.push(`tile ${maxz}/${col}/${y} has a ${jump.toFixed(0)} m jump between neighbouring pixels`);
  }
  db.close();

  out();
  if (problems.length > 0) {
    out("Problems:");
    for (const p of problems) out(`  - ${p}`);
    process.exit(1);
  }
  out("No problems found.");
} catch (e) {
  if (e instanceof ConfigError || e instanceof SelectionError) {
    process.stderr.write(`Error: ${e.message}\n`);
    process.exit(1);
  }
  throw e;
}
