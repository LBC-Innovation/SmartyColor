/** A customer's albums for the admin customer drawer, with enough detail to debug one. */

export type AdminAlbumPhoto = {
  id: string;
  position: number;
  fileName: string | null;
  orientation: string | null;
  width: number | null;
  height: number | null;
  createdAt: string;
  /** Someone other than the album owner added it (a shared album). */
  uploadedByOther: boolean;
  /** Coloring page versions made from this photo. */
  sheetCount: number;
  /** Other saved versions, such as portrait crops. */
  otherVersionCount: number;
  editCount: number;
  /** The version shown in the album; null means the original photo is shown. */
  activeVersionKind: string | null;
  /** Where this page stands in the album's pre-paid book; null when the album has none. */
  bookPage: AdminBookPageStatus | null;
};

/**
 * A photo's page in a pre-paid book:
 *   included  the package pays for it (claimed when made)
 *   brought_in included; it came into the album already made
 *   granted   included because an admin chose it
 *   extra_paid outside the package, paid from the wallet
 *   extra     outside the package and not paid for (charged when the book is ordered)
 *   no_page   no coloring page yet, not in the package
 */
export type AdminBookPageStatus = "included" | "brought_in" | "granted" | "extra_paid" | "extra" | "no_page";

/** The pre-paid book (book package or gift purchase code) bound to an album. */
export type AdminAlbumPrepaid = {
  codeId: string;
  code: string;
  /** "package" = the customer bought it; "admin" = a gift purchase code. */
  source: "package" | "admin";
  status: "active" | "void";
  bindingId: string;
  bindingLabel: string;
  /** Pages the book includes, counting pages an admin granted on top. */
  includedPages: number;
  /** The package's counter of slots taken (never goes down when a photo is deleted). */
  pagesUsed: number;
  /** Photos in the album the book includes right now. */
  includedNow: number;
  /** Slots the customer can still use: includedPages − pagesUsed, never below 0. */
  slotsRemaining: number;
  /** Used slots held by pages that were made and since deleted: pagesUsed − includedNow. */
  heldByDeleted: number;
  /** The most slots the book's binding can hold (its page limit), for "add slots". */
  maxIncluded: number;
  /** Pages an admin added on top of the package's size. */
  grantedExtra: number;
  priceCents: number | null;
  paidWith: string | null;
  bookOrderId: string | null;
  refundedAt: string | null;
};

export type AdminAlbum = {
  id: string;
  name: string;
  /** "owner" for their own albums, "member" for one shared with them. */
  role: "owner" | "member";
  shareStatus: string | null;
  createdAt: string;
  updatedAt: string;
  designTheme: string | null;
  storyPhase: string | null;
  hasStory: boolean;
  /** People invited to this album, any status. */
  shareCount: number;
  bookOrderCount: number;
  /** The album's pre-paid book, if it has one. */
  prepaid: AdminAlbumPrepaid | null;
  photos: AdminAlbumPhoto[];
};

export type AdminUserAlbums = {
  albums: AdminAlbum[];
};

/** What an admin can do to a pre-paid book's slots (admin_adjust_package_slots, migration 0063). */
export type PackageSlotAction = "give_back" | "take_away" | "add_slots" | "remove_slots" | "recount";

export const PACKAGE_SLOT_ACTIONS: readonly PackageSlotAction[] = [
  "give_back",
  "take_away",
  "add_slots",
  "remove_slots",
  "recount",
];

/** One entry in a pre-paid book's slot history. */
export type PackageSlotEvent = {
  id: string;
  occurredAt: string;
  kind: string;
  photoId: string | null;
  photoLabel: string | null;
  usedDelta: number;
  includedDelta: number;
  /** Null on rows written from what was already there when the history began. */
  usedAfter: number | null;
  includedAfter: number | null;
  actorName: string | null;
  reason: string | null;
  backfill: boolean;
  /** Extra detail for some kinds, e.g. a binding change's "Stapled booklet → Spiral bound · $3.00 credit". */
  detail?: string | null;
};

export type PackageSlotEventsPage = {
  events: PackageSlotEvent[];
  /** Pass as `before` for the next page; null when there are no older events. */
  nextBefore: string | null;
};

/** One binding a pre-paid book could move to, priced for the admin's change-binding form. */
export type PackageBindingOption = {
  bindingId: string;
  label: string;
  /** Our printing price for this package's pages in this binding (before shipping and tax). */
  printCents: number | null;
  /** Printed pages the package covers in this binding. */
  pageCount: number;
  /** The book's slots fit this binding's page limit. */
  fits: boolean;
  /** The most slots this binding holds for the package. */
  maxIncluded: number;
};

export type PackageBindingQuote = {
  currentBindingId: string;
  currentPrintCents: number | null;
  options: PackageBindingOption[];
  /** Credit already added to the package by earlier binding changes. */
  bindingCreditCents: number;
};

export type PackageBindingChangeResult = {
  fromBindingId: string;
  toBindingId: string;
  /** Credit toward the package (never the wallet): the new binding's extra printing cost. */
  creditCents: number;
  emailSent: boolean;
};

export type PackageSlotsResult = {
  includedPages: number;
  pagesUsed: number;
  pagesInBook: number;
  remaining: number;
};

/**
 * The counts after an action, for the form's preview; null when the database would refuse it.
 * Mirrors the limits in admin_adjust_package_slots().
 */
export function previewSlotAction(
  p: { includedPages: number; pagesUsed: number; includedNow: number; maxIncluded: number },
  action: PackageSlotAction,
  amount: number,
): { includedPages: number; pagesUsed: number; remaining: number } | null {
  let used = p.pagesUsed;
  let included = p.includedPages;
  if (action !== "recount" && (!Number.isInteger(amount) || amount < 1 || amount > 50)) return null;
  switch (action) {
    case "give_back":
      used -= amount;
      if (used < p.includedNow) return null;
      break;
    case "take_away":
      used += amount;
      if (used > included) return null;
      break;
    case "add_slots":
      included += amount;
      if (included > p.maxIncluded) return null;
      break;
    case "remove_slots":
      included -= amount;
      if (included < Math.max(used, p.includedNow, 1)) return null;
      break;
    case "recount":
      if (used === p.includedNow) return null;
      used = p.includedNow;
      break;
  }
  return { includedPages: included, pagesUsed: used, remaining: Math.max(included - used, 0) };
}

/** Plain words for one history entry. */
export function describeSlotEvent(
  e: Pick<PackageSlotEvent, "kind" | "photoLabel" | "usedDelta" | "includedDelta">,
): string {
  const page = e.photoLabel ? ` (${e.photoLabel})` : "";
  const n = (v: number, word: string) => `${Math.abs(v)} ${word}${Math.abs(v) === 1 ? "" : "s"}`;
  switch (e.kind) {
    case "claimed":
      return `Page made with the package${page}`;
    case "released":
      return `Page couldn't be saved, slot given back${page}`;
    case "brought_in":
      return `Page brought in already made${page}`;
    case "brought_in_removed":
      return `Brought-in page left the album, slot given back${page}`;
    case "made_page_deleted":
      return `Finished page deleted, its slot stays used${page}`;
    case "admin_include":
      return e.includedDelta > 0 ? `Admin added a page and grew the book${page}` : `Admin added a page to the book${page}`;
    case "admin_exclude":
      return `Admin took a page out of the book${page}`;
    case "admin_adjust_used":
      return e.usedDelta < 0 ? `Admin gave back ${n(e.usedDelta, "slot")}` : `Admin marked ${n(e.usedDelta, "slot")} used`;
    case "admin_adjust_included":
      return e.includedDelta > 0
        ? `Admin added ${n(e.includedDelta, "slot")} to the book`
        : `Admin removed ${n(e.includedDelta, "slot")} from the book`;
    case "admin_recount":
      return `Admin recounted: ${n(e.usedDelta, "slot")} held by deleted pages given back`;
    case "admin_binding_change":
      return "Admin changed the binding";
    case "opening_balance":
      return `${n(e.usedDelta, "slot")} used by pages deleted before this history began`;
    default:
      return "Slots changed";
  }
}
