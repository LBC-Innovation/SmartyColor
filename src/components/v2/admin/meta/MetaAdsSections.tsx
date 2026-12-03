"use client";

import type { MetaAdsJoined, MetaAdsRow, MetaResults } from "@/lib/marketing/metaTypes";
import { roas } from "@/lib/marketing/metaJoin";
import { DataTable, type Column } from "@/components/v2/admin/DataTable";
import { CHART_COLORS, TrendChart } from "@/components/v2/admin/TrendChart";
import { count, money, percent, shortDate } from "@/components/v2/admin/format";
import { Callout, EmptyState, KpiGrid, KpiTile, Section } from "@/components/v2/admin/ui";

/** Meta's own numbers (Marketing API) next to what the clicks did here. */

function currencyFormat(value: number | null, currency: string | null, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return "—";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency ?? "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  } catch {
    return `${value.toFixed(digits)} ${currency ?? ""}`.trim();
  }
}

function per(spend: number, n: number): number | null {
  return spend > 0 && n > 0 ? spend / n : null;
}

function ctr(clicks: number, impressions: number): string {
  return impressions > 0 ? percent((clicks / impressions) * 100, 2) : "—";
}

function roasLabel(value: number | null): string {
  return value == null ? "—" : `${value.toFixed(2)}×`;
}

function sumResults(rows: Record<string, MetaResults>): MetaResults {
  const t = { visitors: 0, signups: 0, newCustomers: 0, orders: 0, revenueCents: 0 };
  for (const r of Object.values(rows)) {
    t.visitors += r.visitors;
    t.signups += r.signups;
    t.newCustomers += r.newCustomers;
    t.orders += r.orders;
    t.revenueCents += r.revenueCents;
  }
  return t;
}

/** The status card for the Tracking status section. */
export function MetaAdsStatus({ ads }: { ads: MetaAdsJoined }) {
  if (ads.status === "ok") {
    return (
      <Callout tone="good" title={`Connected to Meta Ads${ads.accountName ? `: ${ads.accountName}` : ""}`}>
        Spend, impressions and link clicks come from Meta and refresh every 10 minutes. Days follow the ad account&apos;s time zone.
      </Callout>
    );
  }
  if (ads.status === "error") {
    return (
      <Callout tone="critical" title="Meta Ads didn't answer">
        {ads.message ?? "Meta refused the request."} Check META_ADS_ACCOUNT_ID and META_ADS_ACCESS_TOKEN in Vercel.
      </Callout>
    );
  }
  return (
    <Callout tone="info" title="Meta Ads spend isn't connected">
      To see spend, impressions and clicks here, set META_ADS_ACCOUNT_ID (the number in Ads Manager&apos;s URL after act=) and
      META_ADS_ACCESS_TOKEN (a System User token with ads_read on that ad account) in Vercel, then redeploy.
    </Callout>
  );
}

type JoinedRow = MetaAdsRow & { results: MetaResults };

/** KPIs, daily spend, and the campaign and ad tables. Renders nothing until Meta Ads is connected. */
export function MetaAdsSections({ ads, period }: { ads: MetaAdsJoined; period: string }) {
  if (ads.status !== "ok" || !ads.totals) return null;
  const cur = ads.currency;
  const t = ads.totals;
  const ours = sumResults(ads.campaignResults);
  const campaigns: JoinedRow[] = ads.campaigns.map((c) => ({ ...c, results: ads.campaignResults[c.id] }));
  const adRows: JoinedRow[] = ads.ads.map((a) => ({ ...a, results: ads.adResults[a.id] }));
  const hasDaily = ads.daily.some((d) => d.spend > 0 || d.linkClicks > 0);
  const daily = period === "all" ? ads.daily : ads.daily.slice(-90);

  const resultColumns: Column<JoinedRow>[] = [
    { key: "signups", header: "Sign-ups", align: "right", cell: (r) => count(r.results.signups), sortValue: (r) => r.results.signups, footer: count(ours.signups) },
    { key: "orders", header: "Orders", align: "right", hideBelow: "md", cell: (r) => count(r.results.orders), sortValue: (r) => r.results.orders },
    { key: "revenue", header: "Revenue", align: "right", cell: (r) => money(r.results.revenueCents), sortValue: (r) => r.results.revenueCents },
    {
      key: "cps",
      header: "Cost / sign-up",
      align: "right",
      hideBelow: "lg",
      cell: (r) => currencyFormat(per(r.spend, r.results.signups), cur),
      sortValue: (r) => per(r.spend, r.results.signups),
    },
    {
      key: "roas",
      header: "ROAS",
      align: "right",
      hideBelow: "lg",
      cell: (r) => roasLabel(roas(r.results.revenueCents, r.spend, cur)),
      sortValue: (r) => roas(r.results.revenueCents, r.spend, cur),
    },
  ];

  const campaignColumns: Column<JoinedRow>[] = [
    { key: "name", header: "Campaign", cell: (r) => <span className="font-semibold text-v2-ink">{r.name}</span>, sortValue: (r) => r.name, footer: "Total" },
    { key: "spend", header: "Spend", align: "right", cell: (r) => currencyFormat(r.spend, cur), sortValue: (r) => r.spend, footer: currencyFormat(t.spend, cur) },
    { key: "impr", header: "Impressions", align: "right", hideBelow: "lg", cell: (r) => count(r.impressions), sortValue: (r) => r.impressions, footer: count(t.impressions) },
    { key: "clicks", header: "Link clicks", align: "right", cell: (r) => count(r.linkClicks), sortValue: (r) => r.linkClicks, footer: count(t.linkClicks) },
    { key: "ctr", header: "CTR", align: "right", hideBelow: "xl", cell: (r) => ctr(r.linkClicks, r.impressions), sortValue: (r) => (r.impressions ? r.linkClicks / r.impressions : null) },
    { key: "visitors", header: "Visitors", align: "right", hideBelow: "md", cell: (r) => count(r.results.visitors), sortValue: (r) => r.results.visitors },
    ...resultColumns,
  ];

  const adColumns: Column<JoinedRow>[] = [
    {
      key: "name",
      header: "Ad",
      cell: (r) => (
        <span className="min-w-0">
          <span className="block truncate font-semibold text-v2-ink">{r.name}</span>
          <span className="block truncate text-xs text-v2-muted">
            {r.campaign}
            {r.adset ? ` · ${r.adset}` : ""}
          </span>
        </span>
      ),
      sortValue: (r) => r.name,
    },
    { key: "spend", header: "Spend", align: "right", cell: (r) => currencyFormat(r.spend, cur), sortValue: (r) => r.spend },
    { key: "clicks", header: "Link clicks", align: "right", cell: (r) => count(r.linkClicks), sortValue: (r) => r.linkClicks },
    { key: "ctr", header: "CTR", align: "right", hideBelow: "xl", cell: (r) => ctr(r.linkClicks, r.impressions), sortValue: (r) => (r.impressions ? r.linkClicks / r.impressions : null) },
    ...resultColumns.map((c) => ({ ...c, footer: undefined })),
  ];

  return (
    <>
      <Section title="Meta Ads" description="Meta's numbers for the period, with the sign-ups and orders their clicks led to here (matched by campaign and ad name).">
        <KpiGrid>
          <KpiTile label="Ad spend" value={currencyFormat(t.spend, cur)} sub={`${count(t.impressions)} impressions · ${count(t.reach)} people reached`} />
          <KpiTile label="Link clicks" value={count(t.linkClicks)} sub={`${ctr(t.linkClicks, t.impressions)} of impressions · ${currencyFormat(per(t.spend, t.linkClicks), cur)} per click`} />
          <KpiTile
            label="Cost per sign-up"
            value={currencyFormat(per(t.spend, ours.signups), cur)}
            sub={`${count(ours.signups)} sign-ups from these campaigns · ${currencyFormat(per(t.spend, ours.newCustomers), cur)} per customer`}
          />
          <KpiTile
            label="Return on ad spend"
            value={roasLabel(roas(ours.revenueCents, t.spend, cur))}
            sub={`${money(ours.revenueCents)} revenue from ${count(ours.orders)} order${ours.orders === 1 ? "" : "s"}`}
          />
        </KpiGrid>
      </Section>

      {hasDaily ? (
        <Section title="Spend and link clicks" description={period === "all" ? "Per month, from Meta." : "Per day, from Meta, in the ad account's time zone."}>
          <div className="v2-panel p-5">
            <TrendChart
              ariaLabel="Meta ad spend and link clicks over time"
              labels={daily.map((d) => shortDate(`${d.day}T12:00:00Z`))}
              series={[
                { label: "Spend", values: daily.map((d) => d.spend), color: CHART_COLORS.cost, kind: "bar" },
                { label: "Link clicks", values: daily.map((d) => d.linkClicks), color: CHART_COLORS.primary, kind: "line" },
              ]}
              format={(v) => (Number.isInteger(v) ? count(v) : v.toFixed(2))}
              axisFormat={(v) => count(v)}
            />
          </div>
        </Section>
      ) : null}

      <Section title="Ad campaigns" description="Every campaign that ran in the period. Sign-ups and orders match when the ad's URL parameters carry the campaign name.">
        <DataTable
          caption="Meta ad campaigns with spend and results"
          columns={campaignColumns}
          rows={campaigns}
          rowKey={(r) => r.id}
          defaultSort={{ key: "spend", dir: "desc" }}
          empty={<EmptyState title="No campaign spent anything in this period" />}
        />
      </Section>

      {adRows.length ? (
        <Section title="Ads" description="Each ad, with sign-ups and orders matched by ad name (utm_content). Visits don't keep the ad name, so there's no visitor count here.">
          <DataTable caption="Meta ads with spend and results" columns={adColumns} rows={adRows} rowKey={(r) => r.id} defaultSort={{ key: "spend", dir: "desc" }} />
        </Section>
      ) : null}
    </>
  );
}
