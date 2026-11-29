import type { SeekCheck, SeekDifficulty } from "@/lib/seek/types";

/**
 * What the book's front page and answer key are made from. Pure: the server feeds it the checks of
 * the exact versions an order prints, so the list can never describe pages that aren't in the book.
 */

/** Title used when the album has none. */
export const DEFAULT_SEEK_TITLE = "Can You Find Them All?";

/** The one sentence under the title. */
export const SEEK_FRONT_INSTRUCTION = "Every item below is hidden somewhere in this book. Can you find them all?";

/** Small line beside the QR code. */
export const SEEK_QR_CAPTION = "Stuck? Scan for the answers.";

/** A printed photo page, with what the vision check found on the version being printed. */
export type SeekFrontPageInput = { revisionId: string; seekCheck: SeekCheck | null | undefined };

export type SeekFrontCount = {
  itemId: string;
  count: number;
  /** The drawing the first version listing this item was made with; null for versions without one. */
  imagePath: string | null;
};

export type SeekBox = [number, number, number, number];

export function isSeekBox(box: unknown): box is SeekBox {
  return (
    Array.isArray(box) &&
    box.length === 4 &&
    box.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    box[2] > 0 &&
    box[3] > 0
  );
}

/**
 * Items actually found on the pages being printed, with how many times each is hidden, in the
 * order they first appear in the book. An item the check did not find on a version is left out of
 * that page, so a page that lost its item (or a version swapped for one without it) changes the list.
 * Only entries with a usable box count, exactly the ones the answer key shows, so "x2" always has
 * two answers behind it.
 */
export function seekFrontCounts(pages: readonly SeekFrontPageInput[]): SeekFrontCount[] {
  const order: string[] = [];
  const counts = new Map<string, { count: number; imagePath: string | null }>();
  for (const page of pages) {
    for (const entry of page.seekCheck ?? []) {
      if (!entry || typeof entry.itemId !== "string" || entry.found !== true || !isSeekBox(entry.box)) continue;
      let current = counts.get(entry.itemId);
      if (!current) {
        current = { count: 0, imagePath: null };
        counts.set(entry.itemId, current);
        order.push(entry.itemId);
      }
      current.count += 1;
      if (!current.imagePath && typeof entry.imagePath === "string" && entry.imagePath) current.imagePath = entry.imagePath;
    }
  }
  return order.map((itemId) => ({ itemId, count: counts.get(itemId)!.count, imagePath: counts.get(itemId)!.imagePath }));
}

/** The answer key's finds for one page: every found item that has a usable box. */
export function seekPageFinds(check: SeekCheck | null | undefined): { itemId: string; box: SeekBox }[] {
  const finds: { itemId: string; box: SeekBox }[] = [];
  for (const entry of check ?? []) {
    if (entry?.found === true && isSeekBox(entry.box)) finds.push({ itemId: entry.itemId, box: entry.box });
  }
  return finds;
}

/** Cut the items into front pages of at most `perPage`, keeping their order. */
export function chunkFrontItems<T>(items: readonly T[], perPage: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += perPage) chunks.push(items.slice(i, i + perPage));
  return chunks;
}

/** Answer of POST /api/orders/seek-preview. */
export type SeekPreviewData = {
  /** Null when none of the book's albums is a Seek & Find game. */
  difficulty: SeekDifficulty | null;
  title: string;
  /** Items found on the versions being printed, in the order they first appear. */
  items: { itemId: string; name: string; count: number }[];
  /** Front pages the list needs; the book plan adds this many pages ahead of its pictures. */
  frontPageCount: number;
  /** One picture per front page (PNG data URL), with a placeholder where the QR code will go. */
  previewImages: string[];
};
