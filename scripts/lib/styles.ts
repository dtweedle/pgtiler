/**
 * Generated styles. styles/*.json are templates: each names one base, terrain
 * and contour source, as the styles did before regions. From a template and a
 * set of regions this makes the style a client loads:
 *
 * - the base source on our own base archive (the test one for dev and test);
 * - one terrain and one contour source per region, with every template layer
 *   that reads them repeated once per region, in place;
 * - no 3D terrain, which needs one terrain source covering every region and so
 *   waits until coverage is global;
 * - the coverage file as a source, drawn as the "no map here" mask and an edge
 *   line, directly below the first label layer;
 * - the squiggly sprite, which holds the mask's pattern.
 *
 * A set bundles the styles with the coverage file and sprite they use, written
 * to build/<set>/ at the paths the worker serves them from. See docs/REGIONS.md.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { coverage } from "./coverage.ts";
import {
  type Config,
  GLOBAL_BASE_ARCHIVE,
  REPO_ROOT,
  type Region,
  TEST_BASE_ARCHIVE,
  contoursArchive,
  terrainArchive,
} from "./regions.ts";
import { NO_COVERAGE, SPRITE_NAME, spriteSheets } from "./sprite.ts";

export type StyleSet = "production" | "dev" | "test";
export const STYLE_SETS: StyleSet[] = ["production", "dev", "test"];

/** Where the sandbox's local worker listens; the test set's host. */
export const LOCAL_WORKER = "http://localhost:8787";

/** The templates in styles/, all generated. Only squiggly-outdoor is published. */
export const TEMPLATES = ["squiggly-outdoor", "hams-outdoor"];
export const PUBLISHED_STYLE = "squiggly-outdoor";

export const COVERAGE_SOURCE = "coverage";
export const MASK_FILL = "no-coverage-fill";
export const MASK_EDGE = "no-coverage-edge";

export interface StyleLayer {
  id: string;
  type: string;
  source?: string;
  [key: string]: unknown;
}

export interface StyleSource {
  type: string;
  url?: string;
  [key: string]: unknown;
}

export interface Style {
  version: 8;
  sources: Record<string, StyleSource>;
  layers: StyleLayer[];
  sprite?: string;
  glyphs?: string;
  terrain?: unknown;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

/** Production gets every non-test region; dev and the sandbox get the test regions. */
export function regionsForSet(config: Config, set: StyleSet): Region[] {
  return config.regions.filter((r) => r.test === (set !== "production"));
}

/** Production's base map is the global archive; dev and the sandbox use the test one. */
export const baseArchiveForSet = (set: StyleSet): string => (set === "production" ? GLOBAL_BASE_ARCHIVE : TEST_BASE_ARCHIVE);

/** The archive a template source reads, from its TileJSON URL: …/squiggly.v1.terrain.json → squiggly.v1.terrain. */
function archiveOf(sourceId: string, source: StyleSource): string {
  if (typeof source.url !== "string") {
    throw new Error(`template source "${sourceId}" has no TileJSON url; every source must read an archive through the worker`);
  }
  const last = new URL(source.url).pathname.split("/").pop() ?? "";
  return last.replace(/\.json$/, "");
}

type Role = "base" | "terrain" | "contours";
const ROLES: Record<string, Role> = {
  // The templates name the base map by its original archive; the generator
  // swaps in the set's own base archive.
  "squiggly.v1.base": "base",
  "squiggly.v1.terrain": "terrain",
  "squiggly.v1.contours": "contours",
};

/** The mask fill and edge line, as inserted below the first label layer. */
export function maskLayers(): StyleLayer[] {
  const fadeIn = (to: number) => ["interpolate", ["linear"], ["zoom"], 4, 0, 5, to];
  return [
    {
      id: MASK_FILL,
      type: "fill",
      source: COVERAGE_SOURCE,
      minzoom: 4,
      filter: ["==", ["get", "kind"], "mask"],
      paint: { "fill-pattern": NO_COVERAGE, "fill-opacity": fadeIn(0.7) },
    },
    {
      id: MASK_EDGE,
      type: "line",
      source: COVERAGE_SOURCE,
      minzoom: 4,
      // A line layer draws a polygon's rings: each region's outline, and never
      // the mask's world ring, which would run down the antimeridian.
      filter: ["==", ["get", "kind"], "region"],
      paint: {
        "line-color": "#5c4a2a",
        "line-width": 2,
        "line-dasharray": [3, 2],
        "line-opacity": fadeIn(1),
      },
    },
  ];
}

export interface GenerateOptions {
  set: StyleSet;
  /** The worker the style's URLs point at, without a trailing slash. */
  host: string;
  regions: Region[];
  /** Template name, for the style's metadata. */
  templateName: string;
}

export function generateStyle(template: Style, { set, host, regions, templateName }: GenerateOptions): Style {
  const style: Style = structuredClone(template);
  delete style.terrain;

  const used = new Set(style.layers.map((l) => l.source).filter((s) => s !== undefined));
  const perRegion = new Map<string, Role>();
  const sources: Record<string, StyleSource> = {};
  for (const [id, source] of Object.entries(style.sources)) {
    if (!used.has(id)) continue; // e.g. the 3D terrain block's own source
    const archive = archiveOf(id, source);
    const role = ROLES[archive];
    if (role === undefined) {
      throw new Error(`template source "${id}" reads ${archive}; expected one of ${Object.keys(ROLES).join(", ")}`);
    }
    if (role === "base") {
      sources[id] = { ...source, url: `${host}/${baseArchiveForSet(set)}.json` };
      continue;
    }
    perRegion.set(id, role);
    for (const region of regions) {
      const name = role === "terrain" ? terrainArchive(region.id) : contoursArchive(region.id);
      sources[`${id}-${region.id}`] = { ...source, url: `${host}/${name}.json` };
    }
  }
  sources[COVERAGE_SOURCE] = { type: "geojson", data: `${host}/coverage.geojson` };
  style.sources = sources;

  const layers = style.layers.flatMap((layer) =>
    layer.source !== undefined && perRegion.has(layer.source)
      ? regions.map((region) => ({ ...structuredClone(layer), id: `${layer.id}-${region.id}`, source: `${layer.source}-${region.id}` }))
      : [layer],
  );
  const firstLabel = layers.findIndex((l) => l.type === "symbol");
  layers.splice(firstLabel === -1 ? layers.length : firstLabel, 0, ...maskLayers());
  style.layers = layers;

  style.sprite = `${host}/sprites/${SPRITE_NAME}`;
  style.metadata = {
    ...style.metadata,
    "squiggly:generated": {
      from: `styles/${templateName}.json`,
      set,
      regions: regions.map((r) => r.id),
      note: "Generated by scripts/generate-styles.ts. Edit the template, not this file.",
    },
  };

  const ids = new Set<string>();
  for (const layer of style.layers) {
    if (ids.has(layer.id)) throw new Error(`generated style has two layers with id "${layer.id}"`);
    ids.add(layer.id);
    if (layer.source !== undefined && !(layer.source in style.sources)) {
      throw new Error(`layer "${layer.id}" reads source "${layer.source}", which the generated style doesn't have`);
    }
  }
  return style;
}

export function readTemplate(name: string): Style {
  return JSON.parse(readFileSync(join(REPO_ROOT, "styles", `${name}.json`), "utf8")) as Style;
}

/** Every file in a set, by its path under build/<set>/ (which is also the path the worker serves it at). */
export function buildSet(config: Config, set: StyleSet, host: string): Map<string, string | Buffer> {
  const regions = regionsForSet(config, set);
  const files = new Map<string, string | Buffer>();
  for (const name of TEMPLATES) {
    const style = generateStyle(readTemplate(name), { set, host, regions, templateName: name });
    files.set(`styles/${name}.json`, `${JSON.stringify(style, null, 2)}\n`);
  }
  files.set("coverage.geojson", `${JSON.stringify(coverage(regions))}\n`);
  for (const sheet of spriteSheets()) {
    files.set(`sprites/${sheet.name}.json`, `${JSON.stringify(sheet.json, null, 2)}\n`);
    files.set(`sprites/${sheet.name}.png`, sheet.png);
  }
  return files;
}

/** Writes a set to `dir`, replacing whatever was there. Returns the paths written, relative to it. */
export function writeSet(files: Map<string, string | Buffer>, dir: string): string[] {
  rmSync(dir, { recursive: true, force: true });
  for (const [path, content] of files) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return [...files.keys()];
}
