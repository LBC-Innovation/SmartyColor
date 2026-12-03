import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = { ...process.env };

function reply(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

describe("loadMetaAds", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env = { ...env, META_ADS_ACCOUNT_ID: "act_123456789", META_ADS_ACCESS_TOKEN: "test-token" };
    delete process.env.META_CAPI_ACCESS_TOKEN;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...env };
  });

  it("is off without an account id", async () => {
    delete process.env.META_ADS_ACCOUNT_ID;
    const { loadMetaAds } = await import("@/server/marketing/metaAdsApi");
    expect((await loadMetaAds(null)).status).toBe("off");
  });

  it("reads campaigns, ads and days, following pagination", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", (input: string | URL) => {
      const url = new URL(String(input));
      calls.push(url.toString());
      expect(url.pathname).toMatch(/^\/v25\.0\/act_123456789/);
      if (!url.pathname.endsWith("/insights")) return reply({ name: "Colorful Memories", currency: "USD" });
      const level = url.searchParams.get("level");
      if (level === "campaign" && !url.searchParams.get("after")) {
        expect(JSON.parse(url.searchParams.get("time_range")!)).toEqual({ since: "2026-11-02", until: "2026-12-02" });
        return reply({
          data: [{ campaign_id: "c1", campaign_name: "Holiday", spend: "40.50", impressions: "8000", reach: "6000", inline_link_clicks: "120" }],
          paging: { next: `${url.origin}${url.pathname}?level=campaign&after=x` },
        });
      }
      if (level === "campaign") return reply({ data: [{ campaign_id: "c2", campaign_name: "Gift", spend: "9.50", impressions: "2000", reach: "1500", inline_link_clicks: "30" }] });
      if (level === "ad") return reply({ data: [{ ad_id: "a1", ad_name: "Grandma video", adset_name: "US", campaign_name: "Holiday", spend: "40.50", impressions: "8000", reach: "6000", inline_link_clicks: "120" }] });
      return reply({ data: [{ date_start: "2026-12-01", spend: "50", inline_link_clicks: "150" }] });
    });
    const { loadMetaAds } = await import("@/server/marketing/metaAdsApi");
    const data = await loadMetaAds({ since: "2026-11-02", until: "2026-12-02" });
    expect(data.status).toBe("ok");
    expect(data.accountName).toBe("Colorful Memories");
    expect(data.totals).toEqual({ spend: 50, impressions: 10000, reach: 7500, linkClicks: 150 });
    expect(data.campaigns.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(data.ads[0]).toMatchObject({ name: "Grandma video", adset: "US", campaign: "Holiday" });
    expect(data.daily).toEqual([{ day: "2026-12-01", spend: 50, linkClicks: 150 }]);
    expect(calls.every((c) => !c.includes("test-token"))).toBe(true);
  });

  it("explains a token without ads_read", async () => {
    vi.stubGlobal("fetch", (input: string | URL) =>
      String(input).includes("/insights") ? reply({ error: { message: "(#200) Ad account owner has NOT grant ads_management or ads_read permission", code: 200 } }, 403) : reply({}),
    );
    const { loadMetaAds } = await import("@/server/marketing/metaAdsApi");
    const data = await loadMetaAds(null);
    expect(data.status).toBe("error");
    expect(data.message).toMatch(/needs the ads_read permission/);
  });
});
