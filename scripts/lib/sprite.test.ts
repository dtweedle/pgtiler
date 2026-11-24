import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Image, decodePng, encodePng } from "./png.ts";
import { NO_COVERAGE, noCoveragePattern, spriteSheets } from "./sprite.ts";

const pixel = (img: Image, x: number, y: number) =>
  [...img.pixels.subarray((y * img.width + x) * img.channels, (y * img.width + x + 1) * img.channels)];

describe("png", () => {
  it("round-trips RGB and RGBA images", () => {
    for (const channels of [3, 4] as const) {
      const pixels = Uint8Array.from({ length: 5 * 3 * channels }, (_, i) => (i * 37) % 256);
      const image: Image = { width: 5, height: 3, channels, pixels };
      assert.deepEqual(decodePng(encodePng(image)), image);
    }
  });

  it("refuses something that isn't a PNG", () => {
    assert.throws(() => decodePng(Buffer.from("GIF89a")), /not a PNG/);
  });
});

describe("the squiggly sprite", () => {
  const sheets = spriteSheets();

  it("has a 1× and a 2× sheet holding no-coverage", () => {
    assert.deepEqual(sheets.map((s) => s.name), ["squiggly", "squiggly@2x"]);
    assert.deepEqual(sheets[0].json, { [NO_COVERAGE]: { width: 32, height: 32, x: 0, y: 0, pixelRatio: 1 } });
    assert.deepEqual(sheets[1].json, { [NO_COVERAGE]: { width: 64, height: 64, x: 0, y: 0, pixelRatio: 2 } });
  });

  it("decodes each PNG to the size its JSON declares", () => {
    for (const sheet of sheets) {
      const image = decodePng(sheet.png);
      const entry = sheet.json[NO_COVERAGE];
      assert.equal(image.width, entry.width);
      assert.equal(image.height, entry.height);
    }
  });

  it("tiles seamlessly: each edge continues the opposite one", () => {
    for (const pixelRatio of [1, 2] as const) {
      const img = noCoveragePattern(pixelRatio);
      const n = img.width;
      // Side by side, column 0 of the next copy sits at x = n. The hatch runs
      // along x + y, so (n, y) is on the same diagonal as (n - 1, y + 1), and a
      // seamless tile repeats that diagonal's colour at (0, y). Rows likewise.
      for (let y = 0; y < n - 1; y++) {
        assert.deepEqual(pixel(img, 0, y), pixel(img, n - 1, y + 1), `column wrap, row ${y}, @${pixelRatio}x`);
      }
      for (let x = 0; x < n - 1; x++) {
        assert.deepEqual(pixel(img, x, 0), pixel(img, x + 1, n - 1), `row wrap, column ${x}, @${pixelRatio}x`);
      }
    }
  });

  it("has both hatch and wash, so it's visibly a pattern", () => {
    const img = noCoveragePattern(1);
    const colours = new Set(Array.from({ length: img.width }, (_, x) => pixel(img, x, 0).join(",")));
    assert.equal(colours.size, 2);
  });
});
