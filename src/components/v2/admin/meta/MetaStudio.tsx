"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Check, Copy, MousePointerClick, UserRound } from "lucide-react";
import * as api from "@/lib/api/client";
import { META_AD_URL_PARAMETERS, META_PLATFORM_LABELS, META_TAG_LABELS, type MetaPlatform, type MetaTag } from "@/lib/marketing/meta";
import type { MetaBreakdownRow, MetaCampaignRow, MetaPerson, MetaReport } from "@/lib/marketing/metaTypes";
import { DataTable, type Column } from "@/components/v2/admin/DataTable";
import { CHART_COLORS, TrendChart } from "@/components/v2/admin/TrendChart";
import { count, money, percent, shortDate } from "@/components/v2/admin/format";
import {
  Callout,
  EmptyState,
  ErrorPanel,
  KpiGrid,
  KpiTile,
  PageHeader,
  PageLoading,
  RefreshButton,
  Section,
  SegmentedControl,
  StatusPill,
} from "@/components/v2/admin/ui";
import { useUrlParam } from "@/components/v2/admin/useUrlParam";
import { When } from "@/components/v2/admin/location";
import { MetaAdsSections, MetaAdsStatus } from "@/components/v2/admin/meta/MetaAdsSections";

type Period = "7" | "30" | "90" | "365" | "all";
const PERIODS: Array<{ id: Period; label: string }> = [
  { id: "7", label: "7 days" },
  { id: "30", label: "30 days" },
  { id: "90", label: "90 days" },
  { id: "365", label: "1 year" },
  { id: "all", label: "All" },
];

const TAG_TONE: Record<MetaTag, "good" | "warn" | "neutral"> = { ad: "good", link: "warn", untagged: "neutral" };

function rate(part: number, whole: number): string {
  return whole > 0 ? percent((part / whole) * 100, 0) : "—";
}

function costPer(spendCents: number, n: number): string {
  return spendCents > 0 && n > 0 ? money(Math.round(spendCents / n)) : "—";
}

function TagPill({ tag }: { tag: MetaTag }) {
  return <StatusPill tone={TAG_TONE[tag]}>{tag === "ad" ? "Ad" : tag === "link" ? "Tagged link" : "Untagged"}</StatusPill>;
}

function CopyParams() {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <code className="block max-w-full overflow-x-auto whitespace-nowrap rounded-lg bg-white/70 px-2 py-1 font-mono text-xs text-v2-ink">{META_AD_URL_PARAMETERS}</code>
      <button
        type="button"
        className="v2-btn-sm"
        onClick={() =>
          void navigator.clipboard.writeText(META_AD_URL_PARAMETERS).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
          })
        }
      >
        {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/** The funnel as a row of steps with the share that made it to each. */
function Funnel({ report }: { report: MetaReport }) {
  const t = report.totals;
  const ads = report.ads.status === "ok" && report.ads.totals ? report.ads.totals : null;
  const steps = [
    ...(ads ? [{ label: "Ad link clicks", value: ads.linkClicks, note: `${count(ads.impressions)} impressions` }] : []),
    { label: "Visitors", value: t.visitors, note: `${count(t.visits)} visits` },
    {
      label: "Made a page as a guest",
      value: t.guestMakers,
      note: t.visitors ? `${rate(t.guestMakers, t.visitors)} of visitors` : `Guest address${t.guestMakers === 1 ? "" : "es"}, before signing up`,
    },
    { label: "Signed up", value: t.signups, note: t.visitors ? `${rate(t.signups, t.visitors)} of visitors` : `${rate(t.signups, report.allSignups)} of all sign-ups` },
    { label: "Became customers", value: t.newCustomers, note: `${rate(t.newCustomers, t.signups)} of sign-ups` },
  ];
  return (
    <ol className={`grid gap-3 sm:grid-cols-2 ${steps.length > 4 ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
      {steps.map((s, i) => (
        <li key={s.label} className="v2-panel relative px-5 py-4">
          <span className="text-xs font-semibold uppercase tracking-wide text-v2-muted">
            {i + 1}. {s.label}
          </span>
          <span className="mt-1 block text-2xl font-bold tabular-nums text-v2-ink">{count(s.value)}</span>
          <span className="block text-xs text-v2-muted">{s.note}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Facebook & Instagram: what Meta clicks did on the site, from our own records. Meta's side
 * (impressions, clicks, spend) stays in Ads Manager.
 */
export function MetaStudio() {
  const [periodParam, setPeriodParam] = useUrlParam("period");
  const period: Period = PERIODS.some((p) => p.id === periodParam) ? (periodParam as Period) : "30";
  const [report, setReport] = useState<MetaReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await api.adminMetaReport(period);
    setLoading(false);
    if (api.isError(r)) setError(r.error.message);
    else {
      setError(null);
      setReport(r.data);
    }
  }, [period]);

  useEffect(() => {
    let alive = true;
    void api.adminMetaReport(period).then((r) => {
      if (!alive) return;
      setLoading(false);
      if (api.isError(r)) setError(r.error.message);
      else {
        setError(null);
        setReport(r.data);
      }
    });
    return () => {
      alive = false;
    };
  }, [period]);

  const header = (
    <PageHeader
      title="Facebook & Instagram"
      description="What people who arrived from Meta did here: visits, pages, sign-ups and orders. Impressions, ad clicks and spend live in Meta Ads Manager."
      actions={
        <>
          <SegmentedControl ariaLabel="Period" options={PERIODS} value={period} onChange={(p) => setPeriodParam(p === "30" ? null : p)} />
          <RefreshButton onClick={() => void load()} loading={loading} />
        </>
      }
    />
  );

  if (!report) {
    return (
      <div className="space-y-6">
        {header}
        {error ? <ErrorPanel>Couldn&apos;t load the report: {error}</ErrorPanel> : <PageLoading label="Loading Facebook & Instagram" />}
      </div>
    );
  }

  const t = report.totals;
  const tagged = report.byTag.find((r) => r.key === "ad");
  const anyResults = t.visits + t.signups + t.orders > 0;
  const chartDays = report.daily.slice(-Math.min(report.daily.length, period === "7" ? 7 : period === "30" ? 30 : 90));

  const breakdownColumns = (label: (key: string) => ReactNode): Column<MetaBreakdownRow>[] => [
    { key: "key", header: "", cell: (r) => label(r.key), sortValue: (r) => r.key },
    { key: "visitors", header: "Visitors", align: "right", cell: (r) => count(r.visitors), sortValue: (r) => r.visitors },
    { key: "signups", header: "Sign-ups", align: "right", cell: (r) => count(r.signups), sortValue: (r) => r.signups },
    { key: "customers", header: "New customers", align: "right", hideBelow: "md", cell: (r) => count(r.newCustomers), sortValue: (r) => r.newCustomers },
    { key: "revenue", header: "Revenue", align: "right", cell: (r) => money(r.revenueCents), sortValue: (r) => r.revenueCents },
  ];

  const campaignColumns: Column<MetaCampaignRow>[] = [
    {
      key: "campaign",
      header: "Campaign",
      cell: (r) => (
        <span className="min-w-0">
          <span className="block truncate font-semibold text-v2-ink">{r.campaign || "(no campaign tag)"}</span>
          <span className="block truncate text-xs text-v2-muted">{r.source}</span>
        </span>
      ),
      sortValue: (r) => r.campaign,
    },
    { key: "tag", header: "Tagged as", hideBelow: "md", cell: (r) => <TagPill tag={r.tag} />, sortValue: (r) => r.tag },
    { key: "visitors", header: "Visitors", align: "right", cell: (r) => count(r.visitors), sortValue: (r) => r.visitors },
    { key: "signups", header: "Sign-ups", align: "right", cell: (r) => count(r.signups), sortValue: (r) => r.signups },
    { key: "orders", header: "Orders", align: "right", hideBelow: "md", cell: (r) => count(r.orders), sortValue: (r) => r.orders },
    { key: "revenue", header: "Revenue", align: "right", cell: (r) => money(r.revenueCents), sortValue: (r) => r.revenueCents },
    { key: "spend", header: "Spend", align: "right", hideBelow: "lg", cell: (r) => (r.spendCents ? money(r.spendCents) : "—"), sortValue: (r) => r.spendCents },
    { key: "cps", header: "Cost / sign-up", align: "right", hideBelow: "lg", cell: (r) => costPer(r.spendCents, r.signups), sortValue: (r) => (r.signups ? r.spendCents / r.signups : null) },
  ];

  const peopleColumns: Column<MetaPerson>[] = [
    {
      key: "name",
      header: "Customer",
      cell: (r) => (
        <Link href={`/admin/customers?user=${r.userId}`} className="font-semibold text-v2-link hover:underline">
          {r.name ?? "Unnamed account"}
        </Link>
      ),
      sortValue: (r) => r.name ?? "",
    },
    { key: "when", header: "Signed up", cell: (r) => <When iso={r.signedUpAt} />, sortValue: (r) => r.signedUpAt },
    {
      key: "from",
      header: "From",
      hideBelow: "md",
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1.5">
          {META_PLATFORM_LABELS[r.platform]} <TagPill tag={r.tag} />
          {r.campaign ? <span className="text-xs text-v2-muted">{r.campaign}</span> : null}
        </span>
      ),
      sortValue: (r) => r.platform,
    },
    { key: "location", header: "Location", hideBelow: "lg", cell: (r) => r.location ?? <span className="text-v2-muted">Not seen yet</span>, sortValue: (r) => r.location ?? "" },
    { key: "orders", header: "Orders", align: "right", cell: (r) => count(r.orders), sortValue: (r) => r.orders },
    { key: "revenue", header: "Revenue", align: "right", hideBelow: "md", cell: (r) => money(r.revenueCents), sortValue: (r) => r.revenueCents },
  ];

  return (
    <div className="space-y-8">
      {header}
      {error ? <ErrorPanel>Couldn&apos;t refresh: {error}</ErrorPanel> : null}

      <Section title="Tracking status" description="Whether Meta gets told about visits and purchases, and whether this page can tell ads apart.">
        <div className="grid gap-3 lg:grid-cols-2">
          {report.setup.pixelId ? (
            <Callout tone="good" title={`Meta Pixel ${report.setup.pixelId} is installed`}>
              Every page view is sent to Meta, along with sign-ups, book starts, checkouts and purchases. Check live hits in Events
              Manager → Data sources → this pixel → Test events.
            </Callout>
          ) : (
            <Callout tone="critical" title="No Meta Pixel on the site">
              NEXT_PUBLIC_META_PIXEL_ID isn&apos;t set for this deployment, so Meta can&apos;t see visits or conversions.
            </Callout>
          )}
          {report.setup.conversionsApi ? (
            <Callout tone={report.setup.testEventCode ? "warning" : "good"} title={report.setup.testEventCode ? "Server purchases go to Test Events only" : "Server-side purchases are on"}>
              {report.setup.testEventCode
                ? "META_CAPI_TEST_EVENT_CODE is set, so Meta files purchases sent from the server as tests. Remove it once you've checked them."
                : "Each paid order is also sent from the server (Conversions API), so ad blockers don't hide purchases from Meta."}
            </Callout>
          ) : (
            <Callout tone="warning" title="Server-side purchases are off">
              Set META_CAPI_ACCESS_TOKEN so paid orders reach Meta even when the browser blocks the pixel.
            </Callout>
          )}
          <MetaAdsStatus ads={report.ads} />
          {!report.setup.visitsTracking ? (
            <Callout tone="warning" title="Visits aren't being recorded yet">
              The site visits update hasn&apos;t reached this deployment, so visitor counts are zero. Sign-ups and orders still show.
            </Callout>
          ) : null}
          <Callout
            tone={tagged && tagged.visits + tagged.signups > 0 ? "good" : "warning"}
            title={tagged && tagged.visits + tagged.signups > 0 ? "Ad clicks are tagged" : "Ad clicks aren't tagged as ads yet"}
            className="lg:col-span-2"
          >
            Meta adds the same click id to ads and to ordinary posts, so this page can only tell an ad by its link tags. In Ads Manager,
            open each ad, set the website URL to https://colorfulmemories.net/ (not a /go link) and paste this into URL parameters:
            <CopyParams />
            Visits from then on show here by campaign, ad set and ad. Existing links tagged utm_medium=social (like fb-welcome) count as
            &quot;Tagged link&quot;, not ads.
          </Callout>
        </div>
      </Section>

      <MetaAdsSections ads={report.ads} period={period} />

      {!anyResults ? (
        <EmptyState icon={MousePointerClick} title="Nothing from Facebook or Instagram in this period">
          Try a longer period, or check the tracking status above.
        </EmptyState>
      ) : (
        <>
          <Funnel report={report} />

          <KpiGrid>
            <KpiTile label="Sign-ups from Meta" value={count(t.signups)} sub={`${rate(t.signups, report.allSignups)} of all ${count(report.allSignups)} sign-ups`} />
            <KpiTile label="Orders" value={count(t.orders)} sub={`${count(t.newCustomers)} first-time customers`} />
            <KpiTile label="Revenue" value={money(t.revenueCents)} sub="Paid orders, less cancellations and refunds" />
            <KpiTile
              label={report.ads.status === "ok" ? "Spend entered by hand" : "Spend entered"}
              value={t.spendCents ? money(t.spendCents) : "—"}
              sub={t.spendCents ? `${costPer(t.spendCents, t.signups)} per sign-up · ${costPer(t.spendCents, t.newCustomers)} per customer` : "Add Meta spend under Acquisition"}
            />
          </KpiGrid>

          <Section title="Day by day" description="Visits, sign-ups and orders from Meta, in UTC days.">
            <div className="v2-panel p-5">
              <TrendChart
                ariaLabel="Daily visits, sign-ups and orders from Facebook and Instagram"
                labels={chartDays.map((d) => shortDate(`${d.day}T12:00:00Z`))}
                series={[
                  { label: "Visits", values: chartDays.map((d) => d.visits), color: CHART_COLORS.primary, kind: "bar" },
                  { label: "Sign-ups", values: chartDays.map((d) => d.signups), color: CHART_COLORS.cost, kind: "line" },
                  { label: "Orders", values: chartDays.map((d) => d.orders), color: CHART_COLORS.net, kind: "line" },
                ]}
                format={(v) => count(v)}
                axisFormat={(v) => count(v)}
              />
            </div>
          </Section>

          <div className="grid gap-8 xl:grid-cols-2">
            <Section title="Ads vs. other Facebook clicks" description="Only clicks tagged as paid can be counted as ad results.">
              <DataTable
                caption="Results by how the click was tagged"
                columns={breakdownColumns((k) => (
                  <span className="flex flex-col">
                    <TagPill tag={k as MetaTag} />
                    <span className="mt-0.5 text-xs text-v2-muted">{META_TAG_LABELS[k as MetaTag]}</span>
                  </span>
                ))}
                rows={report.byTag}
                rowKey={(r) => r.key}
                defaultSort={{ key: "signups", dir: "desc" }}
                empty={<EmptyState title="No results" />}
              />
            </Section>
            <Section title="By platform" description="Facebook, Instagram, Messenger…, from the link tags or referring site.">
              <DataTable
                caption="Results by Meta platform"
                columns={breakdownColumns((k) => <span className="font-semibold text-v2-ink">{META_PLATFORM_LABELS[k as MetaPlatform] ?? k}</span>)}
                rows={report.byPlatform}
                rowKey={(r) => r.key}
                defaultSort={{ key: "signups", dir: "desc" }}
                empty={<EmptyState title="No results" />}
              />
            </Section>
          </div>

          <Section title="By campaign" description="From utm_campaign. Spend shows where it was entered under Acquisition with the same campaign name.">
            <DataTable
              caption="Results by Meta campaign"
              columns={campaignColumns}
              rows={report.campaigns}
              rowKey={(r) => `${r.source}|${r.campaign}|${r.tag}`}
              defaultSort={{ key: "signups", dir: "desc" }}
              empty={<EmptyState title="No campaigns" />}
            />
          </Section>

          <Section title="People who signed up from Meta" description="Last known location comes from their latest visit.">
            <DataTable
              caption="Accounts credited to Facebook or Instagram"
              columns={peopleColumns}
              rows={report.people}
              rowKey={(r) => r.userId}
              defaultSort={{ key: "when", dir: "desc" }}
              empty={<EmptyState icon={UserRound} title="No sign-ups from Meta in this period" />}
            />
          </Section>
        </>
      )}

      {report.links.length ? (
        <Section title="Campaign links for Meta" description="Short /go links aimed at Facebook or Instagram. Clicks are all time.">
          <div className="v2-panel divide-y divide-gray-100">
            {report.links.map((l) => (
              <div key={l.slug} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <span className="font-mono font-semibold text-v2-ink">/go/{l.slug}</span>
                <span className="text-xs text-v2-muted">
                  {l.source} · {l.medium} · {l.campaign}
                </span>
                {l.archived ? <StatusPill tone="neutral">Archived</StatusPill> : null}
                {/paid|cpc|cpm/.test(l.medium) ? null : <StatusPill tone="warn">Not marked paid</StatusPill>}
                <span className="ml-auto font-semibold tabular-nums text-v2-ink">{count(l.clicks)} clicks</span>
              </div>
            ))}
          </div>
        </Section>
      ) : null}
    </div>
  );
}
