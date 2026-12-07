import { describe, expect, it } from "vitest";
import {
  getBookFormat,
  WALGREENS_FORMAT,
  WALGREENS_MAX_SHEETS,
  walgreensPageLimitMessage,
  withBlankBacks,
} from "@/lib/print/bookBindings";
import { bookFormatFit } from "@/lib/print/bookPagePlan";
import type { PublicPriceList } from "@/lib/pricing/types";
import { walgreensFeeCents } from "@/lib/walgreens/fee";
import { normalizeZip, pickupStoreFromInput } from "@/lib/walgreens/types";

describe("75-sheet limit", () => {
  it("holds 73 inside pages, so the two covers make 75", () => {
    expect(WALGREENS_FORMAT.maxPages + 2).toBe(WALGREENS_MAX_SHEETS);
    expect(bookFormatFit(73, getBookFormat("walgreens")).fits).toBe(true);
    expect(bookFormatFit(74, getBookFormat("walgreens")).fits).toBe(false);
  });

  it("says plainly why a bigger book doesn't fit", () => {
    expect(walgreensPageLimitMessage(73)).toBeNull();
    const message = walgreensPageLimitMessage(80)!;
    expect(message).toContain("75 sheets");
    expect(message).toContain("73 pages");
    expect(message).toContain("leave 7 out");
    expect(message).not.toContain("—");
  });

  it("never gets blank backs (Walgreens prints one side)", () => {
    expect(withBlankBacks(WALGREENS_FORMAT, true)).toBe(WALGREENS_FORMAT);
    expect(getBookFormat("walgreens", true).maxPages).toBe(73);
    expect(getBookFormat("walgreens", true).blankBacks).toBeUndefined();
  });
});

function prices(item: Partial<PublicPriceList["book.walgreens_local"]> | null): PublicPriceList {
  return (item ? { "book.walgreens_local": { listPriceCents: 250, billable: true, ...item } } : {}) as unknown as PublicPriceList;
}

describe("option hidden without a price", () => {
  it("shows the fee when the switch is on and the item is billable and priced", () => {
    expect(walgreensFeeCents(prices({}), true)).toBe(250);
  });

  it("hides with the switch off", () => {
    expect(walgreensFeeCents(prices({}), false)).toBeNull();
  });

  it("hides when the item is missing (migration not applied) or prices haven't loaded", () => {
    expect(walgreensFeeCents(prices(null), true)).toBeNull();
    expect(walgreensFeeCents(null, true)).toBeNull();
  });

  it("hides when the item has no price, is $0, or isn't billable", () => {
    expect(walgreensFeeCents(prices({ listPriceCents: null }), true)).toBeNull();
    expect(walgreensFeeCents(prices({ listPriceCents: 0 }), true)).toBeNull();
    expect(walgreensFeeCents(prices({ billable: false }), true)).toBeNull();
  });
});

describe("zip and store input", () => {
  it("accepts 5-digit and ZIP+4 codes only", () => {
    expect(normalizeZip(" 60601 ")).toBe("60601");
    expect(normalizeZip("60601-1234")).toBe("60601");
    expect(normalizeZip("6060")).toBeNull();
    expect(normalizeZip("abcde")).toBeNull();
    expect(normalizeZip(60601)).toBeNull();
  });

  it("keeps only the store fields we show, and refuses junk", () => {
    expect(pickupStoreFromInput({ name: "x" })).toBeNull();
    expect(pickupStoreFromInput({ storeNumber: "<script>", name: "x" })).toBeNull();
    const store = pickupStoreFromInput({ storeNumber: "1234", name: "Walgreens", street: "1 Main", extra: "dropped", distanceMiles: 2.345 });
    expect(store).toMatchObject({ storeNumber: "1234", name: "Walgreens", street: "1 Main", distanceMiles: 2.3 });
    expect(store).not.toHaveProperty("extra");
  });
});
