// Generate a style set: the styles, coverage file and sprite for one place
// they're served from, from the templates in styles/ and regions.yaml.
//
// Usage:
//   node scripts/generate-styles.ts test                  The sandbox's set, on http://localhost:8787
//   node scripts/generate-styles.ts dev --host <url>      The test regions, on dev's URL
//   node scripts/generate-styles.ts production --host <url>   Every other region, on production's URL
//   ... --out <dir>                                       Write somewhere other than build/<set>/
//
// The set is written to build/<set>/ at the paths the worker serves it from:
// styles/<name>.json, coverage.geojson and sprites/squiggly{,@2x}.{json,png}.
// The directory is replaced each run. upload-style.sh and sandbox.sh run this;
// see docs/REGIONS.md.

import { join, relative } from "node:path";
import { ConfigError, REPO_ROOT, loadConfig } from "./lib/regions.ts";
import { LOCAL_WORKER, STYLE_SETS, type StyleSet, buildSet, regionsForSet, writeSet } from "./lib/styles.ts";

const USAGE = "usage: node scripts/generate-styles.ts <production|dev|test> [--host <url>] [--out <dir>]";

function fail(message: string, status = 2): never {
  process.stderr.write(`Error: ${message}\n${status === 2 ? `${USAGE}\n` : ""}`);
  process.exit(status);
}

const args = process.argv.slice(2);
if (args[0] === "-h" || args[0] === "--help") {
  process.stdout.write(`${USAGE}\n`);
  process.exit(0);
}

const set = args[0] as StyleSet;
if (!STYLE_SETS.includes(set)) fail(args[0] ? `unknown set: ${args[0]}` : "name a set");

let host: string | undefined;
let out: string | undefined;
for (let i = 1; i < args.length; i++) {
  if (args[i] === "--host") host = args[++i];
  else if (args[i] === "--out") out = args[++i];
  else fail(`unexpected argument: ${args[i]}`);
}
if (host === undefined) {
  if (set !== "test") fail(`the ${set} set needs --host, the URL its worker serves on`);
  host = LOCAL_WORKER;
}
if (!/^https?:\/\/[^/]+/.test(host)) fail(`--host must be an http(s) URL, not "${host}"`);
host = host.replace(/\/+$/, "");
const dir = out ?? join(REPO_ROOT, "build", set);

try {
  const config = loadConfig();
  const written = writeSet(buildSet(config, set, host), dir);
  const regions = regionsForSet(config, set).map((r) => r.id).join(", ");
  process.stdout.write(`${set} set (${regions}) on ${host} → ${relative(process.cwd(), dir) || "."}/\n`);
  for (const path of written) process.stdout.write(`  ${path}\n`);
} catch (e) {
  if (e instanceof ConfigError) fail(e.message, 1);
  throw e;
}
