import { describe, expect, it } from "vitest";

import { FakeObjectStore } from "../test-support/fake-object-store";
import { AssetService } from "./asset-service";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("AssetService.get", () => {
  it("returns an object's whole body and its ETag", async () => {
    const store = new FakeObjectStore().put("styles/a.json", bytes('{"version":8}'), "etag-1");

    const asset = await new AssetService(store).get("styles/a.json");

    expect(asset?.etag).toBe("etag-1");
    expect(new TextDecoder().decode(asset?.body)).toBe('{"version":8}');
    expect(store.reads).toEqual([{ key: "styles/a.json", offset: 0, length: 13 }]);
  });

  it("returns null for a key the bucket doesn't have", async () => {
    expect(await new AssetService(new FakeObjectStore()).get("coverage.geojson")).toBeNull();
  });
});
