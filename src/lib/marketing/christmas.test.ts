import { describe, expect, it } from "vitest";
import { christmasCleanupDue, christmasNoticesActive, mayMissChristmas } from "@/lib/marketing/christmas";

describe("Christmas shipping notices", () => {
  it("show through Dec 24 Pacific and stop on Dec 25", () => {
    expect(christmasNoticesActive(new Date("2026-12-25T07:59:00Z"))).toBe(true); // Dec 24, 11:59pm PT
    expect(christmasNoticesActive(new Date("2026-12-25T08:01:00Z"))).toBe(false); // Dec 25, 12:01am PT
    expect(christmasCleanupDue(new Date("2026-12-25T08:01:00Z"))).toBe(true);
    expect(christmasCleanupDue(new Date("2026-12-02T12:00:00Z"))).toBe(false);
  });

  it("warn when the latest delivery date is Dec 24 or later", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    expect(mayMissChristmas("2026-12-23", now)).toBe(false);
    expect(mayMissChristmas("2026-12-24", now)).toBe(true);
    expect(mayMissChristmas("2027-01-04", now)).toBe(true);
    expect(mayMissChristmas(null, now)).toBe(false);
  });

  it("never warn once Christmas has passed", () => {
    expect(mayMissChristmas("2026-12-30", new Date("2026-12-26T12:00:00Z"))).toBe(false);
  });
});
