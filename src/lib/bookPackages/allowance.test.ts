import { describe, expect, it } from "vitest";
import type { AlbumPurchaseCode } from "@/lib/purchaseCodes/types";
import { packageHeldByDeleted, packageMadeIds } from "./allowance";

function code(pagesUsed: number, photos: AlbumPurchaseCode["photos"]): AlbumPurchaseCode {
  return { pagesUsed, photos } as AlbumPurchaseCode;
}

describe("packageMadeIds", () => {
  it("picks pages the package made, not pages brought in or outside the package", () => {
    const c = code(2, {
      made: { generationsUsed: 1, portraitsUsed: 0 },
      brought: { generationsUsed: 1, portraitsUsed: 0, broughtIn: true },
    });
    expect(packageMadeIds(c, ["made", "brought", "outside"])).toEqual(["made"]);
  });
});

describe("packageHeldByDeleted", () => {
  it("counts used slots no page in the album holds", () => {
    const c = code(19, Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`p${i}`, { generationsUsed: 1, portraitsUsed: 0 }])));
    expect(packageHeldByDeleted(c)).toBe(2);
  });

  it("is never negative", () => {
    expect(packageHeldByDeleted(code(0, { a: { generationsUsed: 1, portraitsUsed: 0 } }))).toBe(0);
  });
});
