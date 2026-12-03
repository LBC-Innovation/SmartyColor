import { describe, expect, it } from "vitest";
import { buildFulfillmentTimeline } from "@/lib/orders/fulfillmentTimeline";

const base = {
  paidAt: "2026-11-16T17:00:00.000Z",
  submittedToLuluAt: "2026-11-16T17:00:00.000Z",
  shippedAt: null,
  deliveredAt: null,
};

describe("buildFulfillmentTimeline", () => {
  it.each(["canceled", "refunded", "failed"] as const)("ends a %s order at Order placed with nothing in progress", (status) => {
    const steps = buildFulfillmentTimeline({ ...base, status });
    expect(steps.map((s) => s.state)).toEqual(["canceled", "upcoming", "upcoming", "upcoming"]);
    expect(steps[0].occurredAt).toBe(base.paidAt);
    expect(steps.slice(1).every((s) => s.occurredAt === null)).toBe(true);
  });

  it("still shows a paid order's current step", () => {
    const steps = buildFulfillmentTimeline({ ...base, status: "in_production" });
    expect(steps.map((s) => s.state)).toEqual(["complete", "current", "upcoming", "upcoming"]);
  });
});
