import "server-only";
import type { MetaAdsData, MetaAdsRow } from "@/lib/marketing/metaTypes";

/**
 * Meta's own numbers for the ad account (spend, impressions, link clicks) from the Marketing API
 * Insights endpoint, for the admin Facebook & Instagram page. Read-only.
 *
 * Needs META_ADS_ACCOUNT_ID (the ad account number, with or without "act_") and an access token
 * with the ads_read permission on that account: META_ADS_ACCESS_TOKEN, or failing that the
 * Conversions API token when it happens to carry ads_read. Results are cached for 10 minutes per
 * period so the page stays fast and well inside Meta's rate limits.
 */

export const META_GRAPH_VERSION = "v25.0";
const CACHE_MS = 10 * 60 * 1000;
const MAX_PAGES = 20;

type Insight = Record<string, unknown>;

const cache = new Map<string, { at: number; data: MetaAdsData }>();

function config(): { accountId: string; token: string } | null {
  const raw = process.env.META_ADS_ACCOUNT_ID?.trim().replace(/^act_/, "");
  const token = (process.env.META_ADS_ACCESS_TOKEN ?? process.env.META_CAPI_ACCESS_TOKEN)?.trim();
  if (!raw || !/^\d{5,25}$/.test(raw) || !token) return null;
  return { accountId: raw, token };
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** One request; follows paging.next up to MAX_PAGES. Throws with Meta's own message. */
async function getAll(url: URL, token: string): Promise<Insight[]> {
  const rows: Insight[] = [];
  let next: string | null = url.toString();
  for (let page = 0; next && page < MAX_PAGES; page++) {
    const res: Response = await fetch(next, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as { data?: Insight[]; paging?: { next?: string }; error?: { message?: string; code?: number } };
    if (!res.ok || body.error) {
      const code = body.error?.code;
      const hint =
        code === 190
          ? "The access token is invalid or expired."
          : code === 200 || code === 10 || code === 100
            ? "The token can't read this ad account: it needs the ads_read permission on it."
            : null;
      throw new Error([hint, body.error?.message ?? `Meta returned ${res.status}`].filter(Boolean).join(" "));
    }
    rows.push(...(body.data ?? []));
    next = body.paging?.next ?? null;
  }
  return rows;
}

function insightsUrl(accountId: string, level: "campaign" | "ad" | "account", range: { since: string; until: string } | null, extra: Record<string, string> = {}): URL {
  const url = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/act_${accountId}/insights`);
  const fields =
    level === "account"
      ? "spend,impressions,reach,inline_link_clicks,date_start"
      : level === "campaign"
        ? "campaign_id,campaign_name,spend,impressions,reach,inline_link_clicks"
        : "campaign_name,adset_name,ad_id,ad_name,spend,impressions,reach,inline_link_clicks";
  url.searchParams.set("level", level);
  url.searchParams.set("fields", fields);
  url.searchParams.set("limit", "500");
  if (range) url.searchParams.set("time_range", JSON.stringify(range));
  else url.searchParams.set("date_preset", "maximum");
  for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v);
  return url;
}

function toRow(r: Insight, level: "campaign" | "ad"): MetaAdsRow {
  return {
    id: String(level === "campaign" ? r.campaign_id : r.ad_id),
    name: String((level === "campaign" ? r.campaign_name : r.ad_name) ?? ""),
    campaign: String(r.campaign_name ?? ""),
    adset: level === "ad" ? String(r.adset_name ?? "") : null,
    spend: num(r.spend),
    impressions: num(r.impressions),
    reach: num(r.reach),
    linkClicks: num(r.inline_link_clicks),
  };
}

/**
 * Meta's numbers for the period (YYYY-MM-DD, in the ad account's time zone; null = all time).
 * Never throws: returns status "off" when not configured and "error" with Meta's message.
 */
export async function loadMetaAds(range: { since: string; until: string } | null): Promise<MetaAdsData> {
  const cfg = config();
  if (!cfg) return { status: "off", message: null, accountName: null, currency: null, totals: null, campaigns: [], ads: [], daily: [] };

  const key = `${cfg.accountId}|${range ? `${range.since}|${range.until}` : "all"}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;

  try {
    const accountUrl = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/act_${cfg.accountId}`);
    accountUrl.searchParams.set("fields", "name,currency");
    const [accountRes, campaigns, ads, daily] = await Promise.all([
      fetch(accountUrl, { headers: { Authorization: `Bearer ${cfg.token}` }, cache: "no-store" }).then(
        async (r) => (await r.json().catch(() => ({}))) as { name?: string; currency?: string; error?: { message?: string } },
      ),
      getAll(insightsUrl(cfg.accountId, "campaign", range), cfg.token),
      getAll(insightsUrl(cfg.accountId, "ad", range), cfg.token),
      getAll(insightsUrl(cfg.accountId, "account", range, range ? { time_increment: "1" } : { time_increment: "monthly" }), cfg.token),
    ]);

    const campaignRows = campaigns.map((r) => toRow(r, "campaign")).sort((a, b) => b.spend - a.spend);
    const adRows = ads.map((r) => toRow(r, "ad")).sort((a, b) => b.spend - a.spend);
    const totals = campaignRows.reduce(
      (t, r) => ({ spend: t.spend + r.spend, impressions: t.impressions + r.impressions, reach: t.reach + r.reach, linkClicks: t.linkClicks + r.linkClicks }),
      { spend: 0, impressions: 0, reach: 0, linkClicks: 0 },
    );
    const data: MetaAdsData = {
      status: "ok",
      message: null,
      accountName: accountRes.name ?? null,
      currency: accountRes.currency ?? "USD",
      totals,
      campaigns: campaignRows,
      ads: adRows,
      daily: daily.map((d) => ({ day: String(d.date_start ?? "").slice(0, 10), spend: num(d.spend), linkClicks: num(d.inline_link_clicks) })),
    };
    cache.set(key, { at: Date.now(), data });
    return data;
  } catch (e) {
    const message = e instanceof Error ? e.message : "Couldn't reach Meta";
    console.log(JSON.stringify({ level: "warn", message: "meta ads insights failed", error: message }));
    return { status: "error", message, accountName: null, currency: null, totals: null, campaigns: [], ads: [], daily: [] };
  }
}
