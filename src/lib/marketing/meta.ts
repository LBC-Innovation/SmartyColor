import { classifyChannel, type ChannelInput } from "@/lib/marketing/channel";

/**
 * Recognises visits, sign-ups and orders that came from Meta (Facebook, Instagram, Messenger,
 * Threads, Audience Network), and how the click was tagged. Pure: used by the admin
 * Facebook & Instagram report on stored touches and site visits.
 */

export type MetaPlatform = "facebook" | "instagram" | "messenger" | "threads" | "audience_network" | "meta";

export const META_PLATFORM_LABELS: Record<MetaPlatform, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  messenger: "Messenger",
  threads: "Threads",
  audience_network: "Audience Network",
  meta: "Facebook or Instagram",
};

/**
 * How a Meta click was tagged:
 * - ad:       tags say it was paid (utm_medium cpc, paid, paid_social…). Only these can be counted as ad results.
 * - link:     a tagged link that isn't marked paid (utm_medium social, or a source with no medium),
 *             e.g. a post, a bio link, or an ad whose link was tagged like a post.
 * - untagged: only Meta's own click id (fbclid) or referring site, so paid and unpaid look alike.
 */
export type MetaTag = "ad" | "link" | "untagged";

export const META_TAG_LABELS: Record<MetaTag, string> = {
  ad: "Tagged as an ad",
  link: "Tagged link (not marked paid)",
  untagged: "Untagged click",
};

/** utm_source values (Meta's own {{site_source_name}} codes included) and the platform behind each. */
const SOURCE_NAMES: Record<string, MetaPlatform> = {
  fb: "facebook",
  facebook: "facebook",
  facebook_ads: "facebook",
  fb_ads: "facebook",
  ig: "instagram",
  instagram: "instagram",
  insta: "instagram",
  instagram_ads: "instagram",
  msg: "messenger",
  messenger: "messenger",
  threads: "threads",
  an: "audience_network",
  audience_network: "audience_network",
  meta: "meta",
  meta_ads: "meta",
};

/** Platform for a source name or a referring hostname ("l.facebook.com", "instagram.com"). */
export function metaPlatformFromSource(raw: string | null | undefined): MetaPlatform | null {
  const value = (raw ?? "").trim().toLowerCase();
  if (!value) return null;
  if (SOURCE_NAMES[value]) return SOURCE_NAMES[value];
  const host = value.replace(/^(www|m|l|lm|web|mobile|business)\./, "");
  if (/(^|\.)(facebook\.com|fb\.com|fb\.me|fb\.watch)$/.test(host)) return "facebook";
  if (/(^|\.)instagram\.com$/.test(host)) return "instagram";
  if (/(^|\.)(messenger\.com|m\.me)$/.test(host)) return "messenger";
  if (/(^|\.)(threads\.net|threads\.com)$/.test(host)) return "threads";
  return null;
}

/** The Meta platform a touch came from, or null when it didn't come from Meta. */
export function metaPlatform(t: ChannelInput): MetaPlatform | null {
  const bySource = metaPlatformFromSource(t.utm_source);
  if (bySource) return bySource;
  // A source naming another site wins over a stray click id.
  if (t.utm_source) return null;
  const byReferrer = metaPlatformFromSource(t.referrer);
  if (byReferrer) return byReferrer;
  return t.fbclid ? "meta" : null;
}

export function metaTag(t: ChannelInput): MetaTag {
  if (classifyChannel(t) === "paid_social") return "ad";
  return t.utm_source || t.utm_campaign ? "link" : "untagged";
}

/** Same, for a stored site visit: its channel and whether it carried a campaign or source tag. */
export function metaTagForVisit(channel: string | null, source: string | null, campaign: string | null): MetaTag {
  if (channel === "paid_social") return "ad";
  if (campaign) return "link";
  // sourceName() stores a referring host ("l.facebook.com") or "facebook" for a bare fbclid.
  return source && SOURCE_NAMES[source.toLowerCase()] && source.toLowerCase() !== "facebook" ? "link" : "untagged";
}

/**
 * What to paste into the "URL parameters" box of a Meta ad (Ads Manager, ad level). Meta fills
 * the {{…}} values per click, so each visit carries the platform, campaign, ad set and ad.
 */
export const META_AD_URL_PARAMETERS =
  "utm_source={{site_source_name}}&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_term={{adset.name}}&utm_content={{ad.name}}&utm_id={{campaign.id}}";
