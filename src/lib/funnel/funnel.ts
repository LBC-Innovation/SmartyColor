import { recordFunnelEvents } from "@/lib/api/client";
import type { FunnelDetail, FunnelEventInput, FunnelStep } from "@/lib/funnel/steps";

/**
 * The browser side of the guest funnel. Components call `funnel(step)`; steps are batched and sent
 * to /api/funnel. Only guests are recorded: once the session check says someone is signed in,
 * every step except signed_up is dropped. Steps sent before that check are held until it answers.
 *
 * Ids are random: one per browser (local storage) and one per tab session (session storage).
 */

const VISITOR_KEY = "cm_fvid";
const SESSION_KEY = "cm_fsid";
const ONCE_KEY = "cm_fonce";
const FLUSH_MS = 400;
/** Paths that are never part of the guest funnel. */
const SKIP_PREFIXES = ["/admin", "/dev", "/auth", "/p/"];

type AuthState = "unknown" | "guest" | "signed_in";

let auth: AuthState = "unknown";
let queue: FunnelEventInput[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let memoryIds: { visitor: string; session: string } | null = null;

function randomId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
}

function storedId(storage: Storage, key: string): string {
  const existing = storage.getItem(key);
  if (existing) return existing;
  const id = randomId();
  storage.setItem(key, id);
  return id;
}

function ids(): { visitor: string; session: string } {
  try {
    return { visitor: storedId(localStorage, VISITOR_KEY), session: storedId(sessionStorage, SESSION_KEY) };
  } catch {
    // Storage blocked: ids for this page load only.
    memoryIds ??= { visitor: randomId(), session: randomId() };
    return memoryIds;
  }
}

function skippedPath(path: string): boolean {
  return SKIP_PREFIXES.some((p) => path.startsWith(p));
}

function flush(): void {
  timer = null;
  if (auth === "unknown" || !queue.length) return;
  const events = auth === "signed_in" ? queue.filter((e) => e.step === "signed_up") : queue;
  queue = [];
  if (!events.length) return;
  const { visitor, session } = ids();
  for (let i = 0; i < events.length; i += 30) {
    void recordFunnelEvents({ visitorId: visitor, sessionId: session, events: events.slice(i, i + 30) });
  }
}

function scheduleFlush(now = false): void {
  if (now) {
    if (timer) clearTimeout(timer);
    flush();
    return;
  }
  timer ??= setTimeout(flush, FLUSH_MS);
}

/** Called by FunnelAuthSync once the session check has answered, and whenever it changes. */
export function setFunnelSignedIn(signedIn: boolean): void {
  auth = signedIn ? "signed_in" : "guest";
  scheduleFlush();
}

/**
 * Records a funnel step for this browser. `now` sends at once (for a page that is closing); `path`
 * files it under a page other than the current one (a page being left).
 * Never throws.
 */
export function funnel(step: FunnelStep, detail?: FunnelDetail | null, options?: { now?: boolean; path?: string }): void {
  try {
    if (typeof window === "undefined") return;
    const path = options?.path ?? window.location.pathname;
    if (skippedPath(path)) return;
    if (auth === "signed_in" && step !== "signed_up") return;
    queue.push({ step, path, detail: detail ?? null });
    if (queue.length > 60) queue = queue.slice(-60);
    scheduleFlush(Boolean(options?.now));
  } catch {
    // Tracking must never break the app.
  }
}

/** Like `funnel`, but at most once per tab session for each `key` (default: the step itself). */
export function funnelOnce(step: FunnelStep, detail?: FunnelDetail | null, key: string = step): void {
  try {
    const done = (sessionStorage.getItem(ONCE_KEY) ?? "").split(",").filter(Boolean);
    if (done.includes(key)) return;
    if (auth !== "signed_in") sessionStorage.setItem(ONCE_KEY, [...done, key].join(","));
  } catch {
    /* storage blocked: send it anyway */
  }
  funnel(step, detail);
}

/** For tests: forget the auth state and anything queued. */
export function resetFunnelForTests(): void {
  auth = "unknown";
  queue = [];
  if (timer) clearTimeout(timer);
  timer = null;
  memoryIds = null;
}
