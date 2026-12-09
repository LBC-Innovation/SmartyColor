import { describe, expect, it } from "vitest";
import { shippedEmailWindow, startOfDayInZone } from "@/lib/orders/shippedEmailWindow";

const NY = "America/New_York";

describe("startOfDayInZone", () => {
  it("finds New York midnight in winter (UTC-5)", () => {
    expect(startOfDayInZone(new Date("2026-12-09T14:00:00Z"), NY).toISOString()).toBe("2026-12-09T05:00:00.000Z");
  });
  it("finds New York midnight in summer (UTC-4)", () => {
    expect(startOfDayInZone(new Date("2026-07-09T14:00:00Z"), NY).toISOString()).toBe("2026-07-09T04:00:00.000Z");
  });
  it("uses the New York day, not the UTC day, late in the evening", () => {
    // 11pm Dec 8 in New York is already Dec 9 in UTC.
    expect(startOfDayInZone(new Date("2026-12-09T04:00:00Z"), NY).toISOString()).toBe("2026-12-08T05:00:00.000Z");
  });
  it("handles the day clocks spring forward", () => {
    expect(startOfDayInZone(new Date("2026-03-08T18:00:00Z"), NY).toISOString()).toBe("2026-03-08T05:00:00.000Z");
  });
});

describe("shippedEmailWindow", () => {
  it("covers the three previous New York days and stops at today's midnight", () => {
    const { from, to } = shippedEmailWindow(new Date("2026-12-09T14:00:00Z"), NY);
    expect(to.toISOString()).toBe("2026-12-09T05:00:00.000Z");
    expect(from.toISOString()).toBe("2026-12-06T05:00:00.000Z");
  });
  it("includes yesterday evening's shipments and leaves today's for tomorrow", () => {
    const { from, to } = shippedEmailWindow(new Date("2026-12-09T14:00:00Z"), NY);
    const yesterdayEvening = new Date("2026-12-09T02:00:00Z").getTime(); // 9pm Dec 8 NY
    const thisMorning = new Date("2026-12-09T12:00:00Z").getTime(); // 7am Dec 9 NY
    expect(yesterdayEvening >= from.getTime() && yesterdayEvening < to.getTime()).toBe(true);
    expect(thisMorning < to.getTime()).toBe(false);
  });
});
