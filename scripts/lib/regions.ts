/**
 * The regions config, regions.yaml: loading and validating it, selecting
 * regions the way every script does, and deriving what the scripts need from
 * the selection (DEM tiles, outer boxes, archive names, the worker allowlist).
 *
 * Erasable TypeScript, run by plain node: no enums, namespaces or parameter
 * properties, and relative imports end in .ts. See docs/REGIONS.md.
 */

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";

/** [west, south, east, north], whole degrees. */
export type Rectangle = [number, number, number, number];

export interface Point {
  name: string;
  lon: number;
  lat: number;
}

export interface SpotHeight extends Point {
  /** Metres. */
  height: number;
}

export interface Region {
  id: string;
  name: string;
  test: boolean;
  rectangles: Rectangle[];
  spotHeights: SpotHeight[];
  seaPoints: Point[];
}

export interface Config {
  regions: Region[];
  /** Archives the worker keeps serving while clients move off them. */
  stillServed: string[];
}

/** A 1°×1° DEM cell, named by its south-west corner, as Copernicus names tiles. */
export interface Cell {
  west: number;
  south: number;
}

/** Which regions a script works on: one by id, the test regions, or (neither) every other region. */
export interface Selection {
  region?: string;
  test?: boolean;
}

/** The config is invalid. Lists every problem found, not just the first. */
export class ConfigError extends Error {
  readonly problems: string[];

  constructor(source: string, problems: string[]) {
    super(`${source} is invalid:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "ConfigError";
    this.problems = problems;
  }
}

/** A bad --region / --test selection, or one that selects nothing. */
export class SelectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SelectionError";
  }
}

export const REPO_ROOT = resolve(import.meta.dirname, "../..");

/** The global base map, built from the OSM planet. What production publishes. */
export const GLOBAL_BASE_ARCHIVE = "squiggly.v1.base-global";
/** The test base map: the Australia extract clipped to the test regions. */
export const TEST_BASE_ARCHIVE = "squiggly.v1.base-test";

export const terrainArchive = (id: string): string => `squiggly.v1.terrain.${id}`;
export const contoursArchive = (id: string): string => `squiggly.v1.contours.${id}`;

/** regions.yaml at the repo root, unless REGIONS_FILE names another (tests, scratch configs). */
export function configPath(): string {
  const override = process.env.REGIONS_FILE;
  return override ? resolve(override) : join(REPO_ROOT, "regions.yaml");
}

export function loadConfig(path: string = configPath()): Config {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    throw new ConfigError(path, [`can't be read: ${(e as Error).message}`]);
  }
  return parseConfig(text, path);
}

export function parseConfig(text: string, source = "regions.yaml"): Config {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (e) {
    throw new ConfigError(source, [`isn't valid YAML: ${(e as Error).message}`]);
  }
  return validateConfig(raw, source);
}

// ── Validation ────────────────────────────────────────────────────────────

const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOP_LEVEL_KEYS = ["regions", "still_served"];
const REGION_KEYS = ["id", "name", "test", "rectangles", "spot_heights", "sea_points"];

/** The worker's own rule for archive names (worker/src/config.ts, isSafeName). */
function isSafeArchiveName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) && !name.includes("..");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const show = (value: unknown): string => JSON.stringify(value)?.replaceAll(",", ", ") ?? String(value);

export function validateConfig(raw: unknown, source = "regions.yaml"): Config {
  if (!isRecord(raw)) {
    throw new ConfigError(source, ["must be a mapping with a `regions` list"]);
  }

  const problems: string[] = [];
  for (const key of Object.keys(raw)) {
    if (!TOP_LEVEL_KEYS.includes(key)) problems.push(`unknown top-level key \`${key}\``);
  }

  const regions: Region[] = [];
  if (!Array.isArray(raw.regions) || raw.regions.length === 0) {
    problems.push("`regions` must be a non-empty list");
  } else {
    raw.regions.forEach((entry, index) => {
      const region = validateRegion(entry, index, problems);
      if (region) regions.push(region);
    });
  }

  const seen = new Set<string>();
  for (const { id } of regions) {
    if (seen.has(id)) problems.push(`region "${id}": duplicate id`);
    seen.add(id);
  }

  const stillServed: string[] = [];
  if (raw.still_served !== undefined && raw.still_served !== null) {
    if (!Array.isArray(raw.still_served)) {
      problems.push("`still_served` must be a list of archive names");
    } else {
      for (const name of raw.still_served) {
        if (typeof name === "string" && isSafeArchiveName(name)) stillServed.push(name);
        else problems.push(`still_served: ${show(name)} isn't a valid archive name`);
      }
    }
  }

  if (problems.length > 0) throw new ConfigError(source, problems);
  return { regions, stillServed };
}

function validateRegion(entry: unknown, index: number, problems: string[]): Region | null {
  if (!isRecord(entry)) {
    problems.push(`region ${index + 1}: must be a mapping`);
    return null;
  }

  const id = entry.id;
  const label = typeof id === "string" ? `region "${id}"` : `region ${index + 1}`;
  const problem = (message: string) => problems.push(`${label}: ${message}`);

  for (const key of Object.keys(entry)) {
    if (!REGION_KEYS.includes(key)) problem(`unknown key \`${key}\``);
  }

  if (typeof id !== "string") problem("needs an `id`");
  else if (!KEBAB_CASE.test(id)) problem(`id must be kebab-case (lowercase letters, digits and hyphens)`);

  if (typeof entry.name !== "string" || entry.name.trim() === "") problem("needs a `name`");

  if (entry.test !== undefined && typeof entry.test !== "boolean") problem("`test` must be true or false");

  const rectangles: Rectangle[] = [];
  if (!Array.isArray(entry.rectangles) || entry.rectangles.length === 0) {
    problem("needs at least one rectangle");
  } else {
    for (const rect of entry.rectangles) {
      const message = rectangleProblem(rect);
      if (message) problem(`rectangle ${show(rect)} ${message}`);
      else rectangles.push(rect as Rectangle);
    }
  }

  const inside = (p: Point) =>
    rectangles.some(([w, s, e, n]) => p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n);

  const points = (key: string, kind: string, withHeight: boolean): Point[] => {
    const value = entry[key];
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) {
      problem(`\`${key}\` must be a list`);
      return [];
    }
    const out: Point[] = [];
    for (const p of value) {
      const name = isRecord(p) && typeof p.name === "string" ? p.name : null;
      if (
        !isRecord(p) || name === null || !isFiniteNumber(p.lat) || !isFiniteNumber(p.lon) ||
        (withHeight && !isFiniteNumber(p.height))
      ) {
        problem(`${kind} ${show(p)} needs a name, lat, lon${withHeight ? " and height" : ""}`);
        continue;
      }
      const point = withHeight
        ? { name, lat: p.lat as number, lon: p.lon as number, height: p.height as number }
        : { name, lat: p.lat as number, lon: p.lon as number };
      if (rectangles.length > 0 && !inside(point)) {
        problem(`${kind} "${name}" at ${point.lat}, ${point.lon} is outside the region's rectangles`);
      }
      out.push(point);
    }
    return out;
  };

  const spotHeights = points("spot_heights", "spot height", true) as SpotHeight[];
  const seaPoints = points("sea_points", "sea point", false);

  if (typeof id !== "string") return null;
  return {
    id,
    name: typeof entry.name === "string" ? entry.name : "",
    test: entry.test === true,
    rectangles,
    spotHeights,
    seaPoints,
  };
}

/** Why a rectangle is invalid, or null if it's fine. */
function rectangleProblem(rect: unknown): string | null {
  if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(isFiniteNumber)) {
    return "must be [west, south, east, north]";
  }
  const [west, south, east, north] = rect as number[];
  if (!rect.every((v) => Number.isInteger(v))) return "must have whole-degree corners";
  if (west < -180 || east > 180) return "must lie within -180..180 longitude";
  if (south < -85 || north > 85) return "must lie within -85..85 latitude";
  if (west >= east) return `is written backwards: west (${west}) must be less than east (${east})`;
  if (south >= north) return `is written backwards: south (${south}) must be less than north (${north})`;
  return null;
}

// ── Selection ─────────────────────────────────────────────────────────────

/**
 * Takes `--region <id>` or `--test` out of a script's arguments. Everything
 * else is returned in `rest`, in order.
 */
export function parseSelection(args: string[]): { selection: Selection; rest: string[] } {
  const selection: Selection = {};
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--test") {
      selection.test = true;
    } else if (arg === "--region" || arg.startsWith("--region=")) {
      const id = arg === "--region" ? args[++i] : arg.slice("--region=".length);
      if (!id || id.startsWith("--")) throw new SelectionError("--region needs a region id");
      if (selection.region !== undefined) throw new SelectionError("give --region once; to build several, run once per region");
      selection.region = id;
    } else {
      rest.push(arg);
    }
  }
  if (selection.test && selection.region !== undefined) {
    throw new SelectionError("give either --region <id> or --test, not both");
  }
  return { selection, rest };
}

/**
 * The regions a selection names: the one region for --region, every test
 * region for --test, otherwise every region not flagged test. Never empty.
 */
export function selectRegions(config: Config, selection: Selection): Region[] {
  if (selection.region !== undefined) {
    const region = config.regions.find((r) => r.id === selection.region);
    if (!region) {
      const known = config.regions.map((r) => r.id).join(", ");
      throw new SelectionError(`unknown region "${selection.region}"; the defined regions are: ${known}`);
    }
    return [region];
  }
  const selected = config.regions.filter((r) => r.test === (selection.test === true));
  if (selected.length === 0) {
    throw new SelectionError(selection.test ? "no regions are flagged test" : "no production regions are defined");
  }
  return selected;
}

// ── What the scripts need from a selection ────────────────────────────────

/** Every 1° cell inside any of the regions' rectangles, once each, south to north then west to east. */
export function cells(regions: Region[]): Cell[] {
  const found = new Map<string, Cell>();
  for (const region of regions) {
    for (const [west, south, east, north] of region.rectangles) {
      for (let lat = south; lat < north; lat++) {
        for (let lon = west; lon < east; lon++) found.set(`${lon},${lat}`, { west: lon, south: lat });
      }
    }
  }
  return [...found.values()].sort((a, b) => a.south - b.south || a.west - b.west);
}

const pad = (value: number, width: number) => String(Math.abs(value)).padStart(width, "0");

/** The Copernicus GLO-30 tile name for a cell, e.g. Copernicus_DSM_COG_10_S37_00_E146_00_DEM. */
export function demTileName({ west, south }: Cell): string {
  const lat = `${south >= 0 ? "N" : "S"}${pad(south, 2)}`;
  const lon = `${west >= 0 ? "E" : "W"}${pad(west, 3)}`;
  return `Copernicus_DSM_COG_10_${lat}_00_${lon}_00_DEM`;
}

/** The DEM tile names inside the regions' rectangles. */
export function demTiles(regions: Region[]): string[] {
  return cells(regions).map(demTileName);
}

/** The smallest rectangle holding every rectangle of the regions. */
export function outerBox(regions: Region[]): Rectangle {
  const rects = regions.flatMap((r) => r.rectangles);
  return [
    Math.min(...rects.map((r) => r[0])),
    Math.min(...rects.map((r) => r[1])),
    Math.max(...rects.map((r) => r[2])),
    Math.max(...rects.map((r) => r[3])),
  ];
}

/** A region's terrain and contour archives. */
export function regionArchives(region: Region): string[] {
  return [terrainArchive(region.id), contoursArchive(region.id)];
}

/**
 * What an environment's upload sends: the test base map and the test regions'
 * archives for dev, the global base map and every other region's for production.
 * The Australia-only `squiggly.v1.base` is no longer uploaded; it stays served
 * from the bucket through `still_served`.
 */
export function publishedArchives(config: Config, environment: "dev" | "production"): string[] {
  const test = environment === "dev";
  const regions = config.regions.filter((r) => r.test === test);
  return [test ? TEST_BASE_ARCHIVE : GLOBAL_BASE_ARCHIVE, ...regions.flatMap(regionArchives)];
}

/** Every archive the worker may serve, in either environment. */
export function allowlist(config: Config): string[] {
  return [
    ...new Set([
      GLOBAL_BASE_ARCHIVE,
      TEST_BASE_ARCHIVE,
      ...config.regions.flatMap(regionArchives),
      ...config.stillServed,
    ]),
  ];
}
