import type { PrintPrefs } from "@/lib/print/settings";
import type { BoardBox, WordSearchPuzzle, WordSearchRevision } from "@/lib/wordSearch/types";
import type { SeekCheck, SeekDifficulty, SeekItemWithImage } from "@/lib/seek/types";
import type { GeneratedSheet } from "@/lib/session/types";

export { PHOTO_UPLOAD_MAX_BYTES } from "@/lib/photo/payloadBudget";
export const PHOTO_MAX_CORRECTIONS = 3;
export const PHOTO_MAX_CORRECTION_CHARS = 200;

/** Pixel size measured on the client at upload; a hint when the server can't read the bytes. */
export type PhotoImageSizeHint = { width: number; height: number };

export type PhotoColoringGenerateRequest = {
  photoDataUrl: string;
  printPrefs: PrintPrefs;
  image?: PhotoImageSizeHint;
  /**
   * The page's shape when it should differ from the photo's: the page is drawn straight onto that
   * canvas, recomposing the scene, with no reframed photo made first.
   */
  pageOrientation?: ReframeTarget;
  /** The album's design theme (already sanitized by the server). Only set for a new page. */
  designTheme?: string | null;
  /** Seek & Find items to hide on this page, with their reference images (library albums only). */
  seekItems?: SeekItemWithImage[];
  /** The book's Seek & Find difficulty: how well the items are camouflaged in the scene. */
  seekDifficulty?: SeekDifficulty | null;
  /** When the request started (ms since epoch); the Seek & Find redraw is skipped once too much of the time budget is gone. */
  seekStartedAt?: number;
  /**
   * Word Search: the puzzle to lay onto the page's blank board. The word theme is deliberately not
   * here: it only shapes the words, never the drawing (the design theme above does that).
   */
  wordSearch?: { puzzle: WordSearchPuzzle } | null;
};

/** A drawn coloring sheet; for a Seek & Find page, also what the check found on it; for a Word Search page, its puzzle and board. */
export type PhotoSheetResult = GeneratedSheet & { seekCheck?: SeekCheck; wordSearch?: WordSearchRevision };

/** Sent back when a photo that is already upright is offered for a portrait version. */
export const PHOTO_NOT_LANDSCAPE_MESSAGE = "This photo is already portrait.";

/** Sent back when a photo that is already wide is offered for a landscape version. */
export const PHOTO_NOT_PORTRAIT_MESSAGE = "This photo is already landscape.";

/** Title of an AI portrait version in a photo's version rail. */
export const PORTRAIT_VERSION_TITLE = "Portrait photo";
/** Title of an AI landscape version in a photo's version rail. */
export const LANDSCAPE_VERSION_TITLE = "Landscape photo";

/** Which way a photo is reframed to. */
export type ReframeTarget = "portrait" | "landscape";

/** Reads a page shape from a request body; anything else is no shape. */
export function parseReframeTarget(value: unknown): ReframeTarget | undefined {
  return value === "portrait" || value === "landscape" ? value : undefined;
}

export function reframeVersionTitle(target: ReframeTarget): string {
  return target === "landscape" ? LANDSCAPE_VERSION_TITLE : PORTRAIT_VERSION_TITLE;
}

/** The refusal for a photo that is already the shape asked for. */
export function alreadyOrientedMessage(target: ReframeTarget): string {
  return target === "landscape" ? PHOTO_NOT_PORTRAIT_MESSAGE : PHOTO_NOT_LANDSCAPE_MESSAGE;
}

export type PhotoPortraitRequest = {
  photoDataUrl: string;
  image?: PhotoImageSizeHint;
  /** The shape to reframe to; portrait when left out. */
  target?: ReframeTarget;
};

/** A photo the image model produced (not a coloring sheet). */
export type GeneratedPhoto = {
  imageDataUrl: string;
  mimeType: string;
  width: number;
  height: number;
};

export type PhotoColoringCorrectRequest = {
  photoDataUrl: string;
  image?: PhotoImageSizeHint;
  sheetDataUrl: string;
  corrections: string[];
  printPrefs: PrintPrefs;
  /** The shape of the page being edited, when it differs from the photo's (see the generate request). */
  pageOrientation?: ReframeTarget;
  /** Seek & Find items hidden on the sheet being edited; they must stay. */
  seekItems?: SeekItemWithImage[];
  /** When the request started (ms since epoch); see the generate request. */
  seekStartedAt?: number;
  /** Word Search: the puzzle on the sheet being edited and its board, so the board is kept blank and refilled. */
  wordSearch?: { puzzle: WordSearchPuzzle; box: BoardBox } | null;
};
