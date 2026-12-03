import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DigitalBookPage } from "@/lib/orders/types";

const seekFrontItemsForPages = vi.fn();
vi.mock("@/server/seekFrontPageService", () => ({
  seekFrontItemsForPages: (...args: unknown[]) => seekFrontItemsForPages(...args),
  seekAnswerKeyUrl: (token: string) => `https://example.test/a/${token}`,
}));
vi.mock("@/lib/supabase/service", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("@/server/storage/libraryFiles", () => ({ getObjectBytes: vi.fn(), putObject: vi.fn() }));
vi.mock("sharp", () => ({ default: vi.fn() }));

import { prepareSeekForOrder } from "@/server/seekAnswerKeysService";

function plan(frontPageCount: number) {
  return {
    data: {
      difficulty: "challenging",
      projectId: "album-1",
      title: "Can You Find Them All?",
      items: Array.from({ length: frontPageCount * 6 }, (_, i) => ({ itemId: `i${i}`, name: `Item ${i}`, count: 1, imagePath: "x" })),
      frontPageCount,
      revisions: new Map(),
    },
    error: null,
  };
}

const photos: DigitalBookPage[] = [
  { kind: "photo", revisionId: "rev-a", rotation: 0 },
  { kind: "photo", revisionId: "rev-b", rotation: 0 },
];

beforeEach(() => {
  seekFrontItemsForPages.mockReset();
});

describe("prepareSeekForOrder", () => {
  // The exact Dec 2026 case: a challenging album, but the book was sent with no front pages.
  it("refuses a book whose front pages don't match the server's, and logs both counts", async () => {
    seekFrontItemsForPages.mockResolvedValue(plan(2));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await prepareSeekForOrder({ userId: "u1", orderId: null, pages: photos });

    expect(result.error?.code).toBe("SEEK_PAGES_CHANGED");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('"sentPages":0');
    expect(String(warn.mock.calls[0][0])).toContain('"serverPages":2');
  });

  it("accepts a book that carries the same front pages the server works out", async () => {
    seekFrontItemsForPages.mockResolvedValue(plan(2));
    const pages: DigitalBookPage[] = [{ kind: "seek", index: 1 }, { kind: "seek", index: 2 }, ...photos];

    const result = await prepareSeekForOrder({ userId: "u1", orderId: null, pages });

    expect(result.error).toBeNull();
    expect(result.data?.plan.frontPageCount).toBe(2);
    expect(result.data?.qrUrl).toBeNull();
  });

  it("has nothing to do for an album without a game", async () => {
    seekFrontItemsForPages.mockResolvedValue(plan(0));
    const result = await prepareSeekForOrder({ userId: "u1", orderId: null, pages: photos });
    expect(result).toEqual({ data: null, error: null });
  });
});
