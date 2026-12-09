import type { FunnelVisitor } from "@/lib/guests/types";
import type { FunnelStep } from "@/lib/funnel/steps";

/**
 * The admin funnel's stages, in order. A visitor counts as reaching a stage when it took any of the
 * stage's steps or any later stage's steps, so the funnel only ever narrows (someone who opened
 * /studio straight from a bookmark still "tapped a button"). Signing up is reported on its own,
 * because a guest can sign up without making a page.
 */
export const FUNNEL_STAGES: Array<{ id: string; label: string; steps: FunnelStep[] }> = [
  { id: "visited", label: "Visited", steps: [] },
  { id: "tapped", label: "Tapped a button", steps: ["cta_tapped"] },
  { id: "studio", label: "Opened the studio", steps: ["studio_opened"] },
  { id: "add", label: "Opened “Add photos”", steps: ["add_photos_opened"] },
  { id: "picked", label: "Picked a photo", steps: ["photos_staged", "photos_added"] },
  { id: "started", label: "Page started", steps: ["generation_started"] },
  { id: "made", label: "Page made", steps: ["generation_done"] },
];

/** Index of the furthest stage a visitor reached (0 = visited only). */
export function furthestStage(v: Pick<FunnelVisitor, "steps">): number {
  const have = new Set(v.steps);
  for (let i = FUNNEL_STAGES.length - 1; i > 0; i -= 1) {
    if (FUNNEL_STAGES[i].steps.some((s) => have.has(s))) return i;
  }
  return 0;
}

export type FunnelBar = { id: string; label: string; visitors: number; ofAll: number; ofPrevious: number | null };

/** Visitors reaching each stage, as a share of all visitors and of the stage before. */
export function funnelBars(visitors: Array<Pick<FunnelVisitor, "steps">>): FunnelBar[] {
  const reached = FUNNEL_STAGES.map(() => 0);
  for (const v of visitors) {
    const top = furthestStage(v);
    for (let i = 0; i <= top; i += 1) reached[i] += 1;
  }
  const total = visitors.length;
  return FUNNEL_STAGES.map((stage, i) => ({
    id: stage.id,
    label: stage.label,
    visitors: reached[i],
    ofAll: total > 0 ? (reached[i] / total) * 100 : 0,
    ofPrevious: i === 0 ? null : reached[i - 1] > 0 ? (reached[i] / reached[i - 1]) * 100 : 0,
  }));
}

export function signedUp(v: Pick<FunnelVisitor, "steps">): boolean {
  return v.steps.includes("signed_up");
}

/** Middle value of a list (null when empty). */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export type LandingSummary = {
  /** Visitors that saw a landing page. */
  viewed: number;
  /** Of those, how many we have a time for (they left or hid the page). */
  timed: number;
  medianSeconds: number | null;
  /** Share of timed visitors that left within 10 seconds. */
  under10s: number | null;
  /** Visitors by deepest quarter reached: 0 (didn't scroll a quarter), 25, 50, 75, 100. */
  depth: Record<0 | 25 | 50 | 75 | 100, number>;
};

export function landingSummary(visitors: Array<Pick<FunnelVisitor, "steps" | "landingSeconds" | "maxDepth">>): LandingSummary {
  const seen = visitors.filter((v) => v.steps.includes("landing_viewed"));
  const times = seen.map((v) => v.landingSeconds).filter((s): s is number => s != null);
  const depth: LandingSummary["depth"] = { 0: 0, 25: 0, 50: 0, 75: 0, 100: 0 };
  for (const v of seen) {
    const d = v.maxDepth ?? 0;
    const bucket = d >= 100 ? 100 : d >= 75 ? 75 : d >= 50 ? 50 : d >= 25 ? 25 : 0;
    depth[bucket] += 1;
  }
  return {
    viewed: seen.length,
    timed: times.length,
    medianSeconds: median(times),
    under10s: times.length ? (times.filter((s) => s < 10).length / times.length) * 100 : null,
    depth,
  };
}

export type SegmentRow = {
  key: string;
  visitors: number;
  /** Share of the segment's visitors reaching each stage, by stage id. */
  rates: Record<string, number>;
  signedUp: number;
};

/** Funnel rates for each segment (an ad, a device, a landing page), largest first. */
export function segmentRows(visitors: FunnelVisitor[], keyOf: (v: FunnelVisitor) => string): SegmentRow[] {
  const groups = new Map<string, FunnelVisitor[]>();
  for (const v of visitors) {
    const key = keyOf(v);
    const list = groups.get(key) ?? [];
    list.push(v);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const bars = funnelBars(list);
      return {
        key,
        visitors: list.length,
        rates: Object.fromEntries(bars.map((b) => [b.id, b.ofAll])),
        signedUp: list.filter(signedUp).length,
      };
    })
    .sort((a, b) => b.visitors - a.visitors);
}

/** Exit-question answers, most common first, with where they were asked. */
export function exitAnswers(visitors: Array<Pick<FunnelVisitor, "exitAnswer" | "exitWhere">>): Array<{ answer: string; landing: number; studio: number; total: number }> {
  const map = new Map<string, { answer: string; landing: number; studio: number; total: number }>();
  for (const v of visitors) {
    if (!v.exitAnswer) continue;
    const row = map.get(v.exitAnswer) ?? { answer: v.exitAnswer, landing: 0, studio: 0, total: 0 };
    if (v.exitWhere === "studio") row.studio += 1;
    else row.landing += 1;
    row.total += 1;
    map.set(v.exitAnswer, row);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}
