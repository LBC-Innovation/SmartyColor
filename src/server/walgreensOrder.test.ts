import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/service", () => ({ getSupabaseAdmin: () => ({}) }));

const { parseWalgreensPages, decodeCoverJpeg } = await import("@/server/digitalBookService");

const photo = (i: number) => ({ kind: "photo", revisionId: `rev-${i}`, rotation: 0 });

describe("Walgreens order page limit", () => {
  it("accepts up to 73 inside pages", () => {
    const result = parseWalgreensPages(Array.from({ length: 73 }, (_, i) => photo(i)));
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(73);
  });

  it("refuses 74 with the plain 75-sheet message", () => {
    const result = parseWalgreensPages(Array.from({ length: 74 }, (_, i) => photo(i)));
    expect(result.data).toBeNull();
    expect(result.error?.code).toBe("PAGE_LIMIT");
    expect(result.error?.message).toContain("75 sheets");
  });

  it("refuses blank backs, since Walgreens prints one side", () => {
    const result = parseWalgreensPages([photo(1), { kind: "blank", variant: "plain", back: true }]);
    expect(result.error?.code).toBe("INVALID_PAGES");
  });
});

describe("cover image from the browser", () => {
  it("accepts a JPEG data URL and refuses anything else", () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]).toString("base64");
    expect(decodeCoverJpeg(`data:image/jpeg;base64,${jpeg}`)).not.toBeNull();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64");
    expect(decodeCoverJpeg(`data:image/jpeg;base64,${png}`)).toBeNull();
    expect(decodeCoverJpeg(`data:image/png;base64,${jpeg}`)).toBeNull();
    expect(decodeCoverJpeg(42)).toBeNull();
  });
});
