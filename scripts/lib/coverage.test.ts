import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type MultiPolygon, type Polygon, type Ring, contains, coverage, mask, signedArea } from "./coverage.ts";
import { type Rectangle, type Region, loadConfig, selectRegions } from "./regions.ts";

const region = (id: string, ...rectangles: Rectangle[]): Region => ({
  id,
  name: id,
  test: false,
  rectangles,
  spotHeights: [],
  seaPoints: [],
});

const polygonsOf = (g: Polygon | MultiPolygon): Ring[][] => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);

/** Each ring's corners as a sorted list, for order-independent comparison. */
const corners = (ring: Ring) => ring.slice(0, -1).map((p) => p.join(",")).sort();

/** Every ring wound as RFC 7946 says: outer counter-clockwise, holes clockwise. */
function assertWinding(g: Polygon | MultiPolygon) {
  for (const [outer, ...holes] of polygonsOf(g)) {
    assert.ok(signedArea(outer) > 0, `outer ring ${JSON.stringify(outer)} must be counter-clockwise`);
    for (const hole of holes) assert.ok(signedArea(hole) < 0, `hole ${JSON.stringify(hole)} must be clockwise`);
  }
}

describe("the test coverage file", () => {
  const config = loadConfig();
  const testRegions = selectRegions(config, { test: true });
  const file = coverage(testRegions);
  const maskGeometry = file.features[0].geometry;

  it("is a mask then one feature per region", () => {
    assert.deepEqual(
      file.features.map((f) => f.properties),
      [
        { kind: "mask" },
        { kind: "region", id: "test-bright", name: "Test — Bright" },
        { kind: "region", id: "test-kosciuszko", name: "Test — Kosciuszko" },
      ],
    );
  });

  it("merges test-bright's overlapping rectangles into one hole", () => {
    assert.equal(maskGeometry.type, "Polygon");
    const [, ...holes] = (maskGeometry as Polygon).coordinates;
    assert.equal(holes.length, 2);
    assert.deepEqual(corners(holes[0]), corners([[146, -38], [147, -38], [147, -36], [146, -36], [146, -38]]));
    assert.deepEqual(corners(holes[1]), corners([[148, -37], [149, -37], [149, -36], [148, -36], [148, -37]]));
  });

  it("masks the strip between the two regions", () => {
    assert.ok(contains(maskGeometry, [147.5, -36.5]));
    assert.ok(!contains(maskGeometry, [146.5, -36.5]));
    assert.ok(!contains(maskGeometry, [148.5, -36.5]));
    assert.ok(contains(maskGeometry, [0, 0]));
  });

  it("spans the world to the Web Mercator limit", () => {
    const [world] = (maskGeometry as Polygon).coordinates;
    assert.deepEqual(corners(world), corners([[-180, -85.0511], [180, -85.0511], [180, 85.0511], [-180, 85.0511], [-180, -85.0511]]));
  });

  it("winds every ring as RFC 7946 requires", () => {
    for (const feature of file.features) assertWinding(feature.geometry);
  });

  it("puts Bright inside test-bright's outline", () => {
    const bright = file.features.find((f) => f.properties.kind === "region" && f.properties.id === "test-bright")!;
    assert.ok(contains(bright.geometry, [146.96, -36.73]));
    assert.ok(!contains(bright.geometry, [148.5, -36.5]));
  });
});

describe("the production coverage file", () => {
  const config = loadConfig();
  const file = coverage(selectRegions(config, {}));

  it("has a hole per production region and none for the test regions", () => {
    assert.deepEqual(file.features.map((f) => f.properties.kind === "region" && f.properties.id), [
      false,
      "australia",
      "new-zealand",
      "himalaya-karakoram",
    ]);
    const [, ...holes] = (file.features[0].geometry as Polygon).coordinates;
    assert.equal(holes.length, 3);
    assert.deepEqual(holes[0] && corners(holes[0]), corners([[112, -44], [154, -44], [154, -10], [112, -10], [112, -44]]));
    assert.deepEqual(holes[1] && corners(holes[1]), corners([[166, -48], [179, -48], [179, -34], [166, -34], [166, -48]]));
  });

  it("merges the Himalaya's seven rectangles into one hole that traces them", () => {
    const [, ...holes] = (file.features[0].geometry as Polygon).coordinates;
    const himalaya = holes[2]!;
    // Corners from the rectangles' outer edges: Punjab, Karakoram, western
    // Himalaya, Garhwal, Nepal, Bhutan, and the Darjeeling cell under Nepal's
    // edge. The western Himalaya's west edge at 74°E is inside the Punjab one.
    assert.deepEqual(corners(himalaya), corners([
      [69, 28], [69, 34], [73, 34], [73, 37], [78, 37], [78, 34], [79, 34], [79, 32], [81, 32], [81, 30],
      [96, 30], [96, 26], [88, 26], [88, 27], [80, 27], [80, 29], [78, 29], [78, 31], [75, 31], [75, 28], [69, 28],
    ]));
    assertWinding(file.features[0].geometry as Polygon);
  });
});

describe("mask geometry", () => {
  it("gives two adjoining regions one hole and two outlines", () => {
    const regions = [region("west", [10, 0, 11, 1]), region("east", [11, 0, 12, 1])];
    const file = coverage(regions);
    const [, ...holes] = (file.features[0].geometry as Polygon).coordinates;
    assert.deepEqual(holes.map(corners), [corners([[10, 0], [12, 0], [12, 1], [10, 1], [10, 0]])]);
    assert.equal(file.features.length, 3);
  });

  it("merges an L of overlapping rectangles into one six-cornered hole", () => {
    const g = mask([region("l", [0, 0, 2, 1], [0, 0, 1, 2])]) as Polygon;
    assert.equal(g.coordinates.length, 2);
    assert.equal(g.coordinates[1].length, 7);
    assertWinding(g);
  });

  it("keeps areas touching at a corner as separate holes", () => {
    const g = mask([region("a", [0, 0, 1, 1]), region("b", [1, 1, 2, 2])]) as Polygon;
    assert.equal(g.coordinates.length, 3);
    assertWinding(g);
  });

  it("masks a gap enclosed by a region, with any region inside it cut out again", () => {
    // A 5×5 ring of cells with a 3×3 gap, and one covered cell in the gap's middle.
    const ring = region("ring", [0, 0, 5, 1], [0, 4, 5, 5], [0, 0, 1, 5], [4, 0, 5, 5]);
    const island = region("island", [2, 2, 3, 3]);
    const g = mask([ring, island]);
    assert.equal(g.type, "MultiPolygon");
    assertWinding(g);
    assert.ok(contains(g, [1.5, 1.5]), "the gap is masked");
    assert.ok(!contains(g, [2.5, 2.5]), "the island in the gap isn't");
    assert.ok(!contains(g, [0.5, 0.5]), "the ring isn't");
    assert.ok(contains(g, [-10, -10]), "the world outside is");
  });
});
