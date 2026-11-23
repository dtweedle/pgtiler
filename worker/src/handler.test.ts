/**
 * The HTTP layer, driven through `handleRequest` with fake dependencies.
 *
 * Covers what the service tests deliberately don't: status codes, headers,
 * CORS, conditional requests and the edge cache interaction.
 */

import { beforeAll, describe, expect, it } from "vitest";

import { loadConfig } from "./config";
import { handleRequest, type Deps } from "./handler";
import { ArchiveStore } from "./services/archive-store";
import { AssetService } from "./services/asset-service";
import { MemoryResponseCache } from "./services/tile-cache";
import { TileService } from "./services/tile-service";
import { readArchive } from "./test-support/archives";
import { FakeClock, FakeObjectStore } from "./test-support/fake-object-store";
import type { Env } from "./types";
import { versionCode } from "./utils/version";

const ETAG = "1111111111aaaaaaaaaabbbbbbbbbbcc";
const V = versionCode(ETAG);
const ORIGIN = "https://maps.example.com";
const PRESENT = "6/57/38";

let vectorBytes: Uint8Array;

beforeAll(() => {
  vectorBytes = readArchive("squiggly.v1.base-test");
});

function setup(envOverrides: Partial<Env> = {}) {
  const config = loadConfig({ BUCKET: {} as R2Bucket, ...envOverrides } as Env);
  const objects = new FakeObjectStore().put("base.pmtiles", vectorBytes, ETAG);
  const store = new ArchiveStore(objects, config.archiveTtlMs, new FakeClock());
  const cache = new MemoryResponseCache();

  const deps: Deps = {
    config,
    store,
    tiles: new TileService(store, config),
    assets: new AssetService(objects),
    cache,
  };
  const get = (path: string, init?: RequestInit) =>
    handleRequest(new Request(`${ORIGIN}${path}`, init), deps);

  return { deps, cache, objects, get };
}

describe("routing and errors", () => {
  it("serves the archive index", async () => {
    const { get } = setup();
    const res = await get("/");
    const body = (await res.json()) as { archives: { name: string; tilejson: string }[] };

    expect(res.status).toBe(200);
    expect(body.archives[0]).toEqual({
      name: "base",
      tilejson: `${ORIGIN}/base.json`,
      tiles: `${ORIGIN}/base/{version}/{z}/{x}/{y}`,
    });
  });

  it("404s an unrecognised path", async () => {
    expect((await setup().get("/favicon.ico")).status).toBe(404);
  });

  it("404s an archive outside the allowlist", async () => {
    const { get } = setup({ ALLOWED_ARCHIVES: "something-else" });
    expect((await get("/base.json")).status).toBe(404);
  });

  it("404s a traversal attempt without touching storage", async () => {
    const { get, objects } = setup();
    expect((await get("/..%2F..%2Fetc/6/1/1.mvt")).status).toBe(404);
    expect(objects.reads).toHaveLength(0);
  });

  it("404s an out-of-bounds tile", async () => {
    expect((await setup().get(`/base/${V}/2/99/99.mvt`)).status).toBe(404);
  });

  it("405s a write method", async () => {
    const res = await setup().get("/base.json", { method: "POST" });
    expect(res.status).toBe(405);
  });

  it("answers a CORS preflight", async () => {
    const res = await setup().get("/base.json", { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Access-Control-Max-Age")).toBe("86400");
  });

  it("honours a configured CORS origin", async () => {
    const { get } = setup({ CORS_ORIGIN: "https://app.example.com" });
    const res = await get("/base.json");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example.com");
  });
});

describe("TileJSON responses", () => {
  it("returns a short TTL and the archive ETag", async () => {
    const res = await setup().get("/base.json");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=300");
    expect(res.headers.get("Cache-Control")).not.toContain("immutable");
    expect(res.headers.get("ETag")).toBe(`"${ETAG}"`);
  });
});

describe("tile responses", () => {
  it("serves a versioned tile as immutable", async () => {
    const res = await setup().get(`/base/${V}/${PRESENT}.mvt`);

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("immutable");
    expect(res.headers.get("X-Tile-Version")).toBe(V);
    expect(res.headers.get("X-Tile-Cache")).toBe("miss");
    // Never set Content-Encoding: the edge strips the header but keeps the
    // body encoded, so clients get gzip bytes labelled as plain MVT.
    expect(res.headers.get("Content-Encoding")).toBeNull();
  });

  it("serves an unversioned tile with a short TTL", async () => {
    const res = await setup().get(`/base/${PRESENT}.mvt`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=60");
    expect(res.headers.get("Cache-Control")).not.toContain("immutable");
  });

  it("serves a superseded version with a short TTL", async () => {
    const res = await setup().get(`/base/deadbeef00/${PRESENT}.mvt`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).not.toContain("immutable");
  });

  it("returns 204 for an absent tile", async () => {
    const res = await setup().get(`/base/${V}/6/1/1.mvt`);
    expect(res.status).toBe(204);
    expect(res.headers.get("Cache-Control")).toBeTruthy();
  });

  it("404s an extension the archive does not serve", async () => {
    const res = await setup().get(`/base/${V}/${PRESENT}.png`);
    expect(res.status).toBe(404);
  });
});

describe("edge cache", () => {
  it("stores a tile under its full path and reports a hit on repeat", async () => {
    const { get, cache } = setup();

    const first = await get(`/base/${V}/${PRESENT}.mvt`);
    expect(first.headers.get("X-Tile-Cache")).toBe("miss");
    expect([...cache.entries.keys()]).toEqual([`${ORIGIN}/base/${V}/${PRESENT}.mvt`]);

    const second = await get(`/base/${V}/${PRESENT}.mvt`);
    expect(second.headers.get("X-Tile-Cache")).toBe("hit");
  });

  // Different versions must not collide, or a redeploy would serve mixed bytes.
  it("keys separately per version", async () => {
    const { get, cache } = setup();
    await get(`/base/${V}/${PRESENT}.mvt`);
    await get(`/base/deadbeef00/${PRESENT}.mvt`);
    expect(cache.entries.size).toBe(2);
  });

  it("does not re-read storage on a cache hit", async () => {
    const { get, objects } = setup();
    await get(`/base/${V}/${PRESENT}.mvt`);
    const readsAfterFirst = objects.reads.length;

    await get(`/base/${V}/${PRESENT}.mvt`);
    expect(objects.reads).toHaveLength(readsAfterFirst);
  });
});

describe("static assets", () => {
  const STYLE = '{"version":8,"sources":{}}';
  const STYLE_ETAG = "5715e7a91e";

  function withStyle(envOverrides: Partial<Env> = {}) {
    const ctx = setup(envOverrides);
    ctx.objects.put("styles/squiggly-outdoor.json", new TextEncoder().encode(STYLE), STYLE_ETAG);
    return ctx;
  }

  it("serves a style with its type, TileJSON's cache lifetime, ETag and CORS", async () => {
    const res = await withStyle({ CORS_ORIGIN: "https://app.example.com" }).get("/styles/squiggly-outdoor.json");

    expect(res.status).toBe(200);
    expect(await res.text()).toBe(STYLE);
    expect(res.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300, stale-while-revalidate=3600");
    expect(res.headers.get("ETag")).toBe(`"${STYLE_ETAG}"`);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example.com");
  });

  it("types sprite images and the coverage file by extension", async () => {
    const ctx = setup();
    ctx.objects.put("sprites/squiggly@2x.png", new Uint8Array([137, 80, 78, 71]), "png-etag");
    ctx.objects.put("coverage.geojson", new TextEncoder().encode("{}"), "cov-etag");

    expect((await ctx.get("/sprites/squiggly@2x.png")).headers.get("Content-Type")).toBe("image/png");
    expect((await ctx.get("/coverage.geojson")).headers.get("Content-Type")).toBe("application/geo+json");
  });

  it("304s a matching If-None-Match", async () => {
    const res = await withStyle().get("/styles/squiggly-outdoor.json", {
      headers: { "If-None-Match": `"${STYLE_ETAG}"` },
    });

    expect(res.status).toBe(304);
    expect(await res.text()).toBe("");
    expect(res.headers.get("ETag")).toBe(`"${STYLE_ETAG}"`);
  });

  it("404s a missing asset without caching the answer", async () => {
    const res = await setup().get("/coverage.geojson");

    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("never writes an asset to the edge cache", async () => {
    const { get, cache } = withStyle();
    await get("/styles/squiggly-outdoor.json");

    expect(cache.entries.size).toBe(0);
  });

  it("serves a re-uploaded style on the next request", async () => {
    const ctx = withStyle();
    await ctx.get("/styles/squiggly-outdoor.json");
    ctx.objects.replace("styles/squiggly-outdoor.json", new TextEncoder().encode('{"version":8}'), "new-etag");

    const res = await ctx.get("/styles/squiggly-outdoor.json");
    expect(await res.text()).toBe('{"version":8}');
    expect(res.headers.get("ETag")).toBe('"new-etag"');
  });

  it("doesn't read storage for an unsafe or unknown asset path", async () => {
    const { get, objects } = withStyle();
    for (const path of ["/styles/..evil.json", "/styles/x.pmtiles", "/sprites/x@3x.png"]) {
      expect((await get(path)).status, path).toBe(404);
    }
    expect(objects.reads).toEqual([]);
  });
});

describe("conditional requests", () => {
  it("304s a matching If-None-Match", async () => {
    const { get } = setup();
    const first = await get(`/base/${V}/${PRESENT}.mvt`);
    const etag = first.headers.get("ETag")!;

    // Second call would otherwise hit the edge cache; a fresh setup isolates
    // the revalidation path.
    const fresh = setup();
    const res = await fresh.get(`/base/${V}/${PRESENT}.mvt`, {
      headers: { "If-None-Match": etag },
    });

    expect(res.status).toBe(304);
    expect(res.headers.get("ETag")).toBe(etag);
  });

  it("serves normally when the If-None-Match does not match", async () => {
    const { get } = setup();
    const res = await get(`/base/${V}/${PRESENT}.mvt`, {
      headers: { "If-None-Match": '"stale"' },
    });
    expect(res.status).toBe(200);
  });
});
