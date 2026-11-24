/**
 * The coverage file: the "no map here" mask and the region outlines, as GeoJSON.
 *
 *   { kind: "mask" }                one feature: the world, with a hole per covered area
 *   { kind: "region", id, name }    one feature per region: the area it covers
 *
 * The style draws the mask as a translucent pattern and the region features as
 * the edge line (a line layer draws a polygon's rings). The app can test points
 * against the region features. See docs/REGIONS.md.
 *
 * Regions are whole-degree rectangles that may overlap, so the covered area is
 * a union of 1° cells. Its boundary is traced cell edge by cell edge, which
 * merges overlaps exactly. Overlapping holes would break the mask's
 * triangulation (spike-region-assumptions, inspection view 3.9).
 *
 * Rings follow RFC 7946: outer rings counter-clockwise, holes clockwise.
 * MapLibre would render either winding the same, so only the tests catch a
 * wrong one.
 */

import { type Cell, type Region, cells } from "./regions.ts";

/** The Web Mercator latitude limit; the mask's world ring stops here. */
export const MERCATOR_LIMIT = 85.0511;

export type Position = [number, number];
export type Ring = Position[];

export interface Polygon {
  type: "Polygon";
  coordinates: Ring[];
}

export interface MultiPolygon {
  type: "MultiPolygon";
  coordinates: Ring[][];
}

export interface CoverageFeature {
  type: "Feature";
  properties: { kind: "mask" } | { kind: "region"; id: string; name: string };
  geometry: Polygon | MultiPolygon;
}

export interface Coverage {
  type: "FeatureCollection";
  features: CoverageFeature[];
}

/** Twice the signed area: positive when the ring runs counter-clockwise. */
export function signedArea(ring: Ring): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    sum += x1 * y2 - x2 * y1;
  }
  return sum;
}

const counterClockwise = (ring: Ring): Ring => (signedArea(ring) > 0 ? ring : [...ring].reverse());
const clockwise = (ring: Ring): Ring => (signedArea(ring) < 0 ? ring : [...ring].reverse());

/** Even-odd point-in-ring test. */
export function insideRing([x, y]: Position, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether a point lies in a polygon or multipolygon: inside an outer ring and outside its holes. */
export function contains(geometry: Polygon | MultiPolygon, point: Position): boolean {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some(([outer, ...holes]) => insideRing(point, outer) && !holes.some((h) => insideRing(point, h)));
}

// ── Tracing a union of cells ─────────────────────────────────────────────

interface TracedRing {
  ring: Ring;
  /** True for the outer edge of a covered area, false for the edge of a gap enclosed by one. */
  outer: boolean;
  /** The centre of a cell just inside the ring: covered for an outer ring, uncovered for a gap. */
  sample: Position;
}

const key = (x: number, y: number) => `${x},${y}`;

/** Unit-step directions, counter-clockwise from east. */
const DIRECTIONS: Position[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/**
 * The boundary of a union of cells, as closed rings with collinear points removed.
 * Every edge has the covered side on its left, so outer boundaries come out
 * counter-clockwise and the edges of enclosed gaps clockwise.
 */
function trace(covered: Cell[]): TracedRing[] {
  const set = new Set(covered.map((c) => key(c.west, c.south)));
  const isCovered = (x: number, y: number) => set.has(key(x, y));

  // Each boundary edge as start → direction, covered cell on its left.
  const outgoing = new Map<string, number[]>();
  const add = (x: number, y: number, dir: number) => {
    const k = key(x, y);
    outgoing.set(k, [...(outgoing.get(k) ?? []), dir]);
  };
  for (const { west: x, south: y } of covered) {
    if (!isCovered(x, y - 1)) add(x, y, 0); // bottom edge, heading east
    if (!isCovered(x + 1, y)) add(x + 1, y, 1); // right edge, heading north
    if (!isCovered(x, y + 1)) add(x + 1, y + 1, 2); // top edge, heading west
    if (!isCovered(x - 1, y)) add(x, y + 1, 3); // left edge, heading south
  }

  const rings: TracedRing[] = [];
  for (const startKey of [...outgoing.keys()].sort()) {
    while ((outgoing.get(startKey) ?? []).length > 0) {
      const [sx, sy] = startKey.split(",").map(Number);
      const firstDir = outgoing.get(startKey)![0];
      const points: Position[] = [[sx, sy]];
      let [x, y, dir] = [sx, sy, firstDir];
      // Walk edge to edge until back at the start, which closes the ring.
      for (;;) {
        const here = outgoing.get(key(x, y))!;
        here.splice(here.indexOf(dir), 1);
        x += DIRECTIONS[dir][0];
        y += DIRECTIONS[dir][1];
        points.push([x, y]);
        if (x === sx && y === sy) break;
        const next = outgoing.get(key(x, y)) ?? [];
        // Where two areas touch only at a corner, turn left first, so each
        // keeps a ring of its own rather than sharing one pinched at a point.
        const turn = [1, 0, 3].map((t) => (dir + t) % 4).find((d) => next.includes(d));
        if (turn === undefined) throw new Error(`coverage boundary is broken at ${x}, ${y}`);
        dir = turn;
      }

      const ring = simplify(points);
      // The cell on the left of the first edge is covered; the one on its right isn't.
      const [dx, dy] = DIRECTIONS[firstDir];
      const mid: Position = [sx + dx / 2, sy + dy / 2];
      const left: Position = [mid[0] - dy / 2, mid[1] + dx / 2];
      const right: Position = [mid[0] + dy / 2, mid[1] - dx / 2];
      const outer = signedArea(ring) > 0;
      rings.push({ ring, outer, sample: outer ? left : right });
    }
  }
  return rings;
}

/** Drops points in the middle of a straight run, keeping the ring closed. */
function simplify(points: Position[]): Ring {
  const open = points.slice(0, -1);
  const kept = open.filter((p, i) => {
    const prev = open[(i - 1 + open.length) % open.length];
    const next = open[(i + 1) % open.length];
    return (p[0] - prev[0]) * (next[1] - p[1]) !== (p[1] - prev[1]) * (next[0] - p[0]);
  });
  return [...kept, kept[0]];
}

/**
 * How traced rings nest: a ring's parent is the smallest ring of the other kind
 * that contains it. A covered area's parent is the gap it sits in, if any; a
 * gap's parent is the covered area around it.
 */
function parentOf(rings: TracedRing[]): (ring: TracedRing) => TracedRing | undefined {
  const area = (r: TracedRing) => Math.abs(signedArea(r.ring));
  return (r) =>
    rings
      .filter((q) => q.outer !== r.outer && area(q) > area(r) && insideRing(r.sample, q.ring))
      .sort((a, b) => area(a) - area(b))[0];
}

/**
 * A union of cells as polygons: each covered area's outer ring with the gaps it
 * encloses as holes. Areas inside those gaps come out as polygons of their own.
 */
function polygonsOf(rings: TracedRing[]): Ring[][] {
  const parent = parentOf(rings);
  return rings
    .filter((r) => r.outer)
    .map((outer) => [
      counterClockwise(outer.ring),
      ...rings.filter((g) => !g.outer && parent(g) === outer).map((g) => clockwise(g.ring)),
    ]);
}

const geometry = (polygons: Ring[][]): Polygon | MultiPolygon =>
  polygons.length === 1
    ? { type: "Polygon", coordinates: polygons[0] }
    : { type: "MultiPolygon", coordinates: polygons };

/** The area a set of regions covers, as a polygon or multipolygon. */
export function coveredArea(regions: Region[]): Polygon | MultiPolygon {
  return geometry(polygonsOf(trace(cells(regions))));
}

/**
 * The mask: the world with a hole for each covered area. A gap enclosed by
 * covered areas is masked too, as a polygon of its own, with holes for any
 * covered area inside it.
 */
export function mask(regions: Region[]): Polygon | MultiPolygon {
  const rings = trace(cells(regions));
  const world: Ring = counterClockwise([
    [-180, -MERCATOR_LIMIT],
    [180, -MERCATOR_LIMIT],
    [180, MERCATOR_LIMIT],
    [-180, MERCATOR_LIMIT],
    [-180, -MERCATOR_LIMIT],
  ]);
  const parent = parentOf(rings);

  // Masked polygons: the world, and every enclosed gap. Each has as holes the
  // covered areas directly inside it.
  const polygons: Ring[][] = [
    [world, ...rings.filter((r) => r.outer && parent(r) === undefined).map((r) => clockwise(r.ring))],
    ...rings
      .filter((gap) => !gap.outer)
      .map((gap) => [
        counterClockwise(gap.ring),
        ...rings.filter((r) => r.outer && parent(r) === gap).map((r) => clockwise(r.ring)),
      ]),
  ];
  return geometry(polygons);
}

/** The coverage file for a set of regions: the mask, then one feature per region. */
export function coverage(regions: Region[]): Coverage {
  return {
    type: "FeatureCollection",
    features: [
      { type: "Feature", properties: { kind: "mask" }, geometry: mask(regions) },
      ...regions.map((region): CoverageFeature => ({
        type: "Feature",
        properties: { kind: "region", id: region.id, name: region.name },
        geometry: coveredArea([region]),
      })),
    ],
  };
}
