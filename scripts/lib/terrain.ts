/**
 * Reading terrarium terrain tiles back into heights, for check-terrain.ts.
 *
 * Terrarium packs a height into a pixel's colour:
 *   metres = R × 256 + G + B / 256 − 32768
 * It's a base-256 number, so heights must be resampled before encoding, never
 * the encoded pixels (docs/GENERATION.md, Terrarium encoding).
 */

import { decodePng } from "./png.ts";

export interface Heights {
  width: number;
  height: number;
  /** Row-major metres. */
  metres: Float64Array;
}

export function decodeTerrarium(png: Uint8Array): Heights {
  const { width, height, channels, pixels } = decodePng(png);
  const metres = new Float64Array(width * height);
  for (let i = 0; i < metres.length; i++) {
    const p = i * channels;
    metres[i] = pixels[p] * 256 + pixels[p + 1] + pixels[p + 2] / 256 - 32768;
  }
  return { width, height, metres };
}

/** Fractional XYZ tile coordinates of a point at a zoom. */
export function lonLatToTile(lon: number, lat: number, z: number): [number, number] {
  const n = 2 ** z;
  const r = (lat * Math.PI) / 180;
  return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n];
}

/** Longitude of a tile column's west edge. */
export const tileLon = (x: number, z: number): number => (x / 2 ** z) * 360 - 180;

/** Latitude of a tile row's north edge. */
export function tileLat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (Math.atan(Math.sinh(n)) * 180) / Math.PI;
}

/** Fetches a tile's bytes by XYZ coordinates, or null where the archive has none. */
export type TileReader = (z: number, x: number, y: number) => Uint8Array | null;

/** The decoded height at a point, or null if its tile isn't in the archive. */
export function elevationAt(read: TileReader, z: number, lon: number, lat: number): number | null {
  const [fx, fy] = lonLatToTile(lon, lat, z);
  const [x, y] = [Math.floor(fx), Math.floor(fy)];
  const data = read(z, x, y);
  if (data === null) return null;
  const { width, height, metres } = decodeTerrarium(data);
  const px = Math.min(Math.floor((fx - x) * width), width - 1);
  const py = Math.min(Math.floor((fy - y) * height), height - 1);
  return metres[py * width + px];
}

/**
 * The highest decoded point within radiusKm of a point, looking only in the
 * point's own tile. Summit coordinates needn't be exact. Null only where the
 * archive has no tile there.
 */
export function highestNear(read: TileReader, z: number, lon: number, lat: number, radiusKm: number): number | null {
  const [fx, fy] = lonLatToTile(lon, lat, z);
  const [x, y] = [Math.floor(fx), Math.floor(fy)];
  const data = read(z, x, y);
  if (data === null) return null;
  const { width, height, metres } = decodeTerrarium(data);
  const kmPerTile = (40075 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
  const [cx, cy] = [(fx - x) * width, (fy - y) * height];
  const [rx, ry] = [radiusKm / (kmPerTile / width), radiusKm / (kmPerTile / height)];
  // The pixel under the point always counts, even where pixels are coarser than the radius.
  let best: number | null = metres[Math.min(Math.floor(cy), height - 1) * width + Math.min(Math.floor(cx), width - 1)];
  for (let py = Math.max(0, Math.floor(cy - ry)); py < Math.min(height, Math.floor(cy + ry) + 1); py++) {
    for (let px = Math.max(0, Math.floor(cx - rx)); px < Math.min(width, Math.floor(cx + rx) + 1); px++) {
      if (((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 <= 1) {
        const v = metres[py * width + px];
        best = best === null ? v : Math.max(best, v);
      }
    }
  }
  return best;
}

/**
 * The largest step between neighbouring pixels, ignoring the 0 m fill.
 * Resampling encoded terrarium corrupts heights at 256 m boundaries, which
 * shows up as jumps of 100 m or more between adjacent pixels.
 */
export function maxJump({ width, height, metres }: Heights): number {
  let worst = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = metres[y * width + x];
      if (v === 0) continue;
      const right = x + 1 < width ? metres[y * width + x + 1] : 0;
      const below = y + 1 < height ? metres[(y + 1) * width + x] : 0;
      if (right !== 0) worst = Math.max(worst, Math.abs(right - v));
      if (below !== 0) worst = Math.max(worst, Math.abs(below - v));
    }
  }
  return worst;
}

/** A small deterministic PRNG (mulberry32), so the spike scan samples the same tiles every run. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Up to `count` items, chosen without replacement by a seeded shuffle. */
export function sample<T>(items: T[], count: number, seed = 0): T[] {
  const random = seededRandom(seed);
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(count, copy.length));
}
