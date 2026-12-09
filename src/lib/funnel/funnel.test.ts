// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sent: Array<{ visitorId: string; sessionId: string; events: Array<{ step: string; detail?: unknown }> }> = [];
vi.mock("@/lib/api/client", () => ({
  recordFunnelEvents: (input: (typeof sent)[number]) => {
    sent.push(input);
    return Promise.resolve({ data: { recorded: input.events.length }, error: null });
  },
}));

import { funnel, funnelOnce, resetFunnelForTests, setFunnelSignedIn } from "@/lib/funnel/funnel";
import { cleanFunnelDetail, cleanFunnelEvents, cleanFunnelPath } from "@/lib/funnel/steps";
import { exitAnswers, funnelBars, furthestStage, landingSummary, median } from "@/lib/funnel/report";

describe("funnel tracker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sent.length = 0;
    localStorage.clear();
    sessionStorage.clear();
    resetFunnelForTests();
    window.history.replaceState(null, "", "/");
  });
  afterEach(() => vi.useRealTimers());

  it("holds steps until it knows the visitor is a guest, then sends them in one batch", () => {
    funnel("landing_viewed");
    funnel("cta_tapped", { location: "hero" });
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveLength(0);
    setFunnelSignedIn(false);
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveLength(1);
    expect(sent[0].events.map((e) => e.step)).toEqual(["landing_viewed", "cta_tapped"]);
    expect(sent[0].visitorId).toBe(localStorage.getItem("cm_fvid"));
  });

  it("drops everything but signed_up for a signed-in account", () => {
    funnel("studio_opened");
    funnel("signed_up", { method: "email" });
    setFunnelSignedIn(true);
    vi.advanceTimersByTime(1000);
    expect(sent.flatMap((b) => b.events.map((e) => e.step))).toEqual(["signed_up"]);
    funnel("photos_added", { count: 2 });
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveLength(1);
  });

  it("sends a once-only step once per tab session", () => {
    setFunnelSignedIn(false);
    funnelOnce("studio_opened");
    funnelOnce("studio_opened");
    vi.advanceTimersByTime(1000);
    expect(sent[0].events).toHaveLength(1);
  });

  it("never records admin pages", () => {
    window.history.replaceState(null, "", "/admin/guests");
    setFunnelSignedIn(false);
    funnel("landing_viewed");
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveLength(0);
  });
});

describe("step validation", () => {
  it("keeps only known keys, clamped numbers and short ids", () => {
    expect(cleanFunnelDetail("landing_left", { seconds: 99999.4, depth: 50, name: "Jane", location: "Hero Button" })).toEqual({
      seconds: 3600,
      depth: 50,
    });
    expect(cleanFunnelDetail("cta_tapped", { location: "hero", target: "free" })).toEqual({ location: "hero", target: "free" });
  });

  it("requires a known answer for exit_answer", () => {
    expect(cleanFunnelEvents([{ step: "exit_answer", detail: { answer: "price", where: "studio" } }])).toEqual([
      { step: "exit_answer", path: null, detail: { answer: "price", where: "studio" } },
    ]);
    expect(cleanFunnelEvents([{ step: "exit_answer", detail: { answer: "I hate it" } }])).toEqual([]);
  });

  it("drops unknown steps and strips query strings from paths", () => {
    expect(cleanFunnelEvents([{ step: "hacked" }, { step: "studio_opened", path: "/studio?code=SECRET" }])).toEqual([
      { step: "studio_opened", path: "/studio", detail: null },
    ]);
    expect(cleanFunnelPath("https://evil.example/")).toBeNull();
  });
});

describe("funnel report", () => {
  const v = (steps: string[], extra: Partial<{ landingSeconds: number; maxDepth: number; exitAnswer: string; exitWhere: string }> = {}) => ({
    steps,
    landingSeconds: extra.landingSeconds ?? null,
    maxDepth: extra.maxDepth ?? null,
    exitAnswer: extra.exitAnswer ?? null,
    exitWhere: extra.exitWhere ?? null,
  });

  it("counts a later step as reaching every stage before it", () => {
    expect(furthestStage(v(["landing_viewed"]))).toBe(0);
    expect(furthestStage(v(["studio_opened", "photos_added"]))).toBe(4);
    const bars = funnelBars([v(["landing_viewed"]), v(["cta_tapped"]), v(["studio_opened", "generation_done"])]);
    expect(bars.map((b) => b.visitors)).toEqual([3, 2, 1, 1, 1, 1, 1]);
    expect(bars[1].ofPrevious).toBeCloseTo(66.67, 1);
  });

  it("summarises landing time and depth", () => {
    const s = landingSummary([
      v(["landing_viewed"], { landingSeconds: 4, maxDepth: 25 }),
      v(["landing_viewed"], { landingSeconds: 40, maxDepth: 100 }),
      v(["landing_viewed"]),
      v(["studio_opened"]),
    ]);
    expect(s.viewed).toBe(3);
    expect(s.medianSeconds).toBe(22);
    expect(s.under10s).toBe(50);
    expect(s.depth).toEqual({ 0: 1, 25: 1, 50: 0, 75: 0, 100: 1 });
    expect(median([])).toBeNull();
  });

  it("tallies exit answers by place", () => {
    expect(
      exitAnswers([v([], { exitAnswer: "price", exitWhere: "studio" }), v([], { exitAnswer: "price", exitWhere: "landing" }), v([])]),
    ).toEqual([{ answer: "price", landing: 1, studio: 1, total: 2 }]);
  });
});
