import { beforeEach, describe, expect, it, vi } from "vitest";

const summarize = vi.fn();
vi.mock("@/lib/v2/migrateLocalLibrary", () => ({ summarizeLocalLibrary: () => summarize() }));
vi.mock("@/lib/auth/features", () => ({ BOOK_PACKAGES_ENABLED: true }));

import { FIRST_ALBUM_PATH, firstAlbumDestination } from "@/lib/v2/firstAlbum";

describe("firstAlbumDestination", () => {
  beforeEach(() => {
    summarize.mockResolvedValue({ photos: 0 });
  });

  it("sends a new account with no destination to the book choice", async () => {
    expect(await firstAlbumDestination(null)).toBe(FIRST_ALBUM_PATH);
  });

  it.each(["/studio", "/", "/home"])("treats %s as a plain trip and opens the book choice", async (next) => {
    expect(await firstAlbumDestination(next)).toBe(FIRST_ALBUM_PATH);
  });

  it("keeps a specific page the person came from", async () => {
    expect(await firstAlbumDestination("/studio?album=abc")).toBe("/studio?album=abc");
    expect(await firstAlbumDestination("/redeem?code=X")).toBe("/redeem?code=X");
  });

  it("opens the studio when guest pages on this device need moving into the account", async () => {
    summarize.mockResolvedValue({ photos: 3 });
    expect(await firstAlbumDestination(null)).toBe("/studio");
  });
});
