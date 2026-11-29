"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "@/lib/api/client";
import type { SeekPreviewData } from "@/lib/seek/frontItems";
import type { BookWizardPage, BookWizardSeekPage } from "@/lib/print/bookWizardTypes";

/**
 * The front page(s) of a Seek & Find book, asked of the server whenever the book's pages or a
 * chosen sheet version change. The list shows only items found on the versions being printed, so
 * it can't be worked out here: the server reads each version's check and answers with the items,
 * how many front pages they need, and a picture of each page. The book plan puts those pages first,
 * so the format fit and the price count them from the start.
 *
 * The order itself carries only `{ kind: "seek", index }` for each page; the server rebuilds the
 * list from the frozen order when it is placed, so nothing here is ever trusted.
 */

const DEBOUNCE_MS = 350;
/** An answer is trusted this long; after that a revisit asks the server again. */
const CACHE_TTL_MS = 30_000;
/** Waits between tries after a failed check: 2s, 5s, 10s, then every 30s until it works. */
const RETRY_DELAYS_MS = [2_000, 5_000, 10_000, 30_000];

export type SeekFront = {
  /** The front pages to put ahead of the pictures (empty while loading, or when the game found nothing). */
  seekPages: BookWizardSeekPage[];
  /** Null until the first answer, and for books that aren't a game. */
  data: SeekPreviewData | null;
  /**
   * The answer matches the pages as they are now. False while a change is being re-checked, and
   * after a failed check: either way the page count isn't known, so the book shouldn't be ordered.
   */
  settled: boolean;
  failed: boolean;
  /** Ask the server again now (the order call found the list different from the one shown). */
  refresh: () => void;
};

const noop = () => {};
const NONE: SeekFront = { seekPages: [], data: null, settled: true, failed: false, refresh: noop };

export function useSeekFront(input: { enabled: boolean; pages: readonly BookWizardPage[] }): SeekFront {
  // The photo pages' sheet versions, in print order. A different version is a different key.
  const revisionKey = useMemo(
    () =>
      input.pages
        .flatMap((p) => (p.kind === "photo" && p.revisionId ? [p.revisionId] : []))
        .join(","),
    [input.pages],
  );
  const key = input.enabled && revisionKey ? revisionKey : "";

  const [answer, setAnswer] = useState<{ key: string; tick: number; data: SeekPreviewData | null; failed: boolean } | null>(null);
  const cache = useRef(new Map<string, { at: number; data: SeekPreviewData }>());
  // Bumped by refresh(): the same pages are checked again, bypassing the cache.
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => {
    cache.current.clear();
    setTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!key) return;
    const cached = cache.current.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      setAnswer({ key, tick, data: cached.data, failed: false });
      return;
    }
    let cancelled = false;
    let timer = 0;
    let failures = 0;
    const load = () => {
      void api
        .request<SeekPreviewData>("/orders/seek-preview", {
          method: "POST",
          body: JSON.stringify({ pages: key.split(",").map((revisionId) => ({ revisionId })) }),
        })
        .then((result) => {
          if (cancelled) return;
          if (api.isError(result)) {
            // Keep the last list on screen; the book just can't be ordered until a check succeeds.
            // The check is retried on its own, slowing down while it keeps failing.
            setAnswer((prev) => ({ key, tick, data: prev?.data ?? null, failed: true }));
            timer = window.setTimeout(load, RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)]);
            failures += 1;
            return;
          }
          cache.current.set(key, { at: Date.now(), data: result.data });
          setAnswer({ key, tick, data: result.data, failed: false });
        });
    };
    timer = window.setTimeout(load, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, tick]);

  const current = key && answer?.key === key && answer.tick === tick ? answer : null;
  // While a change is being re-checked the previous list stays in place, so the page count doesn't flicker.
  const data = answer?.data ?? null;
  const seekPages = useMemo<BookWizardSeekPage[]>(
    () =>
      Array.from({ length: data?.frontPageCount ?? 0 }, (_, i) => ({
        id: `seek-front-${i + 1}`,
        kind: "seek" as const,
        index: i + 1,
        previewUrl: data?.previewImages[i],
      })),
    [data],
  );

  if (!key) return NONE;
  return { seekPages, data, settled: Boolean(current && !current.failed), failed: Boolean(current?.failed), refresh };
}
