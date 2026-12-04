import { describe, expect, it } from "vitest";
import { describeSlotEvent, previewSlotAction } from "./userAlbums";

// The Dec 2026 case: a 20-photo book, 17 pages in it, 19 used (two finished pages deleted).
const book = { includedPages: 20, pagesUsed: 19, includedNow: 17, maxIncluded: 24 };

describe("previewSlotAction (mirrors admin_adjust_package_slots)", () => {
  it("gives back slots held by deleted pages, but no more", () => {
    expect(previewSlotAction(book, "give_back", 2)).toEqual({ includedPages: 20, pagesUsed: 17, remaining: 3 });
    expect(previewSlotAction(book, "give_back", 3)).toBeNull();
  });

  it("recounts used slots to the pages in the book", () => {
    expect(previewSlotAction(book, "recount", 0)).toEqual({ includedPages: 20, pagesUsed: 17, remaining: 3 });
    expect(previewSlotAction({ ...book, pagesUsed: 17 }, "recount", 0)).toBeNull();
  });

  it("marks only unused slots used", () => {
    expect(previewSlotAction(book, "take_away", 1)).toEqual({ includedPages: 20, pagesUsed: 20, remaining: 0 });
    expect(previewSlotAction(book, "take_away", 2)).toBeNull();
  });

  it("adds slots up to the binding's limit", () => {
    expect(previewSlotAction(book, "add_slots", 4)?.includedPages).toBe(24);
    expect(previewSlotAction(book, "add_slots", 5)).toBeNull();
  });

  it("removes only unused slots", () => {
    expect(previewSlotAction(book, "remove_slots", 1)).toEqual({ includedPages: 19, pagesUsed: 19, remaining: 0 });
    expect(previewSlotAction(book, "remove_slots", 2)).toBeNull();
  });

  it("refuses amounts outside 1 to 50", () => {
    expect(previewSlotAction(book, "add_slots", 0)).toBeNull();
    expect(previewSlotAction(book, "add_slots", 1.5)).toBeNull();
    expect(previewSlotAction({ ...book, maxIncluded: 500 }, "add_slots", 51)).toBeNull();
  });
});

describe("describeSlotEvent", () => {
  const base = { photoLabel: null, usedDelta: 0, includedDelta: 0 };

  it("names the page when it has one", () => {
    expect(describeSlotEvent({ ...base, kind: "made_page_deleted", photoLabel: "IMG_1.jpeg" })).toBe(
      "Finished page deleted, its slot stays used (IMG_1.jpeg)",
    );
  });

  it("says which way an admin moved the counts", () => {
    expect(describeSlotEvent({ ...base, kind: "admin_adjust_used", usedDelta: -2 })).toBe("Admin gave back 2 slots");
    expect(describeSlotEvent({ ...base, kind: "admin_adjust_used", usedDelta: 1 })).toBe("Admin marked 1 slot used");
    expect(describeSlotEvent({ ...base, kind: "admin_adjust_included", includedDelta: -1 })).toBe(
      "Admin removed 1 slot from the book",
    );
  });

  it("explains an opening balance", () => {
    expect(describeSlotEvent({ ...base, kind: "opening_balance", usedDelta: 2 })).toBe(
      "2 slots used by pages deleted before this history began",
    );
  });

  it("falls back for kinds it doesn't know", () => {
    expect(describeSlotEvent({ ...base, kind: "unlabeled", usedDelta: 1 })).toBe("Slots changed");
  });
});
