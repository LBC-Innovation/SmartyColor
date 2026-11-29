/**
 * Seek & Find shared contract. Every part of the feature (item library, page generation, wizard,
 * front page, answer key) builds against these types; change them here only.
 */

export type SeekDifficulty = "easy" | "medium" | "challenging";

export const SEEK_DIFFICULTIES: readonly SeekDifficulty[] = ["easy", "medium", "challenging"];

export function isSeekDifficulty(value: unknown): value is SeekDifficulty {
  return value === "easy" || value === "medium" || value === "challenging";
}

/**
 * How many items a page gets, per difficulty.
 * - easy: exactly 1 on every page.
 * - medium: 1–3 on every page.
 * - challenging: 0–3 on most pages, about 1 in 8 pages empty, about 1 in 10 with 4–6.
 */
export const SEEK_PAGE_RULES: Record<
  SeekDifficulty,
  { min: number; max: number; emptyShare: number; bigShare: number; bigMax: number }
> = {
  easy: { min: 1, max: 1, emptyShare: 0, bigShare: 0, bigMax: 1 },
  medium: { min: 1, max: 3, emptyShare: 0, bigShare: 0, bigMax: 3 },
  challenging: { min: 0, max: 3, emptyShare: 1 / 8, bigShare: 1 / 10, bigMax: 6 },
};

export type SeekItemStatus = "draft" | "approved" | "retired";

/** A library item (row of public.seek_items). */
export type SeekItem = {
  id: string;
  slug: string;
  name: string;
  tags: string[];
  status: SeekItemStatus;
  storagePath: string | null;
};

/** A library item with its reference image, ready to send to the image model or draw on a page. */
export type SeekItemWithImage = SeekItem & { base64: string; mediaType: string };

/**
 * Storage path of an item's reference image in the private "library" bucket. Every drawing gets its
 * own path (the stamp), so a redraw never changes pages, front pages or answer keys made with the
 * earlier drawing; seek_items.storage_path points at the current one.
 */
export function seekItemImagePath(itemId: string, stamp: string | number): string {
  return `_seek/items/${itemId}-${stamp}.png`;
}

/** How an item got onto a page: drawn by the image model, or pasted in by code as a fallback. */
export type SeekPlacementMethod = "drawn" | "composited";

/** One item in a version's vision check (library_sheet_revisions.seek_check). */
export type SeekCheckEntry = {
  itemId: string;
  found: boolean;
  /** [x, y, width, height] as fractions of the page (0..1), top-left origin. Null when not found. */
  box: [number, number, number, number] | null;
  method: SeekPlacementMethod;
  /**
   * The item drawing this version was made and checked with (its storage path). Touch-ups, front
   * pages and answer keys use it, so a later redraw of the item never changes this page's game.
   */
  imagePath?: string | null;
};

export type SeekCheck = SeekCheckEntry[];

/** Album-level Seek & Find state, as the client sees it. */
export type SeekAlbumState = {
  difficulty: SeekDifficulty | null;
  title: string | null;
  /** True once the first page was generated: the difficulty can no longer change. */
  locked: boolean;
};

/** One item on the front page: how many times it is hidden in the printed pages. */
export type SeekFrontItem = { itemId: string; name: string; count: number };

/** Items per front page (the grid holds this many; more items spill onto another front page). */
export const SEEK_ITEMS_PER_FRONT_PAGE = 50;

export function seekFrontPageCount(itemCount: number): number {
  return itemCount <= 0 ? 0 : Math.ceil(itemCount / SEEK_ITEMS_PER_FRONT_PAGE);
}

/** The frozen answer key of one order (seek_answer_keys.snapshot). */
export type SeekAnswerKeySnapshot = {
  version: 1;
  title: string;
  items: { itemId: string; name: string; imagePath: string }[];
  pages: {
    /** 1-based number of the page as printed in the book (front pages included). */
    pageNumber: number;
    revisionId: string;
    /** Path of the printed sheet image in the "library" bucket. */
    imagePath: string;
    rotation: 0 | 90 | 180 | 270;
    mirrored?: boolean;
    finds: { itemId: string; box: [number, number, number, number] }[];
  }[];
};

/** Public path of an answer key; the QR code on the front page points here. */
export function seekAnswerKeyPath(token: string): string {
  return `/answers/${encodeURIComponent(token)}`;
}

/** Feature tag on vision_usage_events rows for Seek & Find albums. */
export const SEEK_COST_FEATURE = "seek";
