"use client";

import { useEffect, useState } from "react";
import { isError } from "@/lib/api/client";
import { getSeekItemPreviews, type SeekItemPreview } from "@/lib/library/client";

// Names rarely change, so a page-lifetime cache is enough. Image links are short-lived, so only
// the name is relied on after a while; the row shows names only.
const cache = new Map<string, SeekItemPreview>();
const inflight = new Map<string, Promise<void>>();

function load(ids: string[]): Promise<void> {
  const missing = ids.filter((id) => !cache.has(id));
  if (missing.length === 0) return Promise.resolve();
  const key = missing.slice().sort().join(",");
  const existing = inflight.get(key);
  if (existing) return existing;
  const p = getSeekItemPreviews(missing)
    .then((res) => {
      if (!isError(res)) for (const item of res.data) cache.set(item.id, item);
    })
    .catch(() => {})
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Names of Seek & Find items by id, fetched once and cached. Unknown ids are left out until loaded. */
export function useSeekItems(ids: string[]): Map<string, SeekItemPreview> {
  const key = ids.join(",");
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    void load(key.split(",")).then(() => {
      if (alive) setTick((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, [key]);
  const out = new Map<string, SeekItemPreview>();
  for (const id of ids) {
    const item = cache.get(id);
    if (item) out.set(id, item);
  }
  return out;
}
