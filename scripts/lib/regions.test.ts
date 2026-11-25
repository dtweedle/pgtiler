import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ConfigError,
  SelectionError,
  allowlist,
  cells,
  demTileName,
  demTiles,
  loadConfig,
  outerBox,
  parseConfig,
  parseSelection,
  publishedArchives,
  selectRegions,
} from "./regions.ts";

/** A config with one region, with `rect` and any extra region keys spliced in. */
const oneRegion = (rect: string, extra = "") => `
regions:
  - id: example
    name: Example
    rectangles:
      - ${rect}
${extra}`;

/** The problems a config produces, or [] if it's valid. */
function problemsOf(text: string): string[] {
  try {
    parseConfig(text);
    return [];
  } catch (e) {
    if (e instanceof ConfigError) return e.problems;
    throw e;
  }
}

describe("regions.yaml", () => {
  const config = loadConfig();

  it("defines australia as one rectangle", () => {
    const australia = config.regions.find((r) => r.id === "australia");
    assert.deepEqual(australia?.rectangles, [[112, -44, 154, -10]]);
    assert.equal(australia?.test, false);
  });

  it("defines the two test regions", () => {
    const test = config.regions.filter((r) => r.test);
    assert.deepEqual(test.map((r) => r.id), ["test-bright", "test-kosciuszko"]);
    assert.deepEqual(test[0].rectangles, [[146, -38, 147, -36], [146, -37, 147, -36]]);
    assert.deepEqual(test[1].rectangles, [[148, -37, 149, -36]]);
  });

  it("keeps the old archive names served", () => {
    assert.deepEqual(config.stillServed, ["squiggly.v1.base", "squiggly.v1.terrain", "squiggly.v1.contours"]);
  });

  it("covers exactly three DEM tiles with the test regions", () => {
    const tiles = demTiles(selectRegions(config, { test: true }));
    assert.deepEqual(tiles, [
      "Copernicus_DSM_COG_10_S38_00_E146_00_DEM",
      "Copernicus_DSM_COG_10_S37_00_E146_00_DEM",
      "Copernicus_DSM_COG_10_S37_00_E148_00_DEM",
    ]);
  });

  it("covers 1,428 DEM tiles with australia", () => {
    assert.equal(demTiles(selectRegions(config, { region: "australia" })).length, 1428);
  });

  it("puts the test regions in 146–149°E, 38–36°S", () => {
    assert.deepEqual(outerBox(selectRegions(config, { test: true })), [146, -38, 149, -36]);
  });
});

describe("validation", () => {
  it("accepts a minimal region", () => {
    assert.deepEqual(problemsOf(oneRegion("[146, -38, 147, -36]")), []);
  });

  it("names the region and the rectangle written backwards", () => {
    const problems = problemsOf(oneRegion("[154, -44, 112, -10]"));
    assert.equal(problems.length, 1);
    assert.match(problems[0], /region "example": rectangle \[154, -44, 112, -10\] is written backwards/);
  });

  it("rejects south >= north", () => {
    assert.match(problemsOf(oneRegion("[146, -36, 147, -38]"))[0], /south \(-36\) must be less than north \(-38\)/);
  });

  it("names a duplicate id", () => {
    const text = `
regions:
  - { id: australia, name: A, rectangles: [[112, -44, 154, -10]] }
  - { id: australia, name: B, rectangles: [[112, -44, 154, -10]] }
`;
    assert.deepEqual(problemsOf(text), ['region "australia": duplicate id']);
  });

  it("rejects ids that aren't kebab-case", () => {
    const text = `regions:\n  - { id: New_Zealand, name: NZ, rectangles: [[166, -48, 179, -34]] }\n`;
    assert.match(problemsOf(text)[0], /region "New_Zealand": id must be kebab-case/);
  });

  it("rejects a region with no rectangles", () => {
    const text = `regions:\n  - { id: empty, name: Empty, rectangles: [] }\n`;
    assert.deepEqual(problemsOf(text), ['region "empty": needs at least one rectangle']);
  });

  it("rejects fractional corners", () => {
    assert.match(problemsOf(oneRegion("[146.5, -38, 147, -36]"))[0], /whole-degree corners/);
  });

  it("rejects corners outside the world", () => {
    assert.match(problemsOf(oneRegion("[170, -38, 190, -36]"))[0], /-180\.\.180 longitude/);
    assert.match(problemsOf(oneRegion("[10, 80, 20, 86]"))[0], /-85\.\.85 latitude/);
  });

  it("rejects a spot height outside the region", () => {
    const extra = `    spot_heights:\n      - { name: Mount Cook, lat: -43.595, lon: 170.142, height: 3724 }\n`;
    const problems = problemsOf(oneRegion("[146, -38, 147, -36]", extra));
    assert.deepEqual(problems, ['region "example": spot height "Mount Cook" at -43.595, 170.142 is outside the region\'s rectangles']);
  });

  it("rejects a sea point outside the region", () => {
    const extra = `    sea_points:\n      - { name: Tasman Sea, lat: -38.5, lon: 150.5 }\n`;
    assert.match(problemsOf(oneRegion("[146, -38, 147, -36]", extra))[0], /sea point "Tasman Sea" .* outside/);
  });

  it("rejects a spot height without a height", () => {
    const extra = `    spot_heights:\n      - { name: The Horn, lat: -36.77, lon: 146.77 }\n`;
    assert.match(problemsOf(oneRegion("[146, -38, 147, -36]", extra))[0], /needs a name, lat, lon and height/);
  });

  it("rejects unknown keys, so a typo can't silently drop a field", () => {
    const problems = problemsOf(oneRegion("[146, -38, 147, -36]", "    spot_height: []\n"));
    assert.deepEqual(problems, ['region "example": unknown key `spot_height`']);
  });

  it("rejects archive names the worker wouldn't serve", () => {
    const text = oneRegion("[146, -38, 147, -36]") + "still_served:\n  - ../secret\n";
    assert.match(problemsOf(text)[0], /still_served: "\.\.\/secret" isn't a valid archive name/);
  });

  it("reports every problem at once", () => {
    const text = `
regions:
  - { id: a, name: A, rectangles: [[154, -44, 112, -10]] }
  - { id: a, name: B, rectangles: [] }
`;
    assert.equal(problemsOf(text).length, 3);
  });

  it("rejects YAML that doesn't parse", () => {
    assert.match(problemsOf("regions: [")[0], /isn't valid YAML/);
  });
});

describe("selection", () => {
  const config = loadConfig();

  it("takes --region and --test out of the arguments", () => {
    assert.deepEqual(parseSelection(["--region", "australia", "--dry-run"]), {
      selection: { region: "australia" },
      rest: ["--dry-run"],
    });
    assert.deepEqual(parseSelection(["--region=australia"]).selection, { region: "australia" });
    assert.deepEqual(parseSelection(["--test"]).selection, { test: true });
  });

  it("refuses --region with --test, or without an id", () => {
    assert.throws(() => parseSelection(["--test", "--region", "australia"]), SelectionError);
    assert.throws(() => parseSelection(["--region"]), /needs a region id/);
  });

  it("selects one region by id", () => {
    assert.deepEqual(selectRegions(config, { region: "test-kosciuszko" }).map((r) => r.id), ["test-kosciuszko"]);
  });

  it("names the known ids for an unknown region", () => {
    assert.throws(
      () => selectRegions(config, { region: "nz" }),
      /unknown region "nz"; the defined regions are: australia, new-zealand, himalaya-karakoram, test-bright, test-kosciuszko/,
    );
  });

  it("selects every non-test region by default", () => {
    assert.deepEqual(selectRegions(config, {}).map((r) => r.id), ["australia", "new-zealand", "himalaya-karakoram"]);
  });

  it("selects the test regions with --test", () => {
    assert.deepEqual(selectRegions(config, { test: true }).map((r) => r.id), ["test-bright", "test-kosciuszko"]);
  });
});

describe("DEM tiles", () => {
  it("names tiles in every hemisphere as Copernicus does", () => {
    assert.equal(demTileName({ west: 146, south: -37 }), "Copernicus_DSM_COG_10_S37_00_E146_00_DEM");
    assert.equal(demTileName({ west: 7, south: 45 }), "Copernicus_DSM_COG_10_N45_00_E007_00_DEM");
    assert.equal(demTileName({ west: -1, south: -1 }), "Copernicus_DSM_COG_10_S01_00_W001_00_DEM");
    assert.equal(demTileName({ west: 0, south: 0 }), "Copernicus_DSM_COG_10_N00_00_E000_00_DEM");
  });

  it("counts a cell covered by two rectangles once", () => {
    const { regions } = parseConfig(oneRegion("[146, -38, 147, -36]\n      - [146, -37, 147, -36]"));
    assert.equal(cells(regions).length, 2);
  });
});

describe("archives", () => {
  const config = loadConfig();

  it("publishes the test archives to dev and the rest to production", () => {
    assert.deepEqual(publishedArchives(config, "dev"), [
      "squiggly.v1.base-test",
      "squiggly.v1.terrain.test-bright",
      "squiggly.v1.contours.test-bright",
      "squiggly.v1.terrain.test-kosciuszko",
      "squiggly.v1.contours.test-kosciuszko",
    ]);
    assert.deepEqual(publishedArchives(config, "production"), [
      "squiggly.v1.base-global",
      "squiggly.v1.terrain.australia",
      "squiggly.v1.contours.australia",
      "squiggly.v1.terrain.new-zealand",
      "squiggly.v1.contours.new-zealand",
      "squiggly.v1.terrain.himalaya-karakoram",
      "squiggly.v1.contours.himalaya-karakoram",
    ]);
  });

  it("allows every region's archives, both base maps and the still-served names", () => {
    assert.deepEqual(allowlist(config), [
      "squiggly.v1.base-global",
      "squiggly.v1.base-test",
      "squiggly.v1.terrain.australia",
      "squiggly.v1.contours.australia",
      "squiggly.v1.terrain.new-zealand",
      "squiggly.v1.contours.new-zealand",
      "squiggly.v1.terrain.himalaya-karakoram",
      "squiggly.v1.contours.himalaya-karakoram",
      "squiggly.v1.terrain.test-bright",
      "squiggly.v1.contours.test-bright",
      "squiggly.v1.terrain.test-kosciuszko",
      "squiggly.v1.contours.test-kosciuszko",
      "squiggly.v1.base",
      "squiggly.v1.terrain",
      "squiggly.v1.contours",
    ]);
  });

  it("allows a newly added region without any other edit", () => {
    const text = oneRegion("[146, -38, 147, -36]");
    assert.deepEqual(allowlist(parseConfig(text)).slice(2), [
      "squiggly.v1.terrain.example",
      "squiggly.v1.contours.example",
    ]);
  });
});
