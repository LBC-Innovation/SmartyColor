import type { MetaPlatform, MetaTag } from "@/lib/marketing/meta";

/** What the Facebook & Instagram admin page shows (/admin/meta). */

export type MetaFunnel = {
  /** Site visits (browser sessions) that arrived from Meta. */
  visits: number;
  /** Distinct addresses among those visits. */
  visitors: number;
  /** Guest addresses from Meta that made at least one coloring page without an account. */
  guestMakers: number;
  signups: number;
  /** Accounts from Meta whose first paid order fell in the period. */
  newCustomers: number;
  orders: number;
  revenueCents: number;
};

export type MetaBreakdownRow = MetaFunnel & { key: string };

export type MetaCampaignRow = MetaFunnel & {
  source: string;
  campaign: string;
  tag: MetaTag;
  spendCents: number;
};

export type MetaPerson = {
  userId: string;
  name: string | null;
  signedUpAt: string;
  platform: MetaPlatform;
  tag: MetaTag;
  campaign: string | null;
  orders: number;
  revenueCents: number;
  /** "Austin, TX, US" from the account's latest site visit; null when none was recorded. */
  location: string | null;
};

export type MetaReport = {
  from: string;
  to: string;
  setup: {
    /** The browser pixel id the site is built with; null when unset. */
    pixelId: string | null;
    /** Server-side Purchase events (Conversions API) are configured. */
    conversionsApi: boolean;
    /** A test event code is set: Meta then files server events under Test Events only. */
    testEventCode: boolean;
    /** Site visits (migration 0059) are being recorded. */
    visitsTracking: boolean;
  };
  totals: MetaFunnel & { spendCents: number };
  /** Every sign-up in the period, for Meta's share. */
  allSignups: number;
  byTag: MetaBreakdownRow[];
  byPlatform: MetaBreakdownRow[];
  campaigns: MetaCampaignRow[];
  daily: Array<{ day: string; visits: number; signups: number; orders: number }>;
  people: MetaPerson[];
  /** Meta's own numbers (Marketing API), with our results matched by campaign and ad name. */
  ads: MetaAdsJoined;
  /** Short campaign links aimed at Meta, with their all-time clicks. */
  links: Array<{ slug: string; source: string; medium: string; campaign: string; clicks: number; archived: boolean }>;
};

/** One campaign or ad as Meta reports it. Spend is in the ad account's currency (units, not cents). */
export type MetaAdsRow = {
  id: string;
  /** Campaign name for campaign rows, ad name for ad rows. */
  name: string;
  campaign: string;
  adset: string | null;
  spend: number;
  impressions: number;
  reach: number;
  linkClicks: number;
};

/** Meta's side of the period, from the Marketing API. */
export type MetaAdsData = {
  /** off: not configured; error: Meta refused (message says why); ok: loaded. */
  status: "off" | "error" | "ok";
  message: string | null;
  accountName: string | null;
  currency: string | null;
  totals: { spend: number; impressions: number; reach: number; linkClicks: number } | null;
  campaigns: MetaAdsRow[];
  ads: MetaAdsRow[];
  /** Per day (or per month for all time), in the ad account's time zone. */
  daily: Array<{ day: string; spend: number; linkClicks: number }>;
};

/** What happened here after the clicks, matched to a Meta campaign or ad by name. */
export type MetaResults = { visitors: number; signups: number; newCustomers: number; orders: number; revenueCents: number };

export type MetaAdsJoined = MetaAdsData & {
  campaignResults: Record<string, MetaResults>;
  adResults: Record<string, MetaResults>;
};
