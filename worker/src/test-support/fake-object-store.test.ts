import { describe, expect, it } from "vitest";

import { FakeObjectStore } from "./fake-object-store";

const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: ArrayBuffer) => new TextDecoder().decode(b);

describe("FakeObjectStore.get", () => {
  it("reads the whole object when no range is given, as R2Bucket.get does", async () => {
    const store = new FakeObjectStore().put("styles/a.json", bytes('{"version":8}'), "etag-1");

    const object = await store.get("styles/a.json");

    expect(object?.etag).toBe("etag-1");
    expect(object && "arrayBuffer" in object).toBe(true);
    if (object && "arrayBuffer" in object) expect(text(await object.arrayBuffer())).toBe('{"version":8}');
    expect(store.reads).toEqual([{ key: "styles/a.json", offset: 0, length: 13 }]);
  });

  it("still reads only the requested range when one is given", async () => {
    const store = new FakeObjectStore().put("a.pmtiles", bytes("0123456789"), "etag-1");

    const object = await store.get("a.pmtiles", { range: { offset: 2, length: 3 } });

    if (object && "arrayBuffer" in object) expect(text(await object.arrayBuffer())).toBe("234");
  });
});
