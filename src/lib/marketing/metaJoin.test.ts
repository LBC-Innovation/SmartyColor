import { describe, expect, it } from "vitest";
import { joinMetaResults, nameKey, roas } from "@/lib/marketing/metaJoin";
import type { MetaAdsData } from "@/lib/marketing/metaTypes";

const ads: MetaAdsData = {
  status: "ok",
  message: null,
  accountName: "Colorful Memories",
  currency: "USD",
  totals: { spend: 150, impressions: 30000, reach: 20000, linkClicks: 600 },
  campaigns: [
    { id: "c1", name: "Holiday Sale", campaign: "Holiday Sale", adset: null, spend: 100, impressions: 20000, reach: 15000, linkClicks: 400 },
    { id: "c2", name: "Grandparents", campaign: "Grandparents", adset: null, spend: 50, impressions: 10000, reach: 8000, linkClicks: 200 },
  ],
  ads: [{ id: "a1", name: "Video – Grandma", campaign: "Holiday Sale", adset: "US moms", spend: 60, impressions: 12000, reach: 9000, linkClicks: 250 }],
  daily: [],
};

describe("joinMetaResults", () => {
  it("matches campaigns and ads by name, ignoring case, spacing and + signs", () => {
    const byCampaign = new Map([[nameKey("holiday+sale "), { visitors: 300, signups: 12, newCustomers: 3, orders: 4, revenueCents: 9000 }]]);
    const byAd = new Map([[nameKey("video – grandma"), { visitors: 0, signups: 5, newCustomers: 1, orders: 1, revenueCents: 2500 }]]);
    const joined = joinMetaResults(ads, { byCampaign, byAd });
    expect(joined.campaignResults.c1.signups).toBe(12);
    expect(joined.campaignResults.c2).toEqual({ visitors: 0, signups: 0, newCustomers: 0, orders: 0, revenueCents: 0 });
    expect(joined.adResults.a1.revenueCents).toBe(2500);
  });

  it("works out ROAS only for USD accounts with spend", () => {
    expect(roas(9000, 100, "USD")).toBeCloseTo(0.9);
    expect(roas(9000, 0, "USD")).toBeNull();
    expect(roas(9000, 100, "EUR")).toBeNull();
  });
});
