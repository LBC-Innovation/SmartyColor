// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookWizardPage } from "@/lib/print/bookWizardTypes";

const request = vi.fn();
vi.mock("@/lib/api/client", () => ({
  request: (...args: unknown[]) => request(...args),
  isError: (r: { error: unknown }) => r.error != null,
}));

import { useSeekFront } from "@/components/v2/book-order/useSeekFront";

function photo(revisionId: string): BookWizardPage {
  return { id: revisionId, kind: "photo", revisionId } as unknown as BookWizardPage;
}

function answer(frontPageCount: number, difficulty: string | null = "challenging") {
  return { data: { difficulty, title: "Can You Find Them All?", items: [], frontPageCount, previewImages: [] }, error: null };
}

const PAGES = [photo("rev-a"), photo("rev-b")];

beforeEach(() => {
  request.mockReset();
});

describe("useSeekFront", () => {
  it("puts the server's front pages ahead of the pictures", async () => {
    request.mockResolvedValue(answer(2));
    const { result } = renderHook(() => useSeekFront({ enabled: true, pages: PAGES }));
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.seekPages.map((p) => p.index)).toEqual([1, 2]);
    expect(request).toHaveBeenCalledWith(
      "/orders/seek-preview",
      expect.objectContaining({ body: JSON.stringify({ pages: [{ revisionId: "rev-a" }, { revisionId: "rev-b" }] }) }),
    );
  });

  it("gives no front pages for an album without a game", async () => {
    request.mockResolvedValue(answer(0, null));
    const { result } = renderHook(() => useSeekFront({ enabled: true, pages: PAGES }));
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.seekPages).toEqual([]);
  });

  // Regression (Dec 2026): after the server refused the order, refresh() must really ask again,
  // past the 30-second cache, and pick up the pages the first answer missed.
  it("refresh() asks the server again and takes the new answer", async () => {
    request.mockResolvedValueOnce(answer(0)).mockResolvedValueOnce(answer(2));
    const { result } = renderHook(() => useSeekFront({ enabled: true, pages: PAGES }));
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.seekPages).toHaveLength(0);

    act(() => result.current.refresh());
    expect(result.current.settled).toBe(false);
    await waitFor(() => expect(result.current.seekPages).toHaveLength(2));
    expect(result.current.settled).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("is not settled while the check fails, so the book can't be ordered", async () => {
    request.mockResolvedValue({ data: null, error: { message: "down" } });
    const { result } = renderHook(() => useSeekFront({ enabled: true, pages: PAGES }));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.settled).toBe(false);
  });

  it("asks nothing when switched off (guests)", async () => {
    const { result } = renderHook(() => useSeekFront({ enabled: false, pages: PAGES }));
    await new Promise((r) => setTimeout(r, 400));
    expect(request).not.toHaveBeenCalled();
    expect(result.current.settled).toBe(true);
  });
});
