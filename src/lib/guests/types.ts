/** One guest address (IPv4, or an IPv6 /64 written "v6/2001:db8:1:2") and what its AI calls cost. */
export type GuestIpRow = {
  ip: string;
  calls: number;
  costUsd: number;
  firstAt: string;
  lastAt: string;
  /** ISO 3166-1 alpha-2, e.g. "US". Null when the platform reported no location (local dev). */
  country: string | null;
  /** ISO 3166-2 subdivision code without the country, e.g. "CA" for California. */
  region: string | null;
  city: string | null;
  postal: string | null;
  latitude: number | null;
  longitude: number | null;
};

export type GuestCostTotals = { calls: number; costUsd: number; ips: number };

export type GuestCostsReport = {
  /** False until migration 0033 is applied; the page then only shows unattributed totals. */
  tracking: boolean;
  allTime: GuestCostTotals;
  last30d: GuestCostTotals;
  /** The last 30 UTC days, oldest first, zero-filled. Includes unattributed calls. */
  daily: Array<{ date: string; costUsd: number; calls: number }>;
  byIp: GuestIpRow[];
  byCountry: Array<{ country: string | null; calls: number; costUsd: number; ips: number }>;
  /**
   * Calls with no account and no address: guests from before addresses were recorded, and calls by
   * accounts that were since deleted. Null when there are none.
   */
  unattributed: { calls: number; costUsd: number; firstAt: string; lastAt: string } | null;
};

export type GuestCall = {
  id: string;
  at: string;
  operation: string;
  modelId: string;
  costUsd: number;
  country: string | null;
  region: string | null;
  city: string | null;
};

/** Phone, tablet or computer, from the browser's user agent. */
export type VisitDevice = "mobile" | "tablet" | "desktop";

/** One address's site visits (guest or signed in), from migration 0059's site_visits. */
export type VisitorRow = {
  ip: string;
  visits: number;
  /** Visits made without being signed in. */
  guestVisits: number;
  firstAt: string;
  lastAt: string;
  country: string | null;
  region: string | null;
  city: string | null;
  postal: string | null;
  latitude: number | null;
  longitude: number | null;
  device: VisitDevice | null;
  /** How the address first arrived in the period: channel id (see CHANNELS), source and campaign. */
  channel: string | null;
  source: string | null;
  campaign: string | null;
  landingPath: string | null;
  referrer: string | null;
  /** The account most recently seen on this address, ever. Null when it never signed in. */
  accountId: string | null;
};

export type VisitorsReport = {
  /** False until migration 0059 is applied. */
  tracking: boolean;
  /** The last 30 days, by address, newest first. */
  visitors: VisitorRow[];
  /** The last 30 UTC days, oldest first, zero-filled. */
  daily: Array<{ date: string; visits: number; visitors: number; guestVisits: number }>;
};

/** Where an account was first seen and last seen, from its site visits. */
export type UserLocation = {
  visits: number;
  first: {
    at: string;
    ip: string;
    country: string | null;
    region: string | null;
    city: string | null;
    channel: string | null;
    source: string | null;
    campaign: string | null;
  };
  last: {
    at: string;
    ip: string;
    country: string | null;
    region: string | null;
    city: string | null;
    postal: string | null;
    latitude: number | null;
    longitude: number | null;
    device: VisitDevice | null;
  };
};

/** One guest-funnel visitor (a browser) in the report period: how it arrived and how far it got. */
export type FunnelVisitor = {
  visitorId: string;
  firstAt: string;
  lastAt: string;
  sessions: number;
  ip: string | null;
  device: VisitDevice | null;
  channel: string | null;
  source: string | null;
  campaign: string | null;
  landingPath: string | null;
  /** Every step it reached at least once (see FUNNEL_STEPS). */
  steps: string[];
  /** Deepest scroll on its landing page, in percent; null when it never scrolled a quarter. */
  maxDepth: number | null;
  /** Longest time on its landing page in one go, in seconds. */
  landingSeconds: number | null;
  exitWhere: string | null;
  exitAnswer: string | null;
  /** The account it signed up as, when it did. */
  accountId: string | null;
};

export type FunnelReport = {
  /** False until migration 0066 is applied. */
  tracking: boolean;
  /** The last 30 days, newest first. */
  visitors: FunnelVisitor[];
};
