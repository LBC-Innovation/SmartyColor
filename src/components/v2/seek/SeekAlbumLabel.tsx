"use client";

import { Search } from "lucide-react";
import { SEEK_STUDIO, seekDifficultyLabel } from "@/content/seekAndFind";
import type { SeekAlbumState } from "@/lib/seek/types";

/**
 * A small "Seek & Find · Easy" label for the album. Opens the settings when the difficulty can
 * still change; otherwise it is plain text with a note that the difficulty is fixed.
 */
export function SeekAlbumLabel({ seek, onOpen }: { seek: SeekAlbumState; onOpen?: () => void }) {
  if (!seek.difficulty) return null;
  const text = `${SEEK_STUDIO.label} · ${seekDifficultyLabel(seek.difficulty)}`;
  const body = (
    <>
      <Search className="h-3.5 w-3.5 text-v2-primary" aria-hidden />
      {text}
    </>
  );
  const cls =
    "inline-flex min-h-8 items-center gap-1.5 rounded-full bg-v2-primary-light/60 px-3 text-xs font-semibold text-v2-ink";
  if (seek.locked || !onOpen) {
    return (
      <span className={cls} title={seek.locked ? SEEK_STUDIO.locked : undefined}>
        {body}
      </span>
    );
  }
  return (
    <button type="button" onClick={onOpen} className={`${cls} hover:bg-v2-primary-light`}>
      {body}
    </button>
  );
}
