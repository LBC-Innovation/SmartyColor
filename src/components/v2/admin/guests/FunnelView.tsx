"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Filter, MessageCircleQuestion, MousePointerClick } from "lucide-react";
import * as api from "@/lib/api/client";
import type { FunnelReport, FunnelVisitor } from "@/lib/guests/types";
import { EXIT_LABELS } from "@/lib/funnel/steps";
import {
  exitAnswers,
  FUNNEL_STAGES,
  funnelBars,
  furthestStage,
  landingSummary,
  segmentRows,
  signedUp,
  type SegmentRow,
} from "@/lib/funnel/report";
import { CHANNEL_LABELS, type Channel } from "@/lib/marketing/channel";
import { DataTable, type Column } from "@/components/v2/admin/DataTable";
import { CHART_COLORS } from "@/components/v2/admin/TrendChart";
import { count, percent } from "@/components/v2/admin/format";
import { Callout, EmptyState, ErrorPanel, KpiGrid, KpiTile, PageHeader, PageLoading, RefreshButton, Section } from "@/components/v2/admin/ui";
import { ipLabel, When } from "@/components/v2/admin/location";

const DEVICE_LABEL: Record<string, string> = { mobile: "Phone", tablet: "Tablet", desktop: "Computer" };

function channelLabel(id: string | null): string {
  return id && id in CHANNEL_LABELS ? CHANNEL_LABELS[id as Channel] : "Direct / unknown";
}

/** "Paid social · 6998546313154" or "Direct / unknown". */
function sourceKey(v: FunnelVisitor): string {
  const parts = [channelLabel(v.channel)];
  const detail = v.campaign ?? (v.source && v.source !== "(direct)" ? v.source : null);
  if (detail) parts.push(detail);
  return parts.join(" · ");
}

function deviceKey(v: FunnelVisitor): string {
  return v.device ? DEVICE_LABEL[v.device] : "Unknown device";
}

function landingKey(v: FunnelVisitor): string {
  if (!v.landingPath) return "(no landing page: went straight to the app)";
  return v.landingPath === "/" ? "Home page (/)" : v.landingPath;
}

function seconds(s: number | null): string {
  if (s == null) return "—";
  if (s < 60) return `${Math.round(s)}s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

function FunnelBars({ visitors }: { visitors: FunnelVisitor[] }) {
  const bars = funnelBars(visitors);
  return (
    <div className="v2-panel divide-y divide-gray-100">
      {bars.map((b) => (
        <div key={b.id} className="flex items-center gap-4 px-5 py-3 text-sm">
          <span className="w-40 shrink-0 font-semibold text-v2-ink">{b.label}</span>
          <span className="h-3 flex-1 overflow-hidden rounded-full bg-v2-bg-subtle" aria-hidden>
            <span className="block h-full rounded-full" style={{ width: `${b.ofAll}%`, background: CHART_COLORS.primary }} />
          </span>
          <span className="hidden w-36 text-right text-xs tabular-nums text-v2-muted sm:inline">
            {b.ofPrevious == null ? "" : `${percent(b.ofPrevious, 0)} of the step before`}
          </span>
          <span className="w-24 text-right tabular-nums">
            <span className="font-semibold text-v2-ink">{count(b.visitors)}</span>{" "}
            <span className="text-xs text-v2-muted">{percent(b.ofAll, 0)}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function SegmentTable({ rows, caption, label }: { rows: SegmentRow[]; caption: string; label: string }) {
  const rate = (id: string) => (r: SegmentRow) => percent(r.rates[id] ?? 0, 0);
  const columns: Column<SegmentRow>[] = [
    { key: "key", header: label, cell: (r) => <span className="block max-w-[18rem] truncate font-semibold text-v2-ink">{r.key}</span>, sortValue: (r) => r.key },
    { key: "visitors", header: "Visitors", align: "right", cell: (r) => count(r.visitors), sortValue: (r) => r.visitors },
    { key: "tapped", header: "Tapped", align: "right", hideBelow: "md", cell: rate("tapped"), sortValue: (r) => r.rates.tapped },
    { key: "studio", header: "Studio", align: "right", cell: rate("studio"), sortValue: (r) => r.rates.studio },
    { key: "picked", header: "Photo", align: "right", cell: rate("picked"), sortValue: (r) => r.rates.picked },
    { key: "made", header: "Page made", align: "right", cell: rate("made"), sortValue: (r) => r.rates.made },
    { key: "signed", header: "Signed up", align: "right", hideBelow: "md", cell: (r) => count(r.signedUp), sortValue: (r) => r.signedUp },
  ];
  return <DataTable caption={caption} columns={columns} rows={rows} rowKey={(r) => r.key} defaultSort={{ key: "visitors", dir: "desc" }} />;
}

/**
 * Guest funnel: how far visitors without an account get, from the landing page to a finished page
 * and sign-up, split by source, device and landing page; how long they stay on the landing page;
 * and what the exit question says stopped them.
 */
export function FunnelView({ tabs }: { tabs: ReactNode }) {
  const [report, setReport] = useState<FunnelReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState("all");
  const [device, setDevice] = useState("all");

  const load = useCallback(async () => {
    const r = await api.adminGuestFunnel();
    setLoading(false);
    if (api.isError(r)) setError(r.error.message);
    else {
      setError(null);
      setReport(r.data);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void api.adminGuestFunnel().then((r) => {
      if (!alive) return;
      setLoading(false);
      if (api.isError(r)) setError(r.error.message);
      else setReport(r.data);
    });
    return () => {
      alive = false;
    };
  }, []);

  const all = useMemo(() => report?.visitors ?? [], [report]);
  const sources = useMemo(() => segmentRows(all, sourceKey).map((r) => r.key), [all]);
  const devices = useMemo(() => segmentRows(all, deviceKey).map((r) => r.key), [all]);
  const visitors = useMemo(
    () => all.filter((v) => (source === "all" || sourceKey(v) === source) && (device === "all" || deviceKey(v) === device)),
    [all, source, device],
  );

  const header = (
    <>
      <PageHeader
        title="Guests"
        description="How far visitors without an account get, from the first page they see to a finished coloring page and sign-up. Last 30 days; one visitor is one browser."
        actions={
          <RefreshButton
            onClick={() => {
              setLoading(true);
              void load();
            }}
            loading={loading}
          />
        }
      />
      {tabs}
    </>
  );

  if (!report) {
    return (
      <div className="space-y-6">
        {header}
        {error ? <ErrorPanel>Couldn&apos;t load the funnel: {error}</ErrorPanel> : <PageLoading label="Loading the funnel" />}
      </div>
    );
  }

  const bars = funnelBars(visitors);
  const pct = (id: string) => bars.find((b) => b.id === id)?.ofAll ?? 0;
  const signups = visitors.filter(signedUp).length;
  const landing = landingSummary(visitors);
  const answers = exitAnswers(visitors);
  const asked = visitors.filter((v) => v.steps.includes("exit_shown")).length;
  const failed = visitors.filter((v) => v.steps.includes("generation_failed")).length;
  const limited = visitors.filter((v) => v.steps.includes("guest_limit_shown")).length;

  const visitorColumns: Column<FunnelVisitor>[] = [
    { key: "last", header: "Last seen", cell: (v) => <When iso={v.lastAt} />, sortValue: (v) => v.lastAt },
    { key: "source", header: "Arrived from", cell: (v) => <span className="block max-w-[14rem] truncate">{sourceKey(v)}</span>, sortValue: sourceKey },
    { key: "device", header: "Device", hideBelow: "md", cell: deviceKey, sortValue: deviceKey },
    {
      key: "landing",
      header: "Landing page",
      hideBelow: "lg",
      cell: (v) => (
        <span className="text-xs text-v2-muted">
          {v.landingPath ?? "—"} · {seconds(v.landingSeconds)} · {v.maxDepth ? `${v.maxDepth}% read` : "didn't scroll"}
        </span>
      ),
      sortValue: (v) => v.landingSeconds ?? -1,
    },
    {
      key: "furthest",
      header: "Got as far as",
      cell: (v) => (
        <span className="font-semibold text-v2-ink">
          {FUNNEL_STAGES[furthestStage(v)].label}
          {signedUp(v) ? <span className="ml-1 text-emerald-700">· signed up</span> : null}
        </span>
      ),
      sortValue: (v) => furthestStage(v) + (signedUp(v) ? 0.5 : 0),
    },
    {
      key: "exit",
      header: "Said",
      hideBelow: "md",
      cell: (v) => (v.exitAnswer ? EXIT_LABELS[v.exitAnswer] ?? v.exitAnswer : <span className="text-v2-muted">—</span>),
      sortValue: (v) => v.exitAnswer ?? "",
    },
    { key: "ip", header: "Address", hideBelow: "xl", cell: (v) => <span className="font-mono text-xs">{v.ip ? ipLabel(v.ip) : "—"}</span>, sortValue: (v) => v.ip ?? "" },
  ];

  return (
    <div className="space-y-8">
      {header}

      {error ? <ErrorPanel>Couldn&apos;t refresh: {error}</ErrorPanel> : null}

      {!report.tracking ? (
        <Callout tone="warning" title="The guest funnel isn't being recorded yet">
          The database update that stores funnel steps (migration 0066) hasn&apos;t been applied.
        </Callout>
      ) : null}

      {all.length ? (
        <div className="flex flex-wrap items-end gap-3">
          <Filter className="mb-3 h-4 w-4 text-v2-muted" aria-hidden />
          <label className="text-sm font-semibold text-v2-ink">
            Source
            <select value={source} onChange={(e) => setSource(e.target.value)} className="v2-input mt-1 block w-72 max-w-full">
              <option value="all">All sources</option>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold text-v2-ink">
            Device
            <select value={device} onChange={(e) => setDevice(e.target.value)} className="v2-input mt-1 block w-44">
              <option value="all">All devices</option>
              {devices.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      <KpiGrid>
        <KpiTile label="Guest visitors" value={count(visitors.length)} sub="Browsers, last 30 days" />
        <KpiTile label="Opened the studio" value={percent(pct("studio"), 0)} sub={`${count(bars.find((b) => b.id === "studio")?.visitors)} visitors`} />
        <KpiTile label="Made a page" value={percent(pct("made"), 0)} sub={`${count(bars.find((b) => b.id === "made")?.visitors)} visitors`} />
        <KpiTile
          label="Signed up"
          value={visitors.length ? percent((signups / visitors.length) * 100, 0) : "—"}
          sub={`${count(signups)} visitors`}
        />
      </KpiGrid>

      {visitors.length ? (
        <>
          <Section
            title="Where guests stop"
            description="Each step counts visitors who got at least that far. The grey note is the share of the step before, so the biggest drop is the smallest one."
          >
            <FunnelBars visitors={visitors} />
            {failed || limited ? (
              <p className="mt-2 text-sm text-v2-muted">
                {failed ? `${count(failed)} hit an error making a page. ` : ""}
                {limited ? `${count(limited)} reached the free guest limit.` : ""}
              </p>
            ) : null}
          </Section>

          <div className="grid gap-8 xl:grid-cols-2">
            <Section title="On the landing page" description="Time is how long the page was on screen before they left it or switched away.">
              <div className="v2-panel space-y-4 p-5 text-sm">
                <dl className="grid grid-cols-3 gap-4">
                  <div>
                    <dt className="text-v2-muted">Saw a landing page</dt>
                    <dd className="text-lg font-semibold tabular-nums text-v2-ink">{count(landing.viewed)}</dd>
                  </div>
                  <div>
                    <dt className="text-v2-muted">Typical time</dt>
                    <dd className="text-lg font-semibold tabular-nums text-v2-ink">{seconds(landing.medianSeconds)}</dd>
                  </div>
                  <div>
                    <dt className="text-v2-muted">Left within 10s</dt>
                    <dd className="text-lg font-semibold tabular-nums text-v2-ink">{percent(landing.under10s, 0)}</dd>
                  </div>
                </dl>
                <div>
                  <p className="mb-2 text-v2-muted">How far down they read</p>
                  {([0, 25, 50, 75, 100] as const).map((d) => {
                    const n = landing.depth[d];
                    const share = landing.viewed ? (n / landing.viewed) * 100 : 0;
                    return (
                      <div key={d} className="flex items-center gap-3 py-1">
                        <span className="w-36 shrink-0 text-v2-ink">{d === 0 ? "Didn't scroll" : d === 100 ? "The whole page" : `At least ${d}%`}</span>
                        <span className="h-2 flex-1 overflow-hidden rounded-full bg-v2-bg-subtle" aria-hidden>
                          <span className="block h-full rounded-full" style={{ width: `${share}%`, background: CHART_COLORS.net }} />
                        </span>
                        <span className="w-20 text-right tabular-nums text-v2-muted">
                          {count(n)} · {percent(share, 0)}
                        </span>
                      </div>
                    );
                  })}
                  <p className="mt-1 text-xs text-v2-muted">Each visitor counts once, at the deepest point they reached.</p>
                </div>
              </div>
            </Section>

            <Section title="What stopped them" description={`Answers to the one-tap question. Asked ${count(asked)} times.`}>
              {answers.length ? (
                <div className="v2-panel divide-y divide-gray-100">
                  {answers.map((a) => (
                    <div key={a.answer} className="flex items-center gap-4 px-5 py-3 text-sm">
                      <span className="flex-1 font-semibold text-v2-ink">{EXIT_LABELS[a.answer] ?? a.answer}</span>
                      <span className="hidden text-xs tabular-nums text-v2-muted sm:inline">
                        {count(a.landing)} on a landing page · {count(a.studio)} in the studio
                      </span>
                      <span className="w-10 text-right font-semibold tabular-nums text-v2-ink">{count(a.total)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="v2-panel">
                  <EmptyState icon={MessageCircleQuestion} title="No answers yet">
                    Guests are asked once: after 30 seconds on a landing page with half of it read, or 40 seconds in the studio without a
                    photo.
                  </EmptyState>
                </div>
              )}
            </Section>
          </div>

          <Section title="By source" description="Share of each source's visitors that reached each step. Compare ads here.">
            <SegmentTable rows={segmentRows(visitors, sourceKey)} caption="Guest funnel by source" label="Source" />
          </Section>
          <div className="grid gap-8 xl:grid-cols-2">
            <Section title="By device">
              <SegmentTable rows={segmentRows(visitors, deviceKey)} caption="Guest funnel by device" label="Device" />
            </Section>
            <Section title="By landing page">
              <SegmentTable rows={segmentRows(visitors, landingKey)} caption="Guest funnel by landing page" label="Page" />
            </Section>
          </div>

          <Section title="Recent guests" description="Newest first. Address matches the Visitors tab.">
            <DataTable
              caption="Guest funnel visitors"
              columns={visitorColumns}
              rows={visitors.slice(0, 300)}
              rowKey={(v) => v.visitorId}
              defaultSort={{ key: "last", dir: "desc" }}
            />
          </Section>
        </>
      ) : (
        <div className="v2-panel">
          <EmptyState icon={MousePointerClick} title={all.length ? "No guests match those filters." : "No guest steps recorded yet."}>
            {all.length ? "Choose All sources or All devices." : "Steps appear here a few seconds after a guest opens the site."}
          </EmptyState>
        </div>
      )}
    </div>
  );
}
