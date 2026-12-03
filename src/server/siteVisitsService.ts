import "server-only";
import type { ApiResult } from "@/lib/api/types";
import type { UserLocation, VisitDevice, VisitorRow, VisitorsReport } from "@/lib/guests/types";
import { pageViewPath } from "@/lib/activity/pageViews";
import { ATTRIBUTION_PARAMS, attributionFromRequest } from "@/lib/marketing/attribution";
import { classifyChannel, sourceName, type ChannelInput } from "@/lib/marketing/channel";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { supabaseServiceConfigured } from "@/lib/supabase/authServerConfig";
import { visionGuestFromRequest } from "@/server/visionAttribution";

/**
 * Site visits (migration 0059): one row per browser session, guest or signed in, with the
 * address, the rough location Vercel reports and where the visit came from. Feeds the Visitors
 * view of the admin Guests page and each customer's last known location.
 */

const DAY_MS = 86_400_000;

/** Crawlers, link previewers and uptime checks: not people. */
const BOT_UA =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|meta-externalagent|embedly|whatsapp|telegram|discord|skype|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python|go-http|node-fetch|axios|vercel/i;

export function isBotUserAgent(ua: string | null): boolean {
  return !ua || BOT_UA.test(ua);
}

export function deviceFromUserAgent(ua: string | null): VisitDevice | null {
  if (!ua) return null;
  if (/ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))/i.test(ua)) return "tablet";
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua)) return "mobile";
  return "desktop";
}

/** A bare hostname of another site, or null for ours, nothing, or anything malformed. */
function referrerHost(raw: unknown, request: Request): string | null {
  if (typeof raw !== "string" || !raw) return null;
  const host = raw.trim().toLowerCase().slice(0, 120);
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return null;
  const ours = (request.headers.get("host") ?? "").split(":")[0].toLowerCase().replace(/^www\./, "");
  return host.replace(/^www\./, "") === ours ? null : host;
}

/** Loopback and private-network addresses: local development, never a real visitor. */
export function isPrivateVisitKey(ip: string): boolean {
  return (
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.)/.test(ip) ||
    ip === "v6/0:0:0:0" ||
    /^v6\/(fe[89ab]|f[cd])/i.test(ip)
  );
}

export type VisitInput = { path?: unknown; search?: unknown; referrer?: unknown };

/**
 * Records this request as a visit. The visit's own tags and referring site decide its source;
 * a visit with neither keeps the attribution cookie's last touch (the "last non-direct" rule the
 * acquisition reports use). Never throws; returns whether a row was written.
 */
export async function recordSiteVisit(request: Request, userId: string | null, input: VisitInput): Promise<boolean> {
  if (!supabaseServiceConfigured()) return false;
  const guest = visionGuestFromRequest(request);
  if (!guest.ip || guest.ip === "unknown" || isPrivateVisitKey(guest.ip)) return false;

  const search = typeof input.search === "string" ? input.search.slice(0, 2000) : "";
  const params = new URLSearchParams(search);
  const tags: Record<string, string> = {};
  for (const key of ATTRIBUTION_PARAMS) {
    const v = params.get(key);
    if (v) tags[key] = v.slice(0, 200);
  }
  const touch: ChannelInput = tags;
  const referrer = referrerHost(input.referrer, request);
  if (referrer) touch.referrer = referrer;
  const fromSomewhere = Object.keys(touch).length > 0;
  const saved = attributionFromRequest(request)?.last ?? null;
  const source: ChannelInput | null = fromSomewhere ? touch : saved;
  const channel = source ? classifyChannel(source) : "direct";

  const path = typeof input.path === "string" ? pageViewPath(input.path) : null;

  try {
    const { data, error } = await getSupabaseAdmin().rpc("record_site_visit", {
      p_user_id: userId,
      p_ip: guest.ip,
      p_country: guest.country,
      p_region: guest.region,
      p_city: guest.city,
      p_postal: guest.postal,
      p_latitude: guest.latitude,
      p_longitude: guest.longitude,
      p_landing_path: path,
      p_referrer: referrer,
      p_channel: channel,
      p_source: source ? sourceName(source).slice(0, 80) : "(direct)",
      p_campaign: source?.utm_campaign?.slice(0, 120) ?? null,
      p_device: deviceFromUserAgent(request.headers.get("user-agent")),
    });
    if (error) {
      console.log(JSON.stringify({ level: "warn", message: "site visit not recorded", error: error.message }));
      return false;
    }
    return data === true;
  } catch (error) {
    console.log(JSON.stringify({ level: "warn", message: "site visit not recorded", error: String(error) }));
    return false;
  }
}

// --- Reports ------------------------------------------------------------------------------------

function num(value: number | string | null | undefined): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function isMissingSchema(message: string): boolean {
  return /does not exist|could not find the function|schema cache/i.test(message);
}

type VisitorDbRow = Record<string, unknown>;

function toVisitorRow(r: VisitorDbRow): VisitorRow {
  return {
    ip: r.ip as string,
    visits: Number(r.visits),
    guestVisits: Number(r.guest_visits),
    firstAt: r.first_at as string,
    lastAt: r.last_at as string,
    country: str(r.geo_country),
    region: str(r.geo_region),
    city: str(r.geo_city),
    postal: str(r.geo_postal),
    latitude: num(r.geo_latitude as number | null),
    longitude: num(r.geo_longitude as number | null),
    device: str(r.device) as VisitDevice | null,
    channel: str(r.first_channel),
    source: str(r.first_source),
    campaign: str(r.first_campaign),
    landingPath: str(r.first_landing),
    referrer: str(r.first_referrer),
    accountId: str(r.account_id),
  };
}

export async function getVisitorsReport(): Promise<ApiResult<VisitorsReport>> {
  const db = getSupabaseAdmin();
  const since = new Date(Date.now() - 30 * DAY_MS);
  const [visitors, daily] = await Promise.all([
    db.rpc("admin_site_visitors", { p_from: since.toISOString() }),
    db.rpc("admin_site_visits_daily", { p_from: since.toISOString() }),
  ]);
  const error = visitors.error ?? daily.error;
  if (error) {
    if (isMissingSchema(error.message)) return { data: { tracking: false, visitors: [], daily: [] }, error: null };
    return { data: null, error: { message: error.message } };
  }

  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days = Array.from({ length: 30 }, (_, i) => ({
    date: new Date(todayUtc - (29 - i) * DAY_MS).toISOString().slice(0, 10),
    visits: 0,
    visitors: 0,
    guestVisits: 0,
  }));
  const index = new Map(days.map((d, i) => [d.date, i]));
  for (const r of (daily.data ?? []) as VisitorDbRow[]) {
    const i = index.get(String(r.day).slice(0, 10));
    if (i == null) continue;
    days[i].visits = Number(r.visits);
    days[i].visitors = Number(r.visitors);
    days[i].guestVisits = Number(r.guest_visits);
  }

  return {
    data: {
      tracking: true,
      visitors: ((visitors.data ?? []) as VisitorDbRow[]).map(toVisitorRow).sort((a, b) => b.lastAt.localeCompare(a.lastAt)),
      daily: days,
    },
    error: null,
  };
}

/** First and last known location per account. Null when the function isn't there yet or fails. */
export async function loadUserLocations(): Promise<Map<string, UserLocation> | null> {
  const { data, error } = await getSupabaseAdmin().rpc("admin_user_locations");
  if (error) {
    console.log(JSON.stringify({ level: "warn", message: "user locations unavailable", error: error.message }));
    return null;
  }
  const map = new Map<string, UserLocation>();
  for (const r of (data ?? []) as VisitorDbRow[]) {
    map.set(r.user_id as string, {
      visits: Number(r.visits),
      first: {
        at: r.first_at as string,
        ip: r.first_ip as string,
        country: str(r.first_country),
        region: str(r.first_region),
        city: str(r.first_city),
        channel: str(r.first_channel),
        source: str(r.first_source),
        campaign: str(r.first_campaign),
      },
      last: {
        at: r.last_at as string,
        ip: r.last_ip as string,
        country: str(r.last_country),
        region: str(r.last_region),
        city: str(r.last_city),
        postal: str(r.last_postal),
        latitude: num(r.last_latitude as number | null),
        longitude: num(r.last_longitude as number | null),
        device: str(r.last_device) as VisitDevice | null,
      },
    });
  }
  return map;
}
