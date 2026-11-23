import { describe, expect, it } from "vitest";

import { isTileInBounds, parseRoute } from "./router";

describe("parseRoute", () => {
  it("routes the index", () => {
    expect(parseRoute("/")).toEqual({ kind: "index" });
    expect(parseRoute("")).toEqual({ kind: "index" });
  });

  it("routes TileJSON", () => {
    expect(parseRoute("/squiggly.v1.base.json")).toEqual({
      kind: "tilejson",
      archive: "squiggly.v1.base",
    });
  });

  it("routes a versioned tile", () => {
    expect(parseRoute("/squiggly.v1.base/f1c266e469/8/234/151.mvt")).toEqual({
      kind: "tile",
      archive: "squiggly.v1.base",
      version: "f1c266e469",
      z: 8,
      x: 234,
      y: 151,
      ext: "mvt",
    });
  });

  it("routes an unversioned tile", () => {
    expect(parseRoute("/squiggly.v1.base/8/234/151.mvt")).toEqual({
      kind: "tile",
      archive: "squiggly.v1.base",
      version: null,
      z: 8,
      x: 234,
      y: 151,
      ext: "mvt",
    });
  });

  // A version code and a zoom are both digit-only, so the forms are told apart
  // by segment count. An all-numeric version must not be read as a zoom.
  it("distinguishes an all-numeric version from a zoom", () => {
    const route = parseRoute("/base/1234567890/8/234/151.mvt");
    expect(route).toMatchObject({ kind: "tile", version: "1234567890", z: 8 });
  });

  it("rejects paths that are not routes", () => {
    for (const path of [
      "/squiggly.v1.base/8/234.mvt",
      "/squiggly.v1.base/8/234/151",
      "/squiggly.v1.base/8/234/151.MVT",
      "/a/b/c/d/e/f/8/1/1.mvt",
      "/favicon.ico",
    ]) {
      expect(parseRoute(path).kind, path).toBe("not-found");
    }
  });
});

describe("parseRoute: static assets", () => {
  it("routes a style", () => {
    expect(parseRoute("/styles/squiggly-outdoor.json")).toEqual({
      kind: "asset",
      key: "styles/squiggly-outdoor.json",
      contentType: "application/json; charset=utf-8",
    });
  });

  it("routes the coverage file", () => {
    expect(parseRoute("/coverage.geojson")).toEqual({
      kind: "asset",
      key: "coverage.geojson",
      contentType: "application/geo+json",
    });
  });

  it("routes sprite sheets at 1x and 2x", () => {
    expect(parseRoute("/sprites/squiggly.json")).toEqual({
      kind: "asset",
      key: "sprites/squiggly.json",
      contentType: "application/json; charset=utf-8",
    });
    expect(parseRoute("/sprites/squiggly.png")).toMatchObject({ key: "sprites/squiggly.png", contentType: "image/png" });
    expect(parseRoute("/sprites/squiggly@2x.json")).toMatchObject({ key: "sprites/squiggly@2x.json" });
    expect(parseRoute("/sprites/squiggly@2x.png")).toMatchObject({
      key: "sprites/squiggly@2x.png",
      contentType: "image/png",
    });
  });

  it("never reaches an archive or anything else in the bucket", () => {
    for (const path of [
      "/styles/squiggly.v1.terrain.pmtiles",
      "/styles/x.geojson",
      "/styles/nested/x.json",
      "/sprites/x@3x.png",
      "/sprites/x.svg",
      "/coverage.json.geojson",
      "/squiggly-outdoor.geojson",
    ]) {
      expect(parseRoute(path).kind, path).toBe("not-found");
    }
  });

  it("rejects unsafe names without falling through to another route", () => {
    for (const path of ["/styles/..evil.json", "/styles/a..b.json", "/sprites/.hidden.png", "/styles/-x.json"]) {
      expect(parseRoute(path), path).toEqual({ kind: "not-found" });
    }
  });

  it("leaves TileJSON and tile routes as they were", () => {
    expect(parseRoute("/squiggly.v1.base.json")).toEqual({ kind: "tilejson", archive: "squiggly.v1.base" });
    expect(parseRoute("/squiggly-outdoor.json")).toEqual({ kind: "tilejson", archive: "squiggly-outdoor" });
    expect(parseRoute("/styles/8/234/151.mvt")).toMatchObject({ kind: "tile", archive: "styles" });
  });
});

describe("isTileInBounds", () => {
  it("accepts valid coordinates", () => {
    expect(isTileInBounds(0, 0, 0)).toBe(true);
    expect(isTileInBounds(8, 255, 255)).toBe(true);
  });

  it("rejects coordinates outside the zoom's grid", () => {
    expect(isTileInBounds(0, 1, 0)).toBe(false);
    expect(isTileInBounds(8, 256, 0)).toBe(false);
    expect(isTileInBounds(8, 0, 256)).toBe(false);
  });

  it("rejects absurd zooms", () => {
    expect(isTileInBounds(27, 0, 0)).toBe(false);
  });
});
