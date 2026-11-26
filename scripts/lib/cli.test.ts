// scripts/regions.ts, run the way the shell scripts run it.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { REPO_ROOT } from "./regions.ts";

const CLI = join(REPO_ROOT, "scripts", "regions.ts");
const scratch = mkdtempSync(join(tmpdir(), "regions-cli-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

function regions(args: string[], config?: string) {
  const env = { ...process.env };
  delete env.REGIONS_FILE;
  if (config !== undefined) {
    const file = join(scratch, `regions-${Math.random().toString(36).slice(2)}.yaml`);
    writeFileSync(file, config);
    env.REGIONS_FILE = file;
  }
  const result = spawnSync(process.execPath, [CLI, ...args], { env, encoding: "utf8" });
  return { status: result.status, lines: result.stdout.split("\n").filter(Boolean), stderr: result.stderr };
}

describe("regions.ts", () => {
  it("check lists the regions, marking the test ones", () => {
    const r = regions(["check"]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.lines, [
      "australia",
      "new-zealand",
      "himalaya-karakoram",
      "test-bright (test)",
      "test-kosciuszko (test)",
    ]);
  });

  it("ids follows the selection", () => {
    assert.deepEqual(regions(["ids"]).lines, ["australia", "new-zealand", "himalaya-karakoram"]);
    assert.deepEqual(regions(["ids", "--test"]).lines, ["test-bright", "test-kosciuszko"]);
    assert.deepEqual(regions(["ids", "--region", "test-bright"]).lines, ["test-bright"]);
  });

  it("tiles prints one DEM tile per line", () => {
    const r = regions(["tiles", "--region", "test-kosciuszko"]);
    assert.deepEqual(r.lines, ["Copernicus_DSM_COG_10_S37_00_E148_00_DEM"]);
    assert.equal(regions(["tiles", "--region", "australia"]).lines.length, 1428);
    // Seven rectangles; three overlaps share five cells
    assert.equal(regions(["tiles", "--region", "himalaya-karakoram"]).lines.length, 126);
    assert.equal(regions(["tiles", "--region", "new-zealand"]).lines.length, 182);
  });

  it("box prints west south east north", () => {
    assert.deepEqual(regions(["box", "--test"]).lines, ["146 -38 149 -36"]);
    assert.deepEqual(regions(["box", "--region", "test-bright"]).lines, ["146 -38 147 -36"]);
    assert.deepEqual(regions(["box", "--region", "himalaya-karakoram"]).lines, ["69 26 96 37"]);
  });

  it("archives prints what an environment's upload sends", () => {
    assert.deepEqual(regions(["archives", "production"]).lines, [
      "squiggly.v1.base-global",
      "squiggly.v1.terrain.australia",
      "squiggly.v1.contours.australia",
      "squiggly.v1.terrain.new-zealand",
      "squiggly.v1.contours.new-zealand",
      "squiggly.v1.terrain.himalaya-karakoram",
      "squiggly.v1.contours.himalaya-karakoram",
    ]);
    assert.equal(regions(["archives", "dev"]).lines[0], "squiggly.v1.base-test");
  });

  it("allowlist keeps the still-served names", () => {
    const lines = regions(["allowlist"]).lines;
    assert.ok(lines.includes("squiggly.v1.base-global"));
    assert.ok(lines.includes("squiggly.v1.base"));
    assert.ok(lines.includes("squiggly.v1.terrain"));
    assert.ok(lines.includes("squiggly.v1.contours"));
    assert.ok(lines.includes("squiggly.v1.terrain.test-bright"));
  });

  it("lists the known ids for an unknown region", () => {
    const r = regions(["tiles", "--region", "nz"]);
    assert.equal(r.status, 1);
    assert.deepEqual(r.lines, []);
    assert.match(r.stderr, /unknown region "nz"; the defined regions are: australia, new-zealand, himalaya-karakoram, test-bright, test-kosciuszko/);
  });

  it("fails on a broken config before printing anything", () => {
    const broken = `
regions:
  - { id: australia, name: Australia, rectangles: [[154, -44, 112, -10]] }
`;
    for (const command of ["check", "ids", "tiles", "box", "allowlist"]) {
      const r = regions([command], broken);
      assert.equal(r.status, 1, command);
      assert.deepEqual(r.lines, [], command);
      assert.match(r.stderr, /region "australia": rectangle \[154, -44, 112, -10\] is written backwards/, command);
    }
  });

  it("fails on a missing config", () => {
    const env = { ...process.env, REGIONS_FILE: join(scratch, "missing.yaml") };
    const result = spawnSync(process.execPath, [CLI, "check"], { env, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /can't be read/);
  });

  it("rejects bad usage with exit status 2", () => {
    assert.equal(regions([]).status, 2);
    assert.equal(regions(["nonsense"]).status, 2);
    assert.equal(regions(["archives", "staging"]).status, 2);
    assert.equal(regions(["tiles", "--region", "australia", "extra"]).status, 2);
    assert.equal(regions(["--help"]).status, 0);
  });
});
