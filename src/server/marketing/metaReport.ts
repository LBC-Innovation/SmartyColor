import "server-only";
import type { ApiResult } from "@/lib/api/types";
import { attributionFromJson, type AttributionTouch } from "@/lib/marketing/attribution";
import { metaPlatform, metaPlatformFromSource, metaTag, metaTagForVisit, type MetaPlatform, type MetaTag } from "@/lib/marketing/meta";
import type { MetaBreakdownRow, MetaCampaignRow, MetaFunnel, MetaPerson, MetaReport } from "@/lib/marketing/metaTypes";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { loadUserLocations } from "@/server/siteVisitsService";
import { loadMetaAds } from "@/server/marketing/metaAdsApi";
import { addResults, emptyResults, joinMetaResults, nameKey } from "@/lib/marketing/metaJoin";
import type { MetaResults } from "@/lib/marketing/metaTypes";

/**
 * Everything that came from Facebook and Instagram (/admin/meta), from our own records: site
 * visits, guest pages, sign-ups (profiles.attribution), paid orders and the spend entered under
 * Acquisition. Meta's own numbers (impressions, ad clicks, spend) live in Ads Manager; this page
 * shows what those clicks did here.
 *
 * An account counts as from Meta when its last recorded touch before sign-up was Meta, or failing
 * that its first. Orders count toward their buyer's credit, else the order's own touch.
 */

type Row = Record<string, unknown>;
const DAY_MS = 86_400_000;
const PAGE = 1000;
const MAX_ROWS = 100_000;
const NOT_SOLD = new Set(["canceled", "refunded", "failed"]);

async function fetchAll(build: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }>): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

function missingSchema(message: string): boolean {
  return /does not exist|schema cache|could not find/i.test(message);
}

/** content is utm_content: the ad name when the ad uses the recommended URL parameters. */
type Credit = { platform: MetaPlatform; tag: MetaTag; source: string; campaign: string; content?: string };

/** The Meta touch to credit, preferring the last one before sign-up. */
function creditFor(attribution: unknown): Credit | null {
  const attr = attributionFromJson(attribution);
  if (!attr) return null;
  for (const touch of [attr.last, attr.first] as AttributionTouch[]) {
    const platform = metaPlatform(touch);
    if (platform) {
      return {
        platform,
        tag: metaTag(touch),
        // Untagged clicks group under the platform, not each referring hostname.
        source: (touch.utm_source ?? platform).toLowerCase().slice(0, 80),
        campaign: (touch.utm_campaign ?? "").slice(0, 120),
        content: (touch.utm_content ?? "").slice(0, 200),
      };
    }
  }
  return null;
}

function emptyFunnel(): MetaFunnel {
  return { visits: 0, visitors: 0, guestMakers: 0, signups: 0, newCustomers: 0, orders: 0, revenueCents: 0 };
}

function envId(name: string): string | null {
  const v = process.env[name]?.trim();
  return v && /^[A-Za-z0-9-]{3,40}$/.test(v) ? v : null;
}

export async function getMetaReport(days: number | null): Promise<ApiResult<MetaReport>> {
  const db = getSupabaseAdmin();
  const toMs = Date.now();
  const fromMs = days ? toMs - days * DAY_MS : Date.parse("2024-01-01T00:00:00Z");
  const fromIso = new Date(fromMs).toISOString();
  const inRange = (iso: unknown) => {
    if (typeof iso !== "string") return false;
    const t = Date.parse(iso);
    return t >= fromMs && t <= toMs;
  };

  try {
    const [profiles, orders, links, spend, locations] = await Promise.all([
      fetchAll((a, b) => db.from("profiles").select("id, created_at, display_name, attribution").order("created_at", { ascending: true }).range(a, b)),
      fetchAll((a, b) =>
        db
          .from("book_orders")
          .select("id, user_id, status, total_cents, paid_at, attribution")
          .not("paid_at", "is", null)
          .order("paid_at", { ascending: true })
          .range(a, b),
      ),
      db.from("marketing_links").select("slug, utm_source, utm_medium, utm_campaign, clicks, archived_at").order("clicks", { ascending: false }).limit(500),
      db.from("marketing_spend").select("month, channel, source, campaign, amount_cents").gte("month", fromIso.slice(0, 8) + "01"),
      loadUserLocations(),
    ]);
    // Meta's own numbers for the same days (UTC dates; the ad account may use its own time zone).
    const adsPromise = loadMetaAds(days ? { since: fromIso.slice(0, 10), until: new Date(toMs).toISOString().slice(0, 10) } : null);
    const ourByCampaign = new Map<string, MetaResults>();
    const ourByAd = new Map<string, MetaResults>();
    const credit2 = (map: Map<string, MetaResults>, key: string, add: Partial<MetaResults>) => {
      if (!key) return;
      let row = map.get(key);
      if (!row) map.set(key, (row = emptyResults()));
      addResults(row, add);
    };
    const creditOurs = (c: Credit, add: Partial<MetaResults>) => {
      credit2(ourByCampaign, nameKey(c.campaign), add);
      credit2(ourByAd, nameKey(c.content), add);
    };

    // Site visits and guest pages need 0059 / 0036; the page still loads without them.
    let visitsTracking = true;
    let visits: Row[] = [];
    try {
      visits = await fetchAll((a, b) =>
        db
          .from("site_visits")
          .select("at, ip, user_id, acq_channel, acq_source, acq_campaign, referrer")
          .gte("at", fromIso)
          .in("acq_channel", ["paid_social", "organic_social"])
          .order("at", { ascending: true })
          .range(a, b),
      );
    } catch (e) {
      if (!missingSchema(e instanceof Error ? e.message : "")) throw e;
      visitsTracking = false;
    }
    let guestRows: Row[] = [];
    try {
      guestRows = await fetchAll((a, b) =>
        db
          .from("vision_usage_events")
          .select("guest_ip, acq_channel, acq_source, acq_campaign")
          .is("user_id", null)
          .not("guest_ip", "is", null)
          .gte("at", fromIso)
          .in("acq_channel", ["paid_social", "organic_social"])
          .range(a, b),
      );
    } catch (e) {
      if (!missingSchema(e instanceof Error ? e.message : "")) throw e;
    }

    const totals = { ...emptyFunnel(), spendCents: 0 };
    const byTag = new Map<string, MetaBreakdownRow>();
    const byPlatform = new Map<string, MetaBreakdownRow>();
    const campaigns = new Map<string, MetaCampaignRow>();
    const daily = new Map<string, { day: string; visits: number; signups: number; orders: number }>();
    const visitorSets = { total: new Set<string>(), tag: new Map<string, Set<string>>(), platform: new Map<string, Set<string>>(), campaign: new Map<string, Set<string>>() };
    const makerSets = { total: new Set<string>(), tag: new Map<string, Set<string>>(), platform: new Map<string, Set<string>>(), campaign: new Map<string, Set<string>>() };

    const breakdown = (map: Map<string, MetaBreakdownRow>, key: string) => {
      let row = map.get(key);
      if (!row) map.set(key, (row = { key, ...emptyFunnel() }));
      return row;
    };
    const campaignRow = (source: string, campaign: string, tag: MetaTag) => {
      const key = `${source}|${campaign}|${tag}`;
      let row = campaigns.get(key);
      if (!row) campaigns.set(key, (row = { source, campaign, tag, spendCents: 0, ...emptyFunnel() }));
      return row;
    };
    const dayRow = (iso: string) => {
      const key = iso.slice(0, 10);
      let row = daily.get(key);
      if (!row) daily.set(key, (row = { day: key, visits: 0, signups: 0, orders: 0 }));
      return row;
    };
    const addTo = (c: { platform: MetaPlatform; tag: MetaTag; source: string; campaign: string }, apply: (row: MetaFunnel) => void) => {
      apply(totals);
      apply(breakdown(byTag, c.tag));
      apply(breakdown(byPlatform, c.platform));
      apply(campaignRow(c.source, c.campaign, c.tag));
    };
    const addDistinct = (sets: typeof visitorSets, c: Credit, id: string) => {
      sets.total.add(id);
      const put = (m: Map<string, Set<string>>, k: string) => {
        let s = m.get(k);
        if (!s) m.set(k, (s = new Set()));
        s.add(id);
      };
      put(sets.tag, c.tag);
      put(sets.platform, c.platform);
      put(sets.campaign, `${c.source}|${c.campaign}|${c.tag}`);
    };

    // Visits.
    for (const v of visits) {
      const source = (v.acq_source as string | null) ?? null;
      const platform = metaPlatformFromSource(source) ?? metaPlatformFromSource(v.referrer as string | null);
      if (!platform) continue;
      const campaign = (v.acq_campaign as string | null) ?? "";
      const tag = metaTagForVisit(v.acq_channel as string | null, source, campaign || null);
      const c: Credit = { platform, tag, source: tag === "untagged" ? platform : (source ?? platform).toLowerCase(), campaign };
      addTo(c, (r) => r.visits++);
      addDistinct(visitorSets, c, v.ip as string);
      dayRow(v.at as string).visits++;
    }

    // Guests who made a page.
    for (const g of guestRows) {
      const source = (g.acq_source as string | null) ?? null;
      const platform = metaPlatformFromSource(source);
      if (!platform) continue;
      const campaign = (g.acq_campaign as string | null) ?? "";
      const tag = metaTagForVisit(g.acq_channel as string | null, source, campaign || null);
      const c: Credit = { platform, tag, source: tag === "untagged" ? platform : (source ?? platform).toLowerCase(), campaign };
      addDistinct(makerSets, c, g.guest_ip as string);
    }

    // Sign-ups.
    const credit = new Map<string, Credit>();
    const firstOrderAt = new Map<string, string>();
    const sold = orders.filter((o) => !NOT_SOLD.has(o.status as string));
    for (const o of sold) {
      const uid = o.user_id as string | null;
      if (uid && !firstOrderAt.has(uid)) firstOrderAt.set(uid, o.paid_at as string);
    }
    const firstOrderAttr = new Map<string, unknown>();
    for (const o of sold) {
      const uid = o.user_id as string | null;
      if (uid && !firstOrderAttr.has(uid)) firstOrderAttr.set(uid, o.attribution);
    }
    let allSignups = 0;
    const people: MetaPerson[] = [];
    for (const p of profiles) {
      const uid = p.id as string;
      const c = creditFor(p.attribution) ?? creditFor(firstOrderAttr.get(uid));
      if (c) credit.set(uid, c);
      if (!inRange(p.created_at)) continue;
      allSignups++;
      if (!c) continue;
      addTo(c, (r) => r.signups++);
      creditOurs(c, { signups: 1 });
      dayRow(p.created_at as string).signups++;
      const loc = locations?.get(uid)?.last;
      people.push({
        userId: uid,
        name: ((p.display_name as string | null) ?? "").trim() || null,
        signedUpAt: p.created_at as string,
        platform: c.platform,
        tag: c.tag,
        campaign: c.campaign || null,
        orders: 0,
        revenueCents: 0,
        location: loc ? [loc.city, loc.region, loc.country].filter(Boolean).join(", ") || null : null,
      });
    }
    const personById = new Map(people.map((p) => [p.userId, p]));

    // New customers and orders.
    for (const [uid, at] of firstOrderAt) {
      const c = credit.get(uid);
      if (c && inRange(at)) {
        addTo(c, (r) => r.newCustomers++);
        creditOurs(c, { newCustomers: 1 });
      }
    }
    for (const o of sold) {
      if (!inRange(o.paid_at)) continue;
      const uid = o.user_id as string | null;
      const c = (uid ? credit.get(uid) : undefined) ?? creditFor(o.attribution);
      if (!c) continue;
      const cents = Number(o.total_cents ?? 0);
      addTo(c, (r) => {
        r.orders++;
        r.revenueCents += cents;
      });
      creditOurs(c, { orders: 1, revenueCents: cents });
      dayRow(o.paid_at as string).orders++;
      const person = uid ? personById.get(uid) : undefined;
      if (person) {
        person.orders++;
        person.revenueCents += cents;
      }
    }

    // Spend entered under Acquisition: Meta sources, or paid social with no source named.
    if (!spend.error) {
      for (const s of (spend.data ?? []) as Row[]) {
        const source = ((s.source as string) ?? "").trim();
        const isMeta = metaPlatformFromSource(source) != null || (s.channel === "paid_social" && source === "");
        if (!isMeta) continue;
        const cents = Number(s.amount_cents ?? 0);
        totals.spendCents += cents;
        const campaign = ((s.campaign as string) ?? "").trim();
        if (campaign) campaignRow((source || "facebook").toLowerCase(), campaign, "ad").spendCents += cents;
      }
    }

    // Distinct counts.
    totals.visitors = visitorSets.total.size;
    totals.guestMakers = makerSets.total.size;
    for (const [k, s] of visitorSets.tag) breakdown(byTag, k).visitors = s.size;
    for (const [k, s] of makerSets.tag) breakdown(byTag, k).guestMakers = s.size;
    for (const [k, s] of visitorSets.platform) breakdown(byPlatform, k).visitors = s.size;
    for (const [k, s] of makerSets.platform) breakdown(byPlatform, k).guestMakers = s.size;
    for (const [k, s] of visitorSets.campaign) {
      const [source, campaign, tag] = k.split("|");
      campaignRow(source, campaign, tag as MetaTag).visitors = s.size;
    }
    for (const [k, s] of makerSets.campaign) {
      const [source, campaign, tag] = k.split("|");
      campaignRow(source, campaign, tag as MetaTag).guestMakers = s.size;
    }

    // Continuous day axis (up to a year).
    const span = Math.min(366, Math.ceil((toMs - Math.max(fromMs, toMs - 366 * DAY_MS)) / DAY_MS));
    const dayList = Array.from({ length: span }, (_, i) => {
      const key = new Date(toMs - (span - 1 - i) * DAY_MS).toISOString().slice(0, 10);
      return daily.get(key) ?? { day: key, visits: 0, signups: 0, orders: 0 };
    });

    // Visitors per campaign name (visits don't keep the ad name).
    const campaignVisitors = new Map<string, Set<string>>();
    for (const [k, set] of visitorSets.campaign) {
      const name = nameKey(k.split("|")[1]);
      if (!name) continue;
      let all = campaignVisitors.get(name);
      if (!all) campaignVisitors.set(name, (all = new Set()));
      for (const ip of set) all.add(ip);
    }
    for (const [name, set] of campaignVisitors) credit2(ourByCampaign, name, { visitors: set.size });
    const ads = joinMetaResults(await adsPromise, { byCampaign: ourByCampaign, byAd: ourByAd });

    const metaLinks = ((links.data ?? []) as Row[])
      .filter((l) => metaPlatformFromSource(l.utm_source as string) != null)
      .map((l) => ({
        slug: l.slug as string,
        source: l.utm_source as string,
        medium: l.utm_medium as string,
        campaign: l.utm_campaign as string,
        clicks: Number(l.clicks ?? 0),
        archived: l.archived_at != null,
      }));

    const byOutcome = (a: MetaFunnel, b: MetaFunnel) => b.revenueCents - a.revenueCents || b.signups - a.signups || b.visits - a.visits;
    return {
      data: {
        from: fromIso,
        to: new Date(toMs).toISOString(),
        setup: {
          pixelId: envId("NEXT_PUBLIC_META_PIXEL_ID"),
          conversionsApi: Boolean(envId("NEXT_PUBLIC_META_PIXEL_ID") && process.env.META_CAPI_ACCESS_TOKEN?.trim()),
          testEventCode: Boolean(process.env.META_CAPI_TEST_EVENT_CODE?.trim()),
          visitsTracking,
        },
        totals,
        allSignups,
        byTag: [...byTag.values()].sort(byOutcome),
        byPlatform: [...byPlatform.values()].sort(byOutcome),
        campaigns: [...campaigns.values()].sort(byOutcome),
        daily: dayList,
        people: people.sort((a, b) => b.signedUpAt.localeCompare(a.signedUpAt)),
        ads,
        links: metaLinks,
      },
      error: null,
    };
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Couldn't build the Meta report" } };
  }
}
