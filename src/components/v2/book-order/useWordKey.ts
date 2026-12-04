"use client";

import { useEffect, useMemo, useState } from "react";
import * as api from "@/lib/api/client";
import type { WordKeyPreviewData } from "@/app/api/orders/word-key-preview/route";
import type { BookWizardPage, BookWizardWordKeyPage } from "@/lib/print/bookWizardTypes";

/**
 * Word Search answer-key pages (spike): asked of the server whenever the book's pages change, like
 * the Seek & Find front pages (see `useSeekFront`). They go after the pictures and count toward
 * the format and price. The order carries only `{ kind: "wordKey", index }`; the server rebuilds
 * the key from the printed versions and refuses the order if the count no longer matches.
 */

const DEBOUNCE_MS = 350;

export type WordKey = {
  keyPages: BookWizardWordKeyPage[];
  /** The answer matches the pages as they are now. */
  settled: boolean;
};

export function useWordKey(input: {
  enabled: boolean;
  pages: readonly BookWizardPage[];
  /** Pages printed ahead of the pictures (front pages), for the page numbers on the key. */
  leadingPages: number;
  /** Every page prints alone with an empty back, so printed page numbers step by two. */
  blankBacks: boolean;
}): WordKey {
  const key = useMemo(() => {
    if (!input.enabled) return "";
    const photos = input.pages.flatMap((p) => (p.kind === "photo" && p.revisionId ? [p.revisionId] : []));
    if (photos.length === 0) return "";
    return JSON.stringify(
      photos.map((revisionId, i) => {
        const front = input.leadingPages + i;
        return { revisionId, pageNumber: input.blankBacks ? front * 2 + 1 : front + 1 };
      }),
    );
  }, [input.enabled, input.pages, input.leadingPages, input.blankBacks]);

  const [answer, setAnswer] = useState<{ key: string; data: WordKeyPreviewData } | null>(null);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api
        .request<WordKeyPreviewData>("/orders/word-key-preview", { method: "POST", body: JSON.stringify({ pages: JSON.parse(key) }) })
        .then((result) => {
          if (cancelled || api.isError(result)) return;
          setAnswer({ key, data: result.data });
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key]);

  const data = answer?.data ?? null;
  const keyPages = useMemo<BookWizardWordKeyPage[]>(
    () =>
      Array.from({ length: data?.pageCount ?? 0 }, (_, i) => ({
        id: `word-key-${i + 1}`,
        kind: "wordKey" as const,
        index: i + 1,
        previewUrl: data?.previewImages[i],
      })),
    [data],
  );
  if (!key) return { keyPages: [], settled: true };
  return { keyPages, settled: answer?.key === key };
}
