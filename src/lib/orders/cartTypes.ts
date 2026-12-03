/**
 * A book the customer started in the order wizard and hasn't ordered yet.
 * The wizard owns the shape of `state`; the server only stores it.
 */

/** A page as the cart remembers it: which one, where it sits, and how it was turned. */
export type BookCartPageEntry =
  | { id: string; kind: "photo"; rotation?: 0 | 90 | 180 | 270; mirrored?: boolean }
  | { id: string; kind: "blank"; variant?: "plain" | "lined"; auto?: boolean };

export type BookCartState = {
  v: 1;
  step: string;
  /** Steps the customer has reached, so they can jump straight back to them. */
  visited: string[];
  selectedProjectIds: string[];
  bindingId: string;
  bindingTouched: boolean;
  pageFit: "framed" | "full";
  pages: BookCartPageEntry[];
  /** Coloring pages taken out of the book. */
  removedIds: string[];
  coverDesign: unknown | null;
  shipDifferent: boolean;
  /** Sent to someone else, with an optional note printed as the first page. Absent on carts saved before gifting. */
  isGift?: boolean;
  giftNote?: string;
};

export type BookCartSummary = {
  id: string;
  title: string;
  step: string;
  bindingId: string | null;
  pageCount: number;
  photoCount: number;
  /** The album the book is made from, or null for carts that don't say. */
  projectId: string | null;
  /** Short-lived URL for a small picture of the first page, when there is one. */
  thumbUrl: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * The album's prepaid book package, while it is unspent (not ordered or refunded). A package
   * shows in the cart from the moment it's bought, even before the order wizard saved anything;
   * removing it from the cart cancels and refunds the package.
   */
  package?: BookCartPackage | null;
};

export type BookCartPackage = {
  codeId: string;
  /** Coloring pages the package pays for. */
  includedPages: number;
  /** Pages already made with it. */
  pagesUsed: number;
  /** Shipping was paid with the package. */
  shippingPrepaid: boolean;
};

/** Cart entries for a prepaid book the wizard hasn't saved yet have this id prefix (no saved cart row). */
export const PACKAGE_CART_PREFIX = "package:";

/** A saved cart row (as opposed to a prepaid book listed from its package alone). */
export function isSavedCart(cart: Pick<BookCartSummary, "id">): boolean {
  return !cart.id.startsWith(PACKAGE_CART_PREFIX);
}

export type BookCart = BookCartSummary & { state: BookCartState };

/** What the wizard sends on every save. */
export type BookCartInput = {
  title: string;
  step: string;
  bindingId: string | null;
  pageCount: number;
  photoCount: number;
  /** Library revision of the first page, for the cart row's picture. */
  thumbRevisionId: string | null;
  state: BookCartState;
};

/**
 * Where "Resume" / "Continue your book" goes: the studio with the cart's album open behind the book
 * (`album` picks it before anything paints, so the last-open album never shows up under the sheet).
 */
export function bookCartHref(cart: Pick<BookCartSummary, "id" | "projectId">): string {
  const params = new URLSearchParams();
  if (cart.projectId) params.set("album", cart.projectId);
  if (isSavedCart(cart)) params.set("cart", cart.id);
  params.set("book", "open");
  return `/studio?${params.toString()}`;
}

/** Fired on window whenever this tab saves or deletes a cart, so the header can refresh. */
export const BOOK_CARTS_CHANGED_EVENT = "cm:book-carts-changed";
