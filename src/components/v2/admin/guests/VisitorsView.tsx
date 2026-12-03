"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Globe, MousePointerClick } from "lucide-react";
import * as api from "@/lib/api/client";
import type { VisitorRow, VisitorsReport } from "@/lib/guests/types";
import { CHANNEL_LABELS, type Channel } from "@/lib/marketing/channel";
import { DataTable, type Column } from "@/components/v2/admin/DataTable";
import { Drawer } from "@/components/v2/admin/Drawer";
import { CHART_COLORS, TrendChart } from "@/components/v2/admin/TrendChart";
import { count, fullDateTime, percent, relativeTime, shortDate } from "@/components/v2/admin/format";
import {
  Callout,
  DefinitionList,
  EmptyState,
  ErrorPanel,
  KpiGrid,
  KpiTile,
  PageHeader,
  PageLoading,
  RefreshButton,
  SearchInput,
  Section,
} from "@/components/v2/admin/ui";
import { useUrlParam } from "@/components/v2/admin/useUrlParam";
import { HideStaffToggle, useHideStaff, useStaffIds } from "@/components/v2/admin/staffFilter";
import { countryName, flag, ipLabel, MapPoint, Place, placeLabel, When } from "@/components/v2/admin/location";

const DEVICE_LABEL = { mobile: "Phone", tablet: "Tablet", desktop: "Computer" } as const;

function channelLabel(id: string | null): string {
  return id && id in CHANNEL_LABELS ? CHANNEL_LABELS[id as Channel] : "Direct / unknown";
}

/** "facebook · fall-promo" or "facebook". */
function sourceLabel(r: { source: string | null; campaign: string | null }): string {
  return [r.source ?? "(direct)", r.campaign].filter(Boolean).join(" · ");
}

type Breakdown = { key: string; label: ReactNode; visitors: number; accounts: number };

function BreakdownList({ rows, total }: { rows: Breakdown[]; total: number }) {
  return (
    <div className="v2-panel divide-y divide-gray-100">
      {rows.map((r) => {
        const share = total > 0 ? (r.visitors / total) * 100 : 0;
        return (
          <div key={r.key} className="flex items-center gap-4 px-5 py-3 text-sm">
            <span className="flex min-w-0 flex-1 items-center gap-2 font-semibold text-v2-ink">{r.label}</span>
            <span className="hidden h-2 w-40 overflow-hidden rounded-full bg-v2-bg-subtle sm:block" aria-hidden>
              <span className="block h-full rounded-full" style={{ width: `${share}%`, background: CHART_COLORS.primary }} />
            </span>
            <span className="hidden w-32 text-right text-xs tabular-nums text-v2-muted sm:inline">
              {count(r.accounts)} with account · {percent(share, 0)}
            </span>
            <span className="w-16 text-right font-semibold tabular-nums text-v2-ink">{count(r.visitors)}</span>
          </div>
        );
      })}
    </div>
  );
}

function breakdown(rows: VisitorRow[], keyOf: (r: VisitorRow) => string, labelOf: (r: VisitorRow) => ReactNode, limit = 12): Breakdown[] {
  const map = new Map<string, Breakdown>();
  for (const r of rows) {
    const key = keyOf(r);
    const cur = map.get(key) ?? { key, label: labelOf(r), visitors: 0, accounts: 0 };
    cur.visitors += 1;
    if (r.accountId) cur.accounts += 1;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => b.visitors - a.visitors).slice(0, limit);
}

/**
 * Every browser session that opened the site in the last 30 days, guest or signed in, grouped by
 * address: where it is, how it first arrived and whether it has an account.
 */
export function VisitorsView({ tabs }: { tabs: ReactNode }) {
  const [report, setReport] = useState<VisitorsReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [openIp, setOpenIp] = useUrlParam("visitor");
  const [hideStaff] = useHideStaff();
  const staffIds = useStaffIds(hideStaff);

  const load = useCallback(async () => {
    const r = await api.adminSiteVisitors();
    setLoading(false);
    if (api.isError(r)) setError(r.error.message);
    else {
      setError(null);
      setReport(r.data);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void api.adminSiteVisitors().then((r) => {
      if (!alive) return;
      setLoading(false);
      if (api.isError(r)) setError(r.error.message);
      else setReport(r.data);
    });
    return () => {
      alive = false;
    };
  }, []);

  const all = useMemo(() => {
    const list = report?.visitors ?? [];
    return hideStaff && staffIds ? list.filter((r) => !r.accountId || !staffIds.has(r.accountId)) : list;
  }, [report, hideStaff, staffIds]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((r) =>
      [r.ip, ipLabel(r.ip), r.city, r.region, r.country, countryName(r.country), r.postal, r.source, r.campaign, channelLabel(r.channel)].some((v) =>
        v?.toLowerCase().includes(q),
      ),
    );
  }, [all, query]);

  const selected = openIp ? (all.find((r) => r.ip === openIp) ?? null) : null;

  const header = (
    <>
      <PageHeader
        title="Guests"
        description="Everyone who opened the site in the last 30 days, with or without an account: rough location, how they first arrived and whether they made an account."
        actions={
          <>
            {report?.visitors.length ? <SearchInput value={query} onChange={setQuery} placeholder="Address, place or source…" label="Search visitors" /> : null}
            <HideStaffToggle />
            <RefreshButton
              onClick={() => {
                setLoading(true);
                void load();
              }}
              loading={loading}
            />
          </>
        }
      />
      {tabs}
    </>
  );

  if (!report) {
    return (
      <div className="space-y-6">
        {header}
        {error ? <ErrorPanel>Couldn&apos;t load visitors: {error}</ErrorPanel> : <PageLoading label="Loading visitors" />}
      </div>
    );
  }

  const visits = all.reduce((s, r) => s + r.visits, 0);
  const withAccount = all.filter((r) => r.accountId).length;
  const guestOnly = all.length - withAccount;
  const countries = new Set(all.map((r) => r.country).filter(Boolean)).size;

  const byCountry = breakdown(
    all,
    (r) => r.country ?? "",
    (r) => (
      <>
        <span aria-hidden>{flag(r.country)}</span>
        <span className="truncate">{countryName(r.country) ?? "Unknown location"}</span>
      </>
    ),
  );
  const byRegion = breakdown(
    all.filter((r) => r.region),
    (r) => `${r.country}/${r.region}`,
    (r) => (
      <>
        <span aria-hidden>{flag(r.country)}</span>
        <span className="truncate">
          {r.region}, {countryName(r.country)}
        </span>
      </>
    ),
  );
  const bySource = breakdown(
    all,
    (r) => `${r.channel ?? "direct"}|${r.source ?? ""}|${r.campaign ?? ""}`,
    (r) => (
      <span className="min-w-0">
        <span className="block truncate">{sourceLabel(r)}</span>
        <span className="block text-xs font-normal text-v2-muted">{channelLabel(r.channel)}</span>
      </span>
    ),
  );

  const columns: Column<VisitorRow>[] = [
    { key: "ip", header: "Address", cell: (r) => <span className="font-mono text-xs text-v2-ink">{ipLabel(r.ip)}</span>, sortValue: (r) => r.ip },
    { key: "place", header: "Location", cell: (r) => <Place row={r} />, sortValue: (r) => placeLabel(r) ?? "" },
    {
      key: "source",
      header: "First arrived from",
      hideBelow: "md",
      cell: (r) => <span className="block max-w-[14rem] truncate">{sourceLabel(r)}</span>,
      sortValue: (r) => sourceLabel(r),
    },
    { key: "visits", header: "Visits", align: "right", cell: (r) => count(r.visits), sortValue: (r) => r.visits },
    {
      key: "account",
      header: "Account",
      hideBelow: "md",
      cell: (r) => (r.accountId ? <span className="font-semibold text-emerald-700">Yes</span> : <span className="text-v2-muted">Guest</span>),
      sortValue: (r) => (r.accountId ? 1 : 0),
    },
    { key: "last", header: "Last seen", cell: (r) => <When iso={r.lastAt} />, sortValue: (r) => r.lastAt },
  ];

  return (
    <div className="space-y-8">
      {header}

      {error ? <ErrorPanel>Couldn&apos;t refresh: {error}</ErrorPanel> : null}

      {!report.tracking ? (
        <Callout tone="warning" title="Visits aren't being recorded yet">
          The database update that stores site visits (migration 0059) hasn&apos;t been applied. Until it is, only guests who made
          a page show, under AI cost.
        </Callout>
      ) : null}

      <KpiGrid>
        <KpiTile
          label="Visitors, last 30 days"
          value={count(all.length)}
          sub={`${count(visits)} visits`}
          trend={report.daily.some((d) => d.visitors) ? report.daily.map((d) => d.visitors) : undefined}
        />
        <KpiTile label="Still guests" value={count(guestOnly)} sub="Never signed in from that address" />
        <KpiTile
          label="With an account"
          value={count(withAccount)}
          sub={all.length ? `${percent((withAccount / all.length) * 100, 0)} of addresses` : "No visitors yet"}
        />
        <KpiTile label="Countries" value={count(countries)} sub={byRegion.length ? `${count(new Set(all.map((r) => `${r.country}/${r.region}`)).size)} states or regions` : "None recorded yet"} />
      </KpiGrid>

      <Section title="Daily visits" description="The last 30 days, in UTC days. A visit is one browser session.">
        <div className="v2-panel p-5">
          {report.daily.some((d) => d.visits) ? (
            <TrendChart
              ariaLabel="Daily site visits over the last 30 days"
              labels={report.daily.map((d) => shortDate(`${d.date}T12:00:00Z`))}
              series={[
                { label: "Visits", values: report.daily.map((d) => d.visits), color: CHART_COLORS.primary, kind: "bar" },
                { label: "Guest visits", values: report.daily.map((d) => d.guestVisits), color: CHART_COLORS.net, kind: "line" },
              ]}
              format={(v) => count(v)}
              axisFormat={(v) => count(v)}
            />
          ) : (
            <EmptyState icon={MousePointerClick} title="No visits recorded in the last 30 days" />
          )}
        </div>
      </Section>

      {all.length ? (
        <div className="grid gap-8 xl:grid-cols-2">
          <Section title="By country" description="Visitors (addresses), last 30 days.">
            <BreakdownList rows={byCountry} total={all.length} />
          </Section>
          <Section title="By source" description="How each address first arrived: campaign tags, ad clicks or the referring site.">
            <BreakdownList rows={bySource} total={all.length} />
          </Section>
          {byRegion.length ? (
            <Section title="By state or region" description="Top 12, last 30 days.">
              <BreakdownList rows={byRegion} total={all.length} />
            </Section>
          ) : null}
        </div>
      ) : null}

      <Section title="By address" description="Click an address for its location and source. IPv6 visitors are grouped by their /64 network.">
        <DataTable
          caption="Site visitors by address"
          columns={columns}
          rows={rows}
          rowKey={(r) => r.ip}
          loading={loading && !report}
          defaultSort={{ key: "last", dir: "desc" }}
          selectedKey={openIp}
          onRowClick={(r) => setOpenIp(r.ip)}
          rowLabel={(r) => `Open ${ipLabel(r.ip)}`}
          empty={
            <EmptyState icon={Globe} title={query ? "No visitor matches that search." : "No visits recorded yet."}>
              {query ? "Try part of the address, a city, a country or a source." : "New visits will appear here within a few seconds."}
            </EmptyState>
          }
          mobileCard={(r) => (
            <span className="flex items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block truncate font-mono text-xs font-semibold text-v2-ink">{ipLabel(r.ip)}</span>
                <span className="mt-0.5 block text-sm text-v2-navy">
                  <Place row={r} />
                </span>
                <span className="block truncate text-xs text-v2-muted">{sourceLabel(r)}</span>
              </span>
              <span className="shrink-0 text-right text-sm">
                <span className="block font-semibold tabular-nums text-v2-ink">{count(r.visits)} visits</span>
                <span className="block text-xs text-v2-muted">{relativeTime(r.lastAt)}</span>
              </span>
            </span>
          )}
        />
      </Section>

      {selected ? <VisitorDrawer key={selected.ip} visitor={selected} onClose={() => setOpenIp(null)} /> : null}
    </div>
  );
}

function VisitorDrawer({ visitor, onClose }: { visitor: VisitorRow; onClose: () => void }) {
  return (
    <Drawer onClose={onClose} width="lg" title={<span className="font-mono">{ipLabel(visitor.ip)}</span>} subtitle={placeLabel(visitor) ?? "Location unknown"}>
      <DefinitionList
        items={[
          {
            label: "Account",
            value: visitor.accountId ? (
              <Link href={`/admin/customers?user=${visitor.accountId}`} className="font-semibold text-v2-link hover:underline">
                Open customer
              </Link>
            ) : (
              "None: never signed in from this address"
            ),
          },
          { label: "Visits", value: count(visitor.visits), note: `${count(visitor.guestVisits)} without being signed in, last 30 days` },
          { label: "First seen", value: <span title={fullDateTime(visitor.firstAt)}>{shortDate(visitor.firstAt)}</span> },
          { label: "Last seen", value: <span title={fullDateTime(visitor.lastAt)}>{relativeTime(visitor.lastAt)}</span> },
          { label: "First arrived from", value: sourceLabel(visitor), note: channelLabel(visitor.channel) },
          ...(visitor.referrer ? [{ label: "Referring site", value: visitor.referrer }] : []),
          ...(visitor.landingPath ? [{ label: "Landing page", value: <span className="font-mono text-xs">{visitor.landingPath}</span> }] : []),
          { label: "Device", value: visitor.device ? DEVICE_LABEL[visitor.device] : "Unknown" },
          { label: "Country", value: visitor.country ? `${flag(visitor.country)} ${countryName(visitor.country)}` : "Unknown" },
          { label: "State / region", value: visitor.region ?? "Unknown" },
          { label: "City", value: visitor.city ?? "Unknown" },
          { label: "Postal code", value: visitor.postal ?? "Unknown" },
          {
            label: "Approximate point",
            note: "From the address, usually right to the city, not the street",
            value: <MapPoint latitude={visitor.latitude} longitude={visitor.longitude} />,
          },
        ]}
      />
    </Drawer>
  );
}
