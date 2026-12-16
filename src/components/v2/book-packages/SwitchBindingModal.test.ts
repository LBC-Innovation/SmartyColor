import { describe, expect, it } from "vitest";
import { bindingNoun, packageSwitchNeedsAsking } from "@/components/v2/book-packages/SwitchBindingModal";

describe("packageSwitchNeedsAsking", () => {
  it("switches to a cheaper or same-priced binding without asking", () => {
    expect(packageSwitchNeedsAsking("saddle_stitch", 800, 1200)).toBe(false);
    expect(packageSwitchNeedsAsking("saddle_stitch", 1200, 1200)).toBe(false);
  });
  it("asks before a dearer binding, a download, or when a price is unknown", () => {
    expect(packageSwitchNeedsAsking("coil_bound", 1500, 1200)).toBe(true);
    expect(packageSwitchNeedsAsking("digital", 0, 1200)).toBe(true);
    expect(packageSwitchNeedsAsking("walgreens", 0, 1200)).toBe(true);
    expect(packageSwitchNeedsAsking("coil_bound", null, 1200)).toBe(true);
    expect(packageSwitchNeedsAsking("coil_bound", 900, null)).toBe(true);
  });
});

describe("bindingNoun", () => {
  it("makes a binding label a noun", () => {
    expect(bindingNoun("Spiral bound")).toBe("spiral bound book");
    expect(bindingNoun("Paperback")).toBe("paperback");
  });
});
