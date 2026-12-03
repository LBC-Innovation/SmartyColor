import type { MetaAdsData, MetaAdsJoined, MetaResults } from "@/lib/marketing/metaTypes";

/**
 * Lines Meta's campaigns and ads up with what their clicks did here. The ad's URL parameters put
 * {{campaign.name}} in utm_campaign and {{ad.name}} in utm_content, so names are the join key.
 */

/** "Holiday  Sale " and "holiday sale" match; so do names that went through a + for a space. */
export function nameKey(name: string | null | undefined): string {
  return (name ?? "").replace(/\+/g, " ").trim().replace(/\s+/g, " ").toLowerCase();
}

export function emptyResults(): MetaResults {
  return { visitors: 0, signups: 0, newCustomers: 0, orders: 0, revenueCents: 0 };
}

export function addResults(into: MetaResults, from: Partial<MetaResults>): void {
  into.visitors += from.visitors ?? 0;
  into.signups += from.signups ?? 0;
  into.newCustomers += from.newCustomers ?? 0;
  into.orders += from.orders ?? 0;
  into.revenueCents += from.revenueCents ?? 0;
}

/**
 * ours: results keyed by nameKey(utm_campaign) and nameKey(utm_content). Each Meta campaign and ad
 * gets the results whose key matches its name (by Meta id in the output); unmatched ones get zeros.
 */
export function joinMetaResults(
  ads: MetaAdsData,
  ours: { byCampaign: Map<string, MetaResults>; byAd: Map<string, MetaResults> },
): MetaAdsJoined {
  const campaignResults: Record<string, MetaResults> = {};
  for (const c of ads.campaigns) campaignResults[c.id] = { ...(ours.byCampaign.get(nameKey(c.name)) ?? emptyResults()) };
  const adResults: Record<string, MetaResults> = {};
  for (const a of ads.ads) adResults[a.id] = { ...(ours.byAd.get(nameKey(a.name)) ?? emptyResults()) };
  return { ...ads, campaignResults, adResults };
}

/** Return on ad spend: revenue ÷ spend, when the account bills in USD. Null otherwise. */
export function roas(revenueCents: number, spend: number, currency: string | null): number | null {
  if (currency !== "USD" || spend <= 0) return null;
  return revenueCents / 100 / spend;
}
