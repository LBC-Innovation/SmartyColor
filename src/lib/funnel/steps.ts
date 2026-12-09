/**
 * The guest funnel (migration 0066): the steps a visitor without an account can take, and the
 * only detail each may carry. Shared by the browser tracker, the /api/funnel route and the admin
 * report. Never add photos, file names, names or free text here.
 */

export const FUNNEL_STEPS = [
  "landing_viewed",
  "landing_scrolled",
  "landing_left",
  "cta_tapped",
  "studio_opened",
  "add_photos_opened",
  "photos_staged",
  "photos_added",
  "generation_started",
  "generation_done",
  "generation_failed",
  "guest_limit_shown",
  "signup_viewed",
  "signed_up",
  "exit_shown",
  "exit_answer",
] as const;

export type FunnelStep = (typeof FUNNEL_STEPS)[number];

/** Scroll depths reported on the landing page, in percent of the page. */
export const SCROLL_DEPTHS = [25, 50, 75, 100] as const;

/** Where the exit question can appear. */
export type ExitWhere = "landing" | "studio";

/** "What stopped you?" Fixed ids, so they can be counted. */
export const EXIT_OPTIONS = [
  { id: "just_looking", label: "Just looking" },
  { id: "how_it_works", label: "Not sure how it works" },
  { id: "photo_privacy", label: "Not comfortable uploading family photos" },
  { id: "no_photo", label: "No good photo handy" },
  { id: "price", label: "Worried about the cost" },
  { id: "later", label: "I'll come back later" },
  { id: "other", label: "Something else" },
] as const;

export type ExitAnswer = (typeof EXIT_OPTIONS)[number]["id"] | "dismissed";

export const EXIT_LABELS: Record<string, string> = {
  ...Object.fromEntries(EXIT_OPTIONS.map((o) => [o.id, o.label])),
  dismissed: "Closed without answering",
};

export type FunnelDetail = Record<string, string | number>;

export type FunnelEventInput = { step: FunnelStep; path?: string | null; detail?: FunnelDetail | null };

const STEP_SET: ReadonlySet<string> = new Set(FUNNEL_STEPS);
const EXIT_IDS: ReadonlySet<string> = new Set([...EXIT_OPTIONS.map((o) => o.id), "dismissed"]);
const ID = /^[a-z0-9_-]{1,40}$/;

/** Number keys and their largest allowed value. */
const NUMBER_KEYS: Record<string, number> = { depth: 100, seconds: 3600, count: 200 };
/** Short id keys (button place, target, error kind, limit scope, sign-up method). */
const ID_KEYS = ["location", "target", "kind", "scope", "method", "where"] as const;

export function isFunnelStep(value: unknown): value is FunnelStep {
  return typeof value === "string" && STEP_SET.has(value);
}

/** Keeps only the known keys, as whole numbers in range or short lowercase ids. */
export function cleanFunnelDetail(step: FunnelStep, raw: unknown): FunnelDetail | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const out: FunnelDetail = {};
  for (const [key, max] of Object.entries(NUMBER_KEYS)) {
    const v = input[key];
    if (typeof v === "number" && Number.isFinite(v)) out[key] = Math.max(0, Math.min(max, Math.round(v)));
  }
  for (const key of ID_KEYS) {
    const v = input[key];
    if (typeof v === "string" && ID.test(v)) out[key] = v;
  }
  if (step === "exit_answer") {
    const answer = input.answer;
    if (typeof answer !== "string" || !EXIT_IDS.has(answer)) return null;
    out.answer = answer;
  }
  return Object.keys(out).length ? out : null;
}

/** A path without query or hash, trimmed to 120 characters; null when not a site path. */
export function cleanFunnelPath(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.startsWith("/")) return null;
  const path = raw.split(/[?#]/)[0];
  return /^\/[A-Za-z0-9/_.-]*$/.test(path) ? path.slice(0, 120) : null;
}

/** Up to `max` valid events from a request body; anything malformed is dropped. */
export function cleanFunnelEvents(raw: unknown, max = 30): FunnelEventInput[] {
  if (!Array.isArray(raw)) return [];
  const out: FunnelEventInput[] = [];
  for (const item of raw.slice(0, max)) {
    if (!item || typeof item !== "object") continue;
    const { step, path, detail } = item as Record<string, unknown>;
    if (!isFunnelStep(step)) continue;
    const clean = cleanFunnelDetail(step, detail);
    if (step === "exit_answer" && !clean) continue;
    out.push({ step, path: cleanFunnelPath(path), detail: clean });
  }
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
