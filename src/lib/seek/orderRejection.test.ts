import { describe, expect, it } from "vitest";
import {
  SEEK_CHANGED_MESSAGE,
  SEEK_STUCK_MESSAGE,
  nextSeekRejection,
  seekMismatchLogLine,
  seekNotSettledMessage,
} from "@/lib/seek/orderRejection";

describe("nextSeekRejection", () => {
  it("asks the customer to look again on the first refusal", () => {
    expect(nextSeekRejection(0)).toEqual({ count: 1, offerReload: false, message: SEEK_CHANGED_MESSAGE });
  });

  // Regression (Dec 2026): the same "just changed" message came back on all 44 taps.
  it("offers a reload once the refusal repeats, and keeps offering it", () => {
    expect(nextSeekRejection(1)).toEqual({ count: 2, offerReload: true, message: SEEK_STUCK_MESSAGE });
    expect(nextSeekRejection(10).offerReload).toBe(true);
  });
});

describe("seekNotSettledMessage", () => {
  it("only mentions Seek & Find for game books", () => {
    expect(seekNotSettledMessage({ isSeekBook: true, failed: false })).toMatch(/Seek & Find/);
    expect(seekNotSettledMessage({ isSeekBook: true, failed: true })).toMatch(/Seek & Find/);
    expect(seekNotSettledMessage({ isSeekBook: false, failed: false })).not.toMatch(/Seek & Find/);
    expect(seekNotSettledMessage({ isSeekBook: false, failed: true })).not.toMatch(/Seek & Find/);
  });
});

describe("seekMismatchLogLine", () => {
  it("carries both page counts so a stuck customer can be traced", () => {
    const line = seekMismatchLogLine({
      where: "prepareSeekForOrder",
      userId: "u1",
      orderId: "o1",
      sentPages: 0,
      serverPages: 2,
      difficulty: "challenging",
      itemCount: 9,
    });
    expect(line.startsWith("[seek] SEEK_PAGES_CHANGED ")).toBe(true);
    expect(JSON.parse(line.slice("[seek] SEEK_PAGES_CHANGED ".length))).toMatchObject({ sentPages: 0, serverPages: 2 });
  });
});
