import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodePng } from "./png.ts";
import { decodeTerrarium, elevationAt, highestNear, lonLatToTile, maxJump, sample, tileLat, tileLon } from "./terrain.ts";

/** A terrarium PNG whose pixels encode the given heights (row-major). */
function terrarium(width: number, height: number, metres: number[]): Uint8Array {
  const pixels = new Uint8Array(width * height * 3);
  metres.forEach((m, i) => {
    const v = m + 32768;
    pixels[i * 3] = Math.floor(v / 256);
    pixels[i * 3 + 1] = Math.floor(v) % 256;
    pixels[i * 3 + 2] = Math.round((v - Math.floor(v)) * 256);
  });
  return encodePng({ width, height, channels: 3, pixels });
}

describe("terrarium decoding", () => {
  it("decodes heights, including sea level and fractions", () => {
    const { metres } = decodeTerrarium(terrarium(2, 2, [0, 2228, -12.5, 1723.25]));
    assert.deepEqual([...metres], [0, 2228, -12.5, 1723.25]);
  });

  it("decodes 0 m as R=128, G=0, B=0", () => {
    const png = encodePng({ width: 1, height: 1, channels: 3, pixels: Uint8Array.from([128, 0, 0]) });
    assert.equal(decodeTerrarium(png).metres[0], 0);
  });
});

describe("tile maths", () => {
  it("round-trips a tile's corner", () => {
    const [fx, fy] = lonLatToTile(tileLon(3711, 12), tileLat(2494, 12), 12);
    assert.ok(Math.abs(fx - 3711) < 1e-9 && Math.abs(fy - 2494) < 1e-9);
  });

  it("puts Bright in the tile the archive has it in", () => {
    const [fx, fy] = lonLatToTile(146.5, -36.5, 12);
    assert.deepEqual([Math.floor(fx), Math.floor(fy)], [3714, 2494]);
  });
});

describe("reading heights", () => {
  // A 4×4 tile at z0 covering the whole world: a 3000 m peak at the third pixel
  // of the second row, sea elsewhere.
  const heights = Array(16).fill(0);
  heights[1 * 4 + 2] = 3000;
  const read = (z: number, x: number, y: number) => (z === 0 && x === 0 && y === 0 ? terrarium(4, 4, heights) : null);

  it("reads the pixel under a point", () => {
    const [lon, lat] = [tileLon(2.5 / 4, 0), tileLat(1.5 / 4, 0)];
    assert.equal(elevationAt(read, 0, lon, lat), 3000);
    assert.equal(elevationAt(read, 0, -170, -60), 0);
  });

  it("finds the highest point nearby, and nothing where the archive has no tile", () => {
    assert.equal(highestNear(read, 0, tileLon(2.2 / 4, 0), tileLat(1.2 / 4, 0), 20000), 3000);
    assert.equal(highestNear(read, 1, 0, 0, 1), null);
  });

  it("counts the pixel under the point where pixels are coarser than the radius", () => {
    assert.equal(highestNear(read, 0, tileLon(2.5 / 4, 0), tileLat(1.5 / 4, 0), 1.5), 3000);
  });
});

describe("spike scan", () => {
  it("measures the largest neighbour jump, ignoring the 0 m fill", () => {
    assert.equal(maxJump({ width: 3, height: 1, metres: Float64Array.from([100, 350, 0]) }), 250);
    assert.equal(maxJump({ width: 2, height: 2, metres: Float64Array.from([0, 900, 0, 0]) }), 0);
  });

  it("samples the same tiles every run", () => {
    const items = Array.from({ length: 50 }, (_, i) => i);
    assert.deepEqual(sample(items, 5), sample(items, 5));
    assert.equal(new Set(sample(items, 5)).size, 5);
    assert.equal(sample(items, 80).length, 50);
  });
});
