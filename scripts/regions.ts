// The regions config on the command line, for the shell scripts.
//
// Usage:
//   node scripts/regions.ts check                  Validate regions.yaml and list the region ids
//   node scripts/regions.ts ids [selection]        Ids of the selected regions
//   node scripts/regions.ts tiles [selection]      DEM tile names inside the selected regions' rectangles
//   node scripts/regions.ts box [selection]        Outer box of the selected regions: west south east north
//   node scripts/regions.ts archives <dev|production>  Archives that environment's upload sends
//   node scripts/regions.ts allowlist              Every archive the worker may serve
//
// A selection is --region <id> for one region, --test for the test regions,
// or nothing for every other region. The whole config is validated first, so
// every command fails on a broken config before printing anything.
//
// Output is one value per line, for the shell. Errors go to stderr: exit 1 for
// a broken config or selection, 2 for bad usage. REGIONS_FILE reads another
// config (tests, scratch regions). See docs/REGIONS.md.

import {
  ConfigError,
  SelectionError,
  allowlist,
  demTiles,
  loadConfig,
  outerBox,
  parseSelection,
  publishedArchives,
  selectRegions,
} from "./lib/regions.ts";

class UsageError extends Error {}

const USAGE = `usage: node scripts/regions.ts <check|ids|tiles|box|archives|allowlist> [--region <id> | --test]`;

function run(args: string[]): string[] {
  const [command, ...rest] = args;
  if (command === "-h" || command === "--help") return [USAGE];
  if (command === undefined) throw new UsageError("");
  const config = loadConfig();

  const noArguments = () => {
    if (rest.length > 0) throw new UsageError(`${command} takes no arguments`);
  };
  const selected = () => {
    const { selection, rest: extra } = parseSelection(rest);
    if (extra.length > 0) throw new UsageError(`unexpected argument: ${extra[0]}`);
    return selectRegions(config, selection);
  };

  switch (command) {
    case "check":
      noArguments();
      return config.regions.map((r) => (r.test ? `${r.id} (test)` : r.id));
    case "ids":
      return selected().map((r) => r.id);
    case "tiles":
      return demTiles(selected());
    case "box":
      return [outerBox(selected()).join(" ")];
    case "archives": {
      const environment = rest[0];
      if (rest.length !== 1 || (environment !== "dev" && environment !== "production")) {
        throw new UsageError("archives takes one environment: dev or production");
      }
      return publishedArchives(config, environment);
    }
    case "allowlist":
      noArguments();
      return allowlist(config);
    default:
      throw new UsageError(`unknown command: ${command}`);
  }
}

try {
  const lines = run(process.argv.slice(2));
  process.stdout.write(lines.map((line) => `${line}\n`).join(""));
} catch (e) {
  if (e instanceof UsageError) {
    if (e.message) process.stderr.write(`Error: ${e.message}\n`);
    process.stderr.write(`${USAGE}\n`);
    process.exit(2);
  }
  if (e instanceof ConfigError || e instanceof SelectionError) {
    process.stderr.write(`Error: ${e.message}\n`);
    process.exit(1);
  }
  throw e;
}
