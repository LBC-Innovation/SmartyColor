import "server-only";
import type { ApiResult } from "@/lib/api/types";
import { WALGREENS_FALLBACK_URL, WALGREENS_RADIUS_MILES, type WalgreensStore, type WalgreensStoreSearch } from "@/lib/walgreens/types";

/**
 * Walgreens Store Locator API (https://developer.walgreens.com/api/storelocator/rest):
 * POST {base}/api/stores/search/v2 with the zip code, a radius in miles and the photo-lab filter.
 * The API key stays on the server; the browser only ever sees the store list.
 *
 * Without WALGREENS_API_KEY / WALGREENS_AFF_ID this returns made-up sample stores so the screens
 * can be tried before the key arrives. They are named "Sample Store N" and have no real address.
 */

export const WALGREENS_SANDBOX_BASE = "https://services-qa.walgreens.com";
export const WALGREENS_PHOTO_URL = WALGREENS_FALLBACK_URL;
const PAGE_SIZE = 10;
const TIMEOUT_MS = 8000;

type Env = Record<string, string | undefined>;

function log(level: string, message: string, ctx: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level, message, ...ctx }));
}

/** Where "continue to Walgreens" goes: our affiliate link, else Walgreens Photo (with a warning). */
export function walgreensHandoffUrl(env: Env = process.env): string {
  const raw = env.WALGREENS_AFFILIATE_URL?.trim();
  if (raw) {
    try {
      const url = new URL(raw);
      if (url.protocol === "https:") return url.toString();
    } catch {
      /* fall through */
    }
    log("warn", "WALGREENS_AFFILIATE_URL is not a valid https URL; using photo.walgreens.com");
    return WALGREENS_PHOTO_URL;
  }
  log("warn", "WALGREENS_AFFILIATE_URL is not set; Walgreens hand-off has no affiliate tracking");
  return WALGREENS_PHOTO_URL;
}

/** Fake stores for testing without an API key. Obviously not real places. */
export function sampleStores(count = 3): WalgreensStore[] {
  return Array.from({ length: count }, (_, i) => ({
    storeNumber: `SAMPLE-${i + 1}`,
    name: `Sample Store ${i + 1}`,
    street: `${i + 1} Sample Street (not a real store)`,
    city: "Sampletown",
    state: "",
    zip: "",
    distanceMiles: Math.round((1.2 + i * 2.3) * 10) / 10,
    openTime: "08:00 AM",
    closeTime: "09:00 PM",
    phone: null,
  }));
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
}

/** One search result to our shape; null when it has no store number or name. */
export function parseStoreResult(raw: unknown): WalgreensStore | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const store = (r.store && typeof r.store === "object" ? r.store : {}) as Record<string, unknown>;
  const address = (store.address && typeof store.address === "object" ? store.address : {}) as Record<string, unknown>;
  const phone = (store.phone && typeof store.phone === "object" ? store.phone : {}) as Record<string, unknown>;
  const storeNumber = str(r.storeNumber) || str(store.storeNumber);
  const name = str(store.name) || str(address.locationName) || (storeNumber ? `Walgreens #${storeNumber}` : "");
  if (!storeNumber || !name) return null;
  const distance = typeof r.distance === "number" ? r.distance : Number.parseFloat(str(r.distance));
  const areaCode = str(phone.areaCode);
  const number = str(phone.number);
  return {
    storeNumber,
    name,
    street: str(address.street),
    city: str(address.city),
    state: str(address.state),
    zip: str(address.zip),
    distanceMiles: Number.isFinite(distance) ? Math.round(distance * 10) / 10 : null,
    openTime: str(store.storeOpenTime) || null,
    closeTime: str(store.storeCloseTime) || null,
    phone: number ? (areaCode ? `(${areaCode}) ${number}` : number) : null,
  };
}

/** Photo-lab stores near a 5-digit zip code, nearest first. */
export async function searchPhotoStores(
  input: { zip: string; radiusMiles?: number },
  deps: { env?: Env; fetch?: typeof fetch } = {},
): Promise<ApiResult<WalgreensStoreSearch>> {
  const env = deps.env ?? process.env;
  const radiusMiles = input.radiusMiles ?? WALGREENS_RADIUS_MILES;
  const handoffUrl = walgreensHandoffUrl(env);
  const apiKey = env.WALGREENS_API_KEY?.trim();
  const affId = env.WALGREENS_AFF_ID?.trim();
  if (!apiKey || !affId) {
    return { data: { stores: sampleStores(), sample: true, handoffUrl, radiusMiles }, error: null };
  }

  const base = (env.WALGREENS_API_BASE?.trim() || WALGREENS_SANDBOX_BASE).replace(/\/+$/, "");
  const doFetch = deps.fetch ?? fetch;
  let response: Response;
  try {
    response = await doFetch(`${base}/api/stores/search/v2`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        apiKey,
        affId,
        zip: input.zip,
        r: String(radiusMiles),
        s: String(PAGE_SIZE),
        p: "1",
        requestType: "locator",
        filterOptions: ["phi"],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    log("warn", "Walgreens store search failed", { error: e instanceof Error ? e.message : String(e) });
    return { data: null, error: { message: "We couldn't reach Walgreens. Please try again.", code: "UPSTREAM" } };
  }
  if (!response.ok) {
    log("warn", "Walgreens store search returned an error", { status: response.status });
    return { data: null, error: { message: "We couldn't reach Walgreens. Please try again.", code: "UPSTREAM" } };
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { data: null, error: { message: "Walgreens sent an unexpected answer. Please try again.", code: "UPSTREAM" } };
  }
  const results = body && typeof body === "object" ? (body as Record<string, unknown>).results : null;
  // No results comes back as a missing or empty list (or an INFO code): that is "no stores", not an error.
  const stores = (Array.isArray(results) ? results : [])
    .map(parseStoreResult)
    .filter((s): s is WalgreensStore => s != null)
    .sort((a, b) => (a.distanceMiles ?? Infinity) - (b.distanceMiles ?? Infinity));
  return { data: { stores, sample: false, handoffUrl, radiusMiles }, error: null };
}
