import type { BookBindingSpec } from "@/lib/print/bookBindings";
import { displayRotationForPrint } from "@/lib/print/bookPagePlan";
import type { BookWizardPhotoPage } from "@/lib/print/bookWizardTypes";

export { BOOK_TRIM_WIDTH_IN, BOOK_TRIM_HEIGHT_IN } from "@/lib/print/pageLayout";

/** Final rotation of a page's sheet in the book; `pageNumber` (1-based) says which side of the spine it is on. */
export function printRotationForBookPage(
  page: BookWizardPhotoPage,
  binding: BookBindingSpec,
  pageNumber?: number,
): number {
  return displayRotationForPrint(page, binding, pageNumber);
}
