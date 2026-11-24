// scripts/check-terrain.ts, run against small MBTiles files made here.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { encodePng } from "./png.ts";
import { REPO_ROOT } from "./regions.ts";

process.removeAllListeners("warning"); // node:sqlite's experimental notice
const { DatabaseSync } = await import("node:sqlite");

const scratch = mkdtempSync(join(tmpdir(), "check-terrain-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

/** A 4×4 terrarium tile, every pixel at `metres` except the given overrides. */
function tile(metres: number, overrides: Record<number, number> = {}): Uint8Array {
  const pixels = new Uint8Array(16 * 3);
  for (let i = 0; i < 16; i++) {
    const v = (overrides[i] ?? metres) + 32768;
    pixels.set([Math.floor(v / 256), Math.floor(v) % 256, 0], i * 3);
  }
  return encodePng({ width: 4, height: 4, channels: 3, pixels });
}

/** An MBTiles holding one z0 tile and the given metadata. */
function mbtiles(name: string, metadata: Record<string, string>, data: Uint8Array): string {
  const path = join(scratch, `${name}.mbtiles`);
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE metadata (name TEXT, value TEXT); CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);");
  for (const [k, v] of Object.entries(metadata)) db.prepare("INSERT INTO metadata VALUES (?, ?)").run(k, v);
  db.prepare("INSERT INTO tiles VALUES (0, 0, 0, ?)").run(data);
  db.close();
  return path;
}

const good = {
  name: "squiggly.v1.terrain.test-kosciuszko",
  attribution: "© Copernicus DEM",
  bounds: "148,-37,149,-36",
};

const check = (...args: string[]) =>
  spawnSync(process.execPath, [join(REPO_ROOT, "scripts", "check-terrain.ts"), ...args], { encoding: "utf8" });

describe("check-terrain.ts", () => {
  it("passes a good build, taking the region from the archive's name", () => {
    const path = mbtiles("good", good, tile(2228));
    const r = check(path);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /Mount Kosciuszko\s+2228\.0 m/);
    assert.match(r.stdout, /No problems found\./);
    assert.doesNotMatch(r.stderr, /ExperimentalWarning/);
  });

  it("leaves the file unchanged", () => {
    const path = mbtiles("unchanged", good, tile(2228));
    const hash = () => createHash("sha256").update(readFileSync(path)).digest("hex");
    const before = hash();
    check(path);
    assert.equal(hash(), before);
  });

  it("flags missing metadata", () => {
    const { attribution, ...rest } = good;
    const r = check(mbtiles("no-attribution", rest, tile(2228)));
    assert.equal(r.status, 1);
    assert.match(r.stdout, /metadata has no attribution/);
  });

  it("flags a summit far from its listed height", () => {
    const r = check(mbtiles("low", good, tile(1500)));
    assert.equal(r.status, 1);
    assert.match(r.stdout, /Mount Kosciuszko decodes to 1500 m, expected ~2228/);
  });

  it("flags a jump between neighbouring pixels", () => {
    const r = check(mbtiles("spike", good, tile(2228, { 5: 1900 })));
    assert.equal(r.status, 1);
    assert.match(r.stdout, /has a 328 m jump between neighbouring pixels/);
  });

  it("reports --at points", () => {
    const r = check(mbtiles("at", good, tile(2228)), "--at", "-36.45,148.26");
    assert.match(r.stdout, /-36\.45,148\.26\s+2228\.0 m/);
  });

  it("names the build command when the region's MBTiles is missing", () => {
    const r = check("--region", "test-kosciuszko", join(scratch, "missing.mbtiles"));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /generate-terrain-tiles\.sh --region test-kosciuszko/);
  });
});
