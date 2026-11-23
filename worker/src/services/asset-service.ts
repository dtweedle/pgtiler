/**
 * Static assets: styles, the coverage file and sprites.
 *
 * Whole-object reads straight from the bucket. Deliberately separate from
 * ArchiveStore: assets are small and read whole, so the archive machinery (ETag
 * memoisation, pmtiles directory caches, ranged reads) has nothing to offer, and
 * every request reads the current object, which is what lets a republished style
 * reach clients within its short Cache-Control lifetime.
 */

import type { ObjectStore } from "../types";

export interface Asset {
  body: ArrayBuffer;
  etag: string;
}

export class AssetService {
  constructor(private store: ObjectStore) {}

  /** The object at `key`, or null if the bucket has none. */
  async get(key: string): Promise<Asset | null> {
    const object = await this.store.get(key);
    if (!object || !("arrayBuffer" in object)) return null;
    return { body: await object.arrayBuffer(), etag: object.etag };
  }
}
