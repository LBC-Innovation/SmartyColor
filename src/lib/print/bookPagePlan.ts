import {
  BLANK_BACKS_DEFAULT,
  BOOK_BINDINGS,
  isDigitalFormat,
  PRINT_BINDING_IDS,
  recommendBinding,
  withBlankBacks,
  type BookBindingSpec,
  type BookFormatId,
} from "@/lib/print/bookBindings";
import type { Orientation } from "@/lib/print/settings";
import type {
  BookPagePlan,
  BookWizardBlankPage,
  BookWizardPage,
  BookWizardPhotoPage,
} from "@/lib/print/bookWizardTypes";

export function isAutoBlank(page: BookWizardPage): page is BookWizardBlankPage {
  return page.kind === "blank" && page.auto === true;
}

/** The empty back of a page printed on one side only. */
export function isBlankBack(page: BookWizardPage | null | undefined): page is BookWizardBlankPage {
  return page?.kind === "blank" && page.back === true;
}

/** Id of the blank back behind a page. Stable, so a proof that was checked stays checked. */
export function blankBackId(pageId: string): string {
  return `${pageId}:back`;
}

/** Pages the user chose: photos plus any blank or lined pages they inserted. */
export function contentPageCount(pages: BookWizardPage[]): number {
  return pages.filter((p) => !isAutoBlank(p)).length;
}

function targetPageCount(count: number, binding: BookBindingSpec): number {
  let total = Math.max(count, binding.minPages);
  total = Math.min(total, Math.max(binding.maxPages, count));
  if (binding.pageMultiple > 1) {
    const remainder = total % binding.pageMultiple;
    if (remainder !== 0) total += binding.pageMultiple - remainder;
  }
  return total;
}

/**
 * Most blank padding a format may add and still count as a good fit. Rounding
 * up to a stapled booklet's set of 4 adds up to 3; anything past that is the
 * format's minimum showing through as a stack of empty pages.
 */
const MAX_FIT_PADDING = 3;

function paddingFits(count: number, binding: BookBindingSpec): boolean {
  const padding = targetPageCount(count, binding) - count;
  // A tiny book can't be mostly blank either: 1 page in a 4-page booklet is not a book.
  return count > 0 && padding <= Math.min(MAX_FIT_PADDING, count);
}

export type BookFormatFit = {
  /** The pages fill this format without a pile of blank pages. */
  fits: boolean;
  /** More pages that would make it fit; 0 when it fits or holds too many already. */
  shortBy: number;
  /** More pages than the format can bind. */
  tooMany: boolean;
};

/** Whether a book of `count` chosen pages suits a format. */
export function bookFormatFit(count: number, binding: BookBindingSpec): BookFormatFit {
  if (count > binding.maxPages) return { fits: false, shortBy: 0, tooMany: true };
  if (paddingFits(count, binding)) return { fits: true, shortBy: 0, tooMany: false };
  let needed = Math.max(count, 1);
  while (needed <= binding.maxPages && !paddingFits(needed, binding)) needed += 1;
  return { fits: false, shortBy: needed - count, tooMany: false };
}

/** The format to suggest for `count` pages: a printed book when one fits, else the PDF. */
export function bestFitFormat(count: number, blankBacks = BLANK_BACKS_DEFAULT): BookFormatId {
  const preferred = recommendBinding(count, blankBacks);
  const spec = (id: (typeof PRINT_BINDING_IDS)[number]) => withBlankBacks(BOOK_BINDINGS[id], blankBacks);
  // Nothing chosen yet: keep the usual default rather than judging an empty book.
  if (count === 0 || bookFormatFit(count, spec(preferred)).fits) return preferred;
  return PRINT_BINDING_IDS.find((id) => bookFormatFit(count, spec(id)).fits) ?? "digital";
}

/**
 * Lay the book out. Padding blanks sit in the page list like any other page, so
 * the user can drag them where they want; this only adds or trims them (from the
 * end) so the total satisfies the binding. A binding with blank backs (see
 * `withBlankBacks`) pads in its own page units, then puts an empty back after
 * every page, so each one prints alone on the front of its own sheet.
 */
export function computeBookPagePlan(
  pages: BookWizardPage[],
  binding: BookBindingSpec,
): BookPagePlan {
  const needed = Math.max(
    0,
    targetPageCount(contentPageCount(pages), binding) - contentPageCount(pages),
  );

  const allPages: BookWizardPage[] = [];
  const usedIds = new Set(pages.map((p) => p.id));
  let autoKept = 0;
  for (const page of pages) {
    if (isAutoBlank(page)) {
      if (autoKept >= needed) continue;
      autoKept += 1;
    }
    allPages.push(page);
  }
  let nextAutoId = 1;
  while (autoKept < needed) {
    while (usedIds.has(`auto-blank-${nextAutoId}`)) nextAutoId += 1;
    const id = `auto-blank-${nextAutoId}`;
    usedIds.add(id);
    allPages.push({ id, kind: "blank", auto: true });
    autoKept += 1;
  }

  const frontCount = allPages.length;
  if (binding.blankBacks) {
    const fronts = allPages.splice(0, allPages.length);
    for (const page of fronts) {
      allPages.push(page, { id: blankBackId(page.id), kind: "blank", back: true });
    }
  }

  const contentPages = allPages.filter((p): p is BookWizardPhotoPage => p.kind === "photo");
  const blankPages = allPages.filter((p): p is BookWizardBlankPage => p.kind === "blank");
  return {
    contentPages,
    blankPages,
    allPages,
    totalPages: allPages.length,
    frontCount,
    blankBackCount: allPages.length - frontCount,
    photoCount: contentPages.length,
    blankCount: blankPages.length,
    paddingCount: needed,
  };
}

/** Insert pages after the last user-chosen page, ahead of any trailing padding. */
export function insertAfterContent(
  pages: BookWizardPage[],
  inserted: BookWizardPage[],
): BookWizardPage[] {
  let at = 0;
  pages.forEach((p, i) => {
    if (!isAutoBlank(p)) at = i + 1;
  });
  return [...pages.slice(0, at), ...inserted, ...pages.slice(at)];
}

/** Human-readable reason blank pages were added (for UI copy). */
export function explainBookPagePadding(
  photoCount: number,
  binding: BookBindingSpec,
  plan: Pick<BookPagePlan, "totalPages" | "blankCount">,
): string | null {
  if (plan.blankCount < 1) return null;

  const needsMin = photoCount < binding.minPages;
  const roundedAboveMin =
    binding.pageMultiple > 1 &&
    plan.totalPages > Math.max(photoCount, binding.minPages);

  if (needsMin && roundedAboveMin) {
    return `${plan.blankCount} blank ${plan.blankCount === 1 ? "page" : "pages"} added to reach ${plan.totalPages} pages (minimum ${binding.minPages}, multiple of ${binding.pageMultiple})`;
  }
  if (needsMin) {
    return `${plan.blankCount} blank ${plan.blankCount === 1 ? "page" : "pages"} added to meet the ${binding.minPages}-page minimum`;
  }
  if (roundedAboveMin || (binding.pageMultiple > 1 && plan.totalPages > photoCount)) {
    return `${plan.blankCount} blank ${plan.blankCount === 1 ? "page" : "pages"} added so the book is ${plan.totalPages} pages (multiple of ${binding.pageMultiple})`;
  }
  return `${plan.blankCount} blank ${plan.blankCount === 1 ? "page" : "pages"} added for this binding`;
}

export function effectiveOrientation(page: BookWizardPhotoPage): Orientation {
  const rotated = page.rotation === 90 || page.rotation === 270;
  if (rotated) {
    return page.sheetOrientation === "portrait" ? "landscape" : "portrait";
  }
  return page.sheetOrientation;
}

/**
 * Clockwise turn that puts a sideways (landscape) sheet's top edge against the spine. Page 1 is a
 * right-hand page, so odd pages have the spine on their left (a quarter turn counter-clockwise)
 * and even pages on their right (a quarter turn clockwise). Coloring is easier with the top of the
 * picture toward the binding and its bottom toward the colorer, so this is the default.
 */
export function spineTurnForPage(pageNumber: number): 90 | 270 {
  return pageNumber % 2 === 0 ? 90 : 270;
}

/**
 * Final clockwise rotation of a sheet on its book page. A sheet that already matches the page's
 * shape keeps the page's own rotation. A sideways sheet is turned so its top faces the spine
 * (`spineTurnForPage`), on top of the page's own rotation: a sheet the customer turned upside down
 * in the studio therefore prints with its top toward the outer edge instead, which is how anyone
 * who wants it that way gets it.
 *
 * `pageNumber` is the page's 1-based place in the finished book. Without one the page is taken as
 * a right-hand page, which every picture is while each prints alone on the front of its sheet.
 * PDF formats (print at home, Walgreens) print on one side only, so every page there is a front
 * page and turns the same way whatever its number.
 */
export function displayRotationForPrint(
  page: BookWizardPhotoPage,
  binding: BookBindingSpec,
  pageNumber = 1,
): BookWizardPhotoPage["rotation"] {
  if (effectiveOrientation(page) === binding.requiredOrientation) {
    return page.rotation;
  }
  const side = isDigitalFormat(binding.id) ? 1 : pageNumber;
  return ((page.rotation + spineTurnForPage(side)) % 360) as BookWizardPhotoPage["rotation"];
}

export type BookPageSpread = {
  spreadIndex: number;
  /** Book page number (1-based), right side when open. */
  rightPageNumber: number;
  right: BookWizardPage | null;
  /** Book page number (1-based), left side when open. */
  leftPageNumber: number;
  left: BookWizardPage | null;
};

export function bookSpreadCount(pageCount: number): number {
  if (pageCount < 1) return 0;
  return Math.ceil(pageCount / 2);
}

export function getBookPageSpread(pages: BookWizardPage[], spreadIndex: number): BookPageSpread {
  const rightIndex = spreadIndex * 2;
  const leftIndex = spreadIndex * 2 + 1;
  return {
    spreadIndex,
    rightPageNumber: rightIndex + 1,
    right: pages[rightIndex] ?? null,
    leftPageNumber: leftIndex + 1,
    left: pages[leftIndex] ?? null,
  };
}
