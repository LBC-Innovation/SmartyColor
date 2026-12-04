import type { BookBindingId } from "@/lib/print/bookBindings";
import type { PageFit } from "@/lib/print/pageLayout";
import type { Orientation } from "@/lib/print/settings";

export type PrintRotation = 0 | 90 | 180 | 270;

/** One rendered coloring sheet of a photo, any of which the book could print. */
export type BookWizardSheetVersion = {
  revisionId: string;
  title: string;
  /** Short-lived URL for a screen-sized picture of the sheet. */
  imageUrl: string;
  orientation: Orientation;
  createdAt: string;
};

export type BookWizardPhotoPage = {
  id: string;
  kind: "photo";
  sourceProjectId: string;
  sourceProjectName: string;
  photoId: string;
  /** Cloud library revision backing this page (absent for guest libraries). */
  revisionId?: string;
  title: string;
  imageDataUrl: string;
  /** Where the original color photo lives (cloud libraries), for the cover. */
  photoSource?: { storagePath: string; url: string };
  sheetOrientation: Orientation;
  rotation: PrintRotation;
  /** Mirrored left-to-right on the printed (portrait) page. */
  mirrored?: boolean;
  /** Framed inside the margin (default) or filling the page edge to edge. Set for the whole book. */
  fit?: PageFit;
  /** Newest AI portrait version of the photo (cloud libraries), which a portrait sheet is drawn from. */
  portraitRevisionId?: string;
  /** Every coloring sheet drawn for the photo, oldest first (cloud libraries). */
  sheetVersions?: BookWizardSheetVersion[];
};

/** A photo in a chosen album with no coloring sheet yet: shown in the wizard, but it can't print. */
export type BookWizardPendingPhoto = {
  /** The id its page will have once it has a sheet. */
  id: string;
  sourceProjectId: string;
  sourceProjectName: string;
  photoId: string;
  title: string;
  /** Short-lived URL for a picture of the photo. */
  imageUrl: string;
  orientation: Orientation;
  /** The photo version a new sheet is drawn from, when that is a portrait version rather than the upload. */
  sourceRevisionId?: string;
  portraitRevisionId?: string;
};

export type BookWizardBlankPage = {
  id: string;
  kind: "blank";
  /** "lined" is a ruled writing page; anything else is an empty page. */
  variant?: "plain" | "lined";
  /**
   * Added automatically to meet the binding's page count. These come and go as
   * the book changes; pages the user inserts are never auto.
   */
  auto?: boolean;
  /** The back of the page before it, printed one-sided: empty, or lined when the customer picks lined backs. */
  back?: boolean;
};

/** The gift note, printed on its own page at the front of the book. Never stored in the page list itself. */
export type BookWizardNotePage = {
  id: string;
  kind: "note";
  text: string;
};

/**
 * A Seek & Find front page: the game's item list, built by the server from the pages after it (see
 * `useSeekFront`). It follows the gift note and leads the pictures, and counts as a page for the
 * format and the price. `index` is its place among the front pages (1, 2, ...).
 */
export type BookWizardSeekPage = {
  id: string;
  kind: "seek";
  index: number;
  /** Picture of the page for the checkout and proof; absent until the preview has loaded. */
  previewUrl?: string;
};

/**
 * A Word Search answer-key page, built by the server from the puzzles on the pages being printed
 * (see `useWordKey`). It sits after the pictures and counts as a page for the format and the price.
 */
export type BookWizardWordKeyPage = {
  id: string;
  kind: "wordKey";
  index: number;
  previewUrl?: string;
};

export type BookWizardPage =
  | BookWizardPhotoPage
  | BookWizardBlankPage
  | BookWizardNotePage
  | BookWizardSeekPage
  | BookWizardWordKeyPage;

export type BookPagePlan = {
  contentPages: BookWizardPhotoPage[];
  blankPages: BookWizardBlankPage[];
  /** Every printed page, in order, including blank and lined ones (and blank backs). */
  allPages: BookWizardPage[];
  /** Printed sides: what the printer counts and charges for. */
  totalPages: number;
  /** Pages the customer sees: every page, or with blank backs, every front. */
  frontCount: number;
  /** Empty backs added so each page prints on its own sheet; 0 when printing both sides. */
  blankBackCount: number;
  photoCount: number;
  /** All non-photo pages: auto padding plus any the user inserted. */
  blankCount: number;
  /** Blank pages added automatically to satisfy the binding. */
  paddingCount: number;
};

export type BookWizardDraft = {
  bindingId: BookBindingId;
  selectedProjectIds: string[];
  plan: BookPagePlan;
};
