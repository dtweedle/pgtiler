import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { REPO_ROOT, loadConfig } from "./regions.ts";
import {
  MASK_EDGE,
  MASK_FILL,
  type Style,
  type StyleSet,
  TEMPLATES,
  generateStyle,
  readTemplate,
  regionsForSet,
} from "./styles.ts";

const config = loadConfig();

function generate(set: StyleSet, host: string, template = "squiggly-outdoor"): Style {
  return generateStyle(readTemplate(template), { set, host, regions: regionsForSet(config, set), templateName: template });
}

/** The archive each source of a given type reads, by TileJSON URL. */
const sourceUrls = (style: Style, type: string) =>
  Object.values(style.sources).filter((s) => s.type === type).map((s) => s.url);

/** Every http(s) URL anywhere in the style. */
function urls(value: unknown): string[] {
  if (typeof value === "string") return /^https?:\/\//.test(value) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(urls);
  if (value && typeof value === "object") return Object.values(value).flatMap(urls);
  return [];
}

describe("the test set's squiggly-outdoor", () => {
  const host = "http://localhost:8787";
  const style = generate("test", host);
  const archiveOfLayer = (id: string) => style.sources[style.layers.find((l) => l.id === id)!.source!].url;

  it("has a hillshade layer per test region, each on its own archive", () => {
    const hillshades = style.layers.filter((l) => l.type === "hillshade");
    assert.deepEqual(hillshades.map((l) => l.id), ["hillshade-test-bright", "hillshade-test-kosciuszko"]);
    assert.equal(archiveOfLayer("hillshade-test-bright"), `${host}/squiggly.v1.terrain.test-bright.json`);
    assert.equal(archiveOfLayer("hillshade-test-kosciuszko"), `${host}/squiggly.v1.terrain.test-kosciuszko.json`);
  });

  it("repeats every contour layer per test region", () => {
    for (const id of ["contour-label", "contours-line"]) {
      assert.equal(archiveOfLayer(`${id}-test-bright`), `${host}/squiggly.v1.contours.test-bright.json`);
      assert.equal(archiveOfLayer(`${id}-test-kosciuszko`), `${host}/squiggly.v1.contours.test-kosciuszko.json`);
      assert.ok(!style.layers.some((l) => l.id === id), `the template's ${id} is replaced`);
    }
  });

  it("keeps repeated layers where the template had them", () => {
    const ids = style.layers.map((l) => l.id);
    assert.equal(ids.indexOf("hillshade-test-kosciuszko"), ids.indexOf("hillshade-test-bright") + 1);
    assert.equal(ids[1], "hillshade-test-bright");
  });

  it("reads the base map from the test base archive", () => {
    assert.equal(style.sources.base.url, `${host}/squiggly.v1.base-test.json`);
  });

  it("has no 3D terrain", () => {
    assert.equal(style.terrain, undefined);
    assert.equal(style.sources.terrain, undefined);
  });

  it("keeps terrain sources terrarium raster-dem at 512 px", () => {
    for (const source of Object.values(style.sources).filter((s) => s.type === "raster-dem")) {
      assert.equal(source.encoding, "terrarium");
      assert.equal(source.tileSize, 512);
    }
  });

  it("draws the mask and its edge directly below the first label layer", () => {
    const ids = style.layers.map((l) => l.id);
    const firstLabel = style.layers.findIndex((l) => l.type === "symbol");
    assert.equal(ids[firstLabel - 2], MASK_FILL);
    assert.equal(ids[firstLabel - 1], MASK_EDGE);
  });

  it("draws the mask with the no-coverage pattern at the same opacity at every zoom", () => {
    const fill = style.layers.find((l) => l.id === MASK_FILL) as Record<string, any>;
    assert.equal(fill.paint["fill-pattern"], "no-coverage");
    assert.equal(fill.paint["fill-opacity"], 0.7);
    assert.deepEqual(fill.filter, ["==", ["get", "kind"], "mask"]);
  });

  it("draws the mask and its edge from z0, with no minimum zoom", () => {
    for (const id of [MASK_FILL, MASK_EDGE]) {
      const layer = style.layers.find((l) => l.id === id) as Record<string, any>;
      assert.equal(layer.minzoom, undefined, id);
    }
    const edge = style.layers.find((l) => l.id === MASK_EDGE) as Record<string, any>;
    assert.equal(edge.paint["line-opacity"], 1);
  });

  it("draws the edge from the region outlines, not the mask polygon", () => {
    const edge = style.layers.find((l) => l.id === MASK_EDGE) as Record<string, any>;
    assert.deepEqual(edge.filter, ["==", ["get", "kind"], "region"]);
  });

  it("reads the coverage file and sprite from the host", () => {
    assert.deepEqual(style.sources.coverage, { type: "geojson", data: `${host}/coverage.geojson` });
    assert.equal(style.sprite, `${host}/sprites/squiggly`);
  });
});

describe("the production set", () => {
  const host = "https://maps.tweed.nz";

  it("points squiggly-outdoor's sources at the host's global base and each production region's archives", () => {
    const style = generate("production", host);
    assert.deepEqual(sourceUrls(style, "vector"), [
      `${host}/squiggly.v1.base-global.json`,
      `${host}/squiggly.v1.contours.australia.json`,
      `${host}/squiggly.v1.contours.new-zealand.json`,
      `${host}/squiggly.v1.contours.himalaya-karakoram.json`,
    ]);
    assert.deepEqual(sourceUrls(style, "raster-dem"), [
      `${host}/squiggly.v1.terrain.australia.json`,
      `${host}/squiggly.v1.terrain.new-zealand.json`,
      `${host}/squiggly.v1.terrain.himalaya-karakoram.json`,
    ]);
  });

  it("names no test region", () => {
    assert.ok(!JSON.stringify(generate("production", host)).includes("test-"));
  });
});

describe("every generated style", () => {
  for (const set of ["production", "dev", "test"] as StyleSet[]) {
    for (const template of TEMPLATES) {
      it(`${set} ${template} only reaches its own host, apart from glyphs`, () => {
        const host = "https://example.test";
        const style = generate(set, host, template);
        const offHost = urls(style).filter((u) => !u.startsWith(`${host}/`) && u !== style.glyphs);
        assert.deepEqual(offHost, []);
      });
    }
  }
});

describe("generate-styles.ts", () => {
  const scratch = mkdtempSync(join(tmpdir(), "generate-styles-"));
  after(() => rmSync(scratch, { recursive: true, force: true }));
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, [join(REPO_ROOT, "scripts", "generate-styles.ts"), ...args], { encoding: "utf8" });

  it("writes the test set at the paths the worker serves", () => {
    const out = join(scratch, "test");
    const r = cli("test", "--out", out);
    assert.equal(r.status, 0, r.stderr);
    for (const path of [
      "styles/squiggly-outdoor.json",
      "styles/hams-outdoor.json",
      "coverage.geojson",
      "sprites/squiggly.json",
      "sprites/squiggly.png",
      "sprites/squiggly@2x.json",
      "sprites/squiggly@2x.png",
    ]) {
      assert.ok(existsSync(join(out, path)), path);
    }
    const style = JSON.parse(readFileSync(join(out, "styles/squiggly-outdoor.json"), "utf8"));
    assert.equal(style.sources.base.url, "http://localhost:8787/squiggly.v1.base-test.json");
  });

  it("puts the dev set on the given host", () => {
    const out = join(scratch, "dev");
    assert.equal(cli("dev", "--host", "https://dev.tweed.nz/", "--out", out).status, 0);
    const style = JSON.parse(readFileSync(join(out, "styles/squiggly-outdoor.json"), "utf8"));
    assert.equal(style.sources["hillshade-test-bright"].url, "https://dev.tweed.nz/squiggly.v1.terrain.test-bright.json");
  });

  it("needs a host for production and dev", () => {
    const r = cli("production", "--out", join(scratch, "x"));
    assert.equal(r.status, 2);
    assert.match(r.stderr, /needs --host/);
  });

  it("rejects an unknown set", () => {
    assert.equal(cli("staging").status, 2);
  });
});
