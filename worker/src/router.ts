/**
 * Path parsing, as a pure function.
 *
 * No I/O and no dependencies, so the whole routing table is testable with plain
 * string assertions — which matters because the versioned and unversioned tile
 * patterns are easy to get subtly wrong.
 */

import { isSafeName } from "./config";

export type Route =
  | { kind: "index" }
  | { kind: "tilejson"; archive: string }
  | {
      kind: "tile";
      archive: string;
      /** null for the unversioned `/{archive}/{z}/{x}/{y}.{ext}` form. */
      version: string | null;
      z: number;
      x: number;
      y: number;
      ext: string;
    }
  | {
      kind: "asset";
      /** The R2 key: the path without its leading slash. */
      key: string;
      contentType: string;
    }
  | { kind: "not-found" };

const JSON_TYPE = "application/json; charset=utf-8";
const GEOJSON_TYPE = "application/geo+json";
const PNG_TYPE = "image/png";

/** `/styles/{name}.json` */
const STYLE = /^\/styles\/([^/]+)\.json$/;
/** `/coverage.geojson` */
const COVERAGE = /^\/coverage\.geojson$/;
/** `/sprites/{name}.{json,png}` and their `@2x` forms, as MapLibre requests them */
const SPRITE = /^\/sprites\/([^/@]+)(@2x)?\.(json|png)$/;

/** `/{archive}/{version}/{z}/{x}/{y}.{ext}` */
const VERSIONED_TILE = /^\/([^/]+)\/([A-Za-z0-9]+)\/(\d+)\/(\d+)\/(\d+)\.([a-z]+)$/;
/** `/{archive}/{z}/{x}/{y}.{ext}` */
const BARE_TILE = /^\/([^/]+)\/(\d+)\/(\d+)\/(\d+)\.([a-z]+)$/;
/** `/{archive}.json` */
const TILEJSON = /^\/([^/]+)\.json$/;

export function parseRoute(pathname: string): Route {
  if (pathname === "/" || pathname === "") return { kind: "index" };

  // Assets first, for readability only: none of their shapes can match a tile
  // or TileJSON route (two segments, or a `.geojson` that doesn't end in `.json`).
  const asset = parseAsset(pathname);
  if (asset) return asset;

  // Checked first: a version code and a zoom are both digit-only, so the two
  // tile patterns are told apart by segment count, not by content.
  const versioned = pathname.match(VERSIONED_TILE);
  if (versioned) {
    return {
      kind: "tile",
      archive: versioned[1],
      version: versioned[2],
      z: Number(versioned[3]),
      x: Number(versioned[4]),
      y: Number(versioned[5]),
      ext: versioned[6],
    };
  }

  const bare = pathname.match(BARE_TILE);
  if (bare) {
    return {
      kind: "tile",
      archive: bare[1],
      version: null,
      z: Number(bare[2]),
      x: Number(bare[3]),
      y: Number(bare[4]),
      ext: bare[5],
    };
  }

  const tilejson = pathname.match(TILEJSON);
  if (tilejson) return { kind: "tilejson", archive: tilejson[1] };

  return { kind: "not-found" };
}

/**
 * A static asset path, its R2 key and type — or null if the path isn't one of
 * the asset shapes. A shape with an unsafe name is not-found outright, so it
 * never reaches storage or another route.
 */
function parseAsset(pathname: string): Route | null {
  if (COVERAGE.test(pathname)) {
    return { kind: "asset", key: "coverage.geojson", contentType: GEOJSON_TYPE };
  }

  const style = pathname.match(STYLE);
  if (style) {
    if (!isSafeName(style[1])) return { kind: "not-found" };
    return { kind: "asset", key: pathname.slice(1), contentType: JSON_TYPE };
  }

  const sprite = pathname.match(SPRITE);
  if (sprite) {
    if (!isSafeName(sprite[1])) return { kind: "not-found" };
    const contentType = sprite[3] === "png" ? PNG_TYPE : JSON_TYPE;
    return { kind: "asset", key: pathname.slice(1), contentType };
  }

  return null;
}

/** Whether z/x/y name a tile that can exist at all. */
export function isTileInBounds(z: number, x: number, y: number): boolean {
  if (z > 26) return false;
  return x < 2 ** z && y < 2 ** z;
}
