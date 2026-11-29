"use client";

import { TriangleAlert } from "lucide-react";
import { useSeekItems } from "@/components/v2/seek/useSeekItems";
import { SEEK_STUDIO } from "@/content/seekAndFind";
import type { SeekCheck } from "@/lib/seek/types";

/**
 * "Hidden here: Rubber duck, Key": the Seek & Find items on a page, with a warning on any item the
 * shown version's check did not find. Renders nothing when the page has no items.
 */
export function SeekHiddenRow({ itemIds, check }: { itemIds: string[]; check?: SeekCheck | null }) {
  const items = useSeekItems(itemIds);
  if (itemIds.length === 0) return null;
  const missing = new Set((check ?? []).filter((e) => !e.found).map((e) => e.itemId));
  const named = itemIds.filter((id) => items.has(id));
  if (named.length === 0) return null;
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-v2-muted">
      <span className="font-semibold text-v2-ink">{SEEK_STUDIO.hiddenHere}</span>
      {named.map((id, i) => (
        <span key={id} className="inline-flex items-center gap-1">
          {missing.has(id) ? (
            <span title={SEEK_STUDIO.notFound} className="inline-flex items-center gap-1 text-amber-800">
              <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
              <span className="sr-only">{SEEK_STUDIO.notFound}: </span>
            </span>
          ) : null}
          {items.get(id)!.name}
          {i < named.length - 1 ? "," : ""}
        </span>
      ))}
    </p>
  );
}
