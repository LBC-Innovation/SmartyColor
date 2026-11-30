import "server-only";
import { getSupabaseAdmin, getSupabaseAuth } from "@/lib/supabase/service";
import { supabaseServiceConfigured } from "@/lib/supabase/authServerConfig";
import type { VisionErrorEvent, VisionUsageEvent } from "@/lib/visionCost/types";
import { currentVisionFeature, type VisionGuest } from "@/lib/visionCost/context";

/**
 * Durable copy of vision usage/errors. The in-memory session is per server
 * instance and vanishes between serverless invocations; this is what the
 * admin page reads.
 */

const INSTANCE_ID = crypto.randomUUID().slice(0, 8);

function ready(): boolean {
  try {
    return supabaseServiceConfigured();
  } catch {
    return false;
  }
}

export async function persistUsageEvent(
  event: VisionUsageEvent & { imageOutputTokens?: number; textOutputTokens?: number; rateSource?: string | null },
  userId: string | null,
  guest: VisionGuest | null = null,
): Promise<void> {
  if (!ready()) return;
  // Guest address and location (migration 0033), only for calls with no account behind them.
  const guestColumns =
    !userId && guest
      ? {
          guest_ip: guest.ip,
          geo_country: guest.country,
          geo_region: guest.region,
          geo_city: guest.city,
          geo_postal: guest.postal,
          geo_latitude: guest.latitude,
          geo_longitude: guest.longitude,
          // Migration 0036: where the guest came from.
          acq_channel: guest.channel ?? null,
          acq_source: guest.source ?? null,
          acq_campaign: guest.campaign ?? null,
        }
      : {};
  const row = {
    id: event.id,
    at: event.at,
    user_id: userId,
    operation: event.operation,
    model_id: event.modelId,
    input_tokens: event.inputTokens,
    output_tokens: event.outputTokens,
    image_output_tokens: event.imageOutputTokens ?? (event.hasImageOutput ? event.outputTokens : 0),
    text_output_tokens: event.textOutputTokens ?? (event.hasImageOutput ? 0 : event.outputTokens),
    has_image_output: event.hasImageOutput,
    input_cost_usd: event.inputCostUsd,
    output_cost_usd: event.outputCostUsd,
    total_cost_usd: event.totalCostUsd,
    rate_source: event.rateSource ?? null,
    instance_id: INSTANCE_ID,
  };
  // Migration 0054: which feature (and album) the call was for, so per-book cost can be measured.
  const tag = currentVisionFeature();
  const featureColumns = tag ? { feature: tag.feature, project_id: tag.projectId } : {};
  let { error } = await getSupabaseAdmin()
    .from("vision_usage_events")
    .insert({ ...row, ...guestColumns, ...featureColumns });
  // Before migration 0054 the feature columns don't exist; keep the cost untagged.
  if (error && tag && /column|schema cache/i.test(error.message)) {
    ({ error } = await getSupabaseAdmin().from("vision_usage_events").insert({ ...row, ...guestColumns }));
  }
  const missingColumn = () => error && Object.keys(guestColumns).length > 0 && /column|schema cache/i.test(error.message);
  // Before migration 0036 the acquisition columns don't exist; keep the address, drop the source.
  if (missingColumn() && "acq_channel" in guestColumns) {
    const { acq_channel: _c, acq_source: _s, acq_campaign: _m, ...withoutSource } = guestColumns;
    void _c;
    void _s;
    void _m;
    ({ error } = await getSupabaseAdmin().from("vision_usage_events").insert({ ...row, ...withoutSource }));
  }
  // Before migration 0033 the guest columns don't exist; keep the cost, drop the address.
  if (missingColumn()) {
    ({ error } = await getSupabaseAdmin().from("vision_usage_events").insert(row));
  }
  if (error) console.error(JSON.stringify({ level: "warn", message: "vision usage persist failed", error: error.message }));
}

export async function persistErrorEvent(event: VisionErrorEvent, userId: string | null): Promise<void> {
  if (!ready()) return;
  const { error } = await getSupabaseAdmin().from("vision_error_events").insert({
    id: event.id,
    at: event.at,
    user_id: userId,
    operation: event.operation,
    model_id: event.modelId,
    kind: event.kind,
    http_status: event.httpStatus,
    message: event.message,
    instance_id: INSTANCE_ID,
  });
  if (error) console.error(JSON.stringify({ level: "warn", message: "vision error persist failed", error: error.message }));
}

export type VisionPeriodTotals = {
  callCount: number;
  errorCount: number;
  inputTokens: number;
  outputTokens: number;
  inputCostUsd: number;
  outputCostUsd: number;
  totalCostUsd: number;
};

export type VisionPersistedSummary = {
  available: boolean;
  periods: { today: VisionPeriodTotals; last7d: VisionPeriodTotals; last30d: VisionPeriodTotals; allTime: VisionPeriodTotals };
  byOperation: Array<{ operation: string; callCount: number; totalCostUsd: number }>;
  /** The last 30 UTC days, oldest first, zero-filled. */
  daily: Array<{ date: string; costUsd: number; calls: number; errors: number }>;
  recentEvents: Array<VisionUsageEvent & { userId: string | null; userEmail: string | null; instanceId: string | null }>;
  recentErrors: Array<VisionErrorEvent & { userId: string | null; userEmail: string | null; instanceId: string | null }>;
};

/** A row of admin_vision_usage_totals (0057): a period × operation, or a day ("day:YYYY-MM-DD"). */
type TotalsRow = {
  bucket: string;
  operation: string | null;
  calls: number | string;
  errors: number | string;
  input_tokens: number | string;
  output_tokens: number | string;
  input_cost_usd: number | string;
  output_cost_usd: number | string;
  total_cost_usd: number | string;
};

const emptyTotals = (): VisionPeriodTotals => ({
  callCount: 0,
  errorCount: 0,
  inputTokens: 0,
  outputTokens: 0,
  inputCostUsd: 0,
  outputCostUsd: 0,
  totalCostUsd: 0,
});

/** `excludeUserIds`: accounts whose calls and errors are left out (staff, when the admin hides them). */
export async function loadPersistedSummary(options: { excludeUserIds?: Set<string> | null } = {}): Promise<VisionPersistedSummary> {
  const empty: VisionPersistedSummary = {
    available: false,
    periods: { today: emptyTotals(), last7d: emptyTotals(), last30d: emptyTotals(), allTime: emptyTotals() },
    byOperation: [],
    daily: [],
    recentEvents: [],
    recentErrors: [],
  };
  if (!ready()) return empty;

  const db = getSupabaseAdmin();
  const nowMs = Date.now();
  const since30 = new Date(nowMs - 30 * 86_400_000).toISOString();
  const since7 = nowMs - 7 * 86_400_000;
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayUtc = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  const dayFrom = todayUtc - 29 * 86_400_000;

  // Filtered in the query (guests, with no user_id, always kept) so row limits apply after it.
  const exclude = options.excludeUserIds?.size ? [...options.excludeUserIds] : null;
  const notStaff = exclude ? `user_id.is.null,user_id.not.in.(${exclude.join(",")})` : null;
  const usage = () => db.from("vision_usage_events");

  // Exact totals from the database (migration 0057). Without it, they are added up from raw rows
  // below, which the API caps at 1,000 per request.
  const totals = await db.rpc("admin_vision_usage_totals", {
    p_today: startOfToday.toISOString(),
    p_since7: new Date(since7).toISOString(),
    p_since30: since30,
    p_day_from: new Date(dayFrom).toISOString(),
    p_exclude: exclude,
  });
  const exact = totals.error ? null : ((totals.data ?? []) as TotalsRow[]);
  if (totals.error && !/could not find the function|schema cache|does not exist/i.test(totals.error.message)) {
    console.error(JSON.stringify({ level: "warn", message: "vision totals failed", error: totals.error.message }));
  }

  const [{ data: events, error: eErr }, { data: errors, error: xErr }, { data: allRows, error: aErr }] =
    await Promise.all([
      (notStaff ? usage().select("*").or(notStaff) : usage().select("*"))
        .gte("at", since30)
        .order("at", { ascending: false })
        .limit(exact ? 200 : 5000),
      (notStaff ? db.from("vision_error_events").select("*").or(notStaff) : db.from("vision_error_events").select("*"))
        .order("at", { ascending: false })
        .limit(100),
      exact
        ? Promise.resolve({ data: [] as Record<string, unknown>[], error: null })
        : notStaff
          ? usage().select("input_tokens, output_tokens, input_cost_usd, output_cost_usd, total_cost_usd").or(notStaff)
          : usage().select("input_tokens, output_tokens, input_cost_usd, output_cost_usd, total_cost_usd"),
    ]);
  if (eErr || xErr || aErr) {
    console.error(JSON.stringify({ level: "warn", message: "vision summary load failed", error: (eErr ?? xErr ?? aErr)?.message }));
    return empty;
  }

  const periods = { today: emptyTotals(), last7d: emptyTotals(), last30d: emptyTotals(), allTime: emptyTotals() };
  const byOp = new Map<string, { callCount: number; totalCostUsd: number }>();
  const daily = Array.from({ length: 30 }, (_, i) => ({
    date: new Date(todayUtc - (29 - i) * 86_400_000).toISOString().slice(0, 10),
    costUsd: 0,
    calls: 0,
    errors: 0,
  }));
  const dayIndex = new Map(daily.map((d, i) => [d.date, i]));

  if (exact) {
    const period: Record<string, VisionPeriodTotals> = {
      today: periods.today,
      "7d": periods.last7d,
      "30d": periods.last30d,
      all: periods.allTime,
    };
    for (const r of exact) {
      if (r.bucket.startsWith("day:")) {
        const i = dayIndex.get(r.bucket.slice(4));
        if (i == null) continue;
        daily[i].calls += Number(r.calls);
        daily[i].errors += Number(r.errors);
        daily[i].costUsd += Number(r.total_cost_usd);
        continue;
      }
      const t = period[r.bucket];
      if (!t) continue;
      t.callCount += Number(r.calls);
      t.errorCount += Number(r.errors);
      t.inputTokens += Number(r.input_tokens);
      t.outputTokens += Number(r.output_tokens);
      t.inputCostUsd += Number(r.input_cost_usd);
      t.outputCostUsd += Number(r.output_cost_usd);
      t.totalCostUsd += Number(r.total_cost_usd);
      if (r.bucket === "30d" && r.operation && Number(r.calls) > 0) {
        byOp.set(r.operation, { callCount: Number(r.calls), totalCostUsd: Number(r.total_cost_usd) });
      }
    }
  } else {
    const add = (t: VisionPeriodTotals, r: Record<string, unknown>) => {
      t.callCount += 1;
      t.inputTokens += Number(r.input_tokens ?? 0);
      t.outputTokens += Number(r.output_tokens ?? 0);
      t.inputCostUsd += Number(r.input_cost_usd ?? 0);
      t.outputCostUsd += Number(r.output_cost_usd ?? 0);
      t.totalCostUsd += Number(r.total_cost_usd ?? 0);
    };
    for (const r of events ?? []) {
      const at = new Date(r.at as string).getTime();
      add(periods.last30d, r);
      if (at >= since7) add(periods.last7d, r);
      if (at >= startOfToday.getTime()) add(periods.today, r);
      const op = r.operation as string;
      const cur = byOp.get(op) ?? { callCount: 0, totalCostUsd: 0 };
      cur.callCount += 1;
      cur.totalCostUsd += Number(r.total_cost_usd ?? 0);
      byOp.set(op, cur);
      const i = dayIndex.get((r.at as string).slice(0, 10));
      if (i != null) {
        daily[i].calls += 1;
        daily[i].costUsd += Number(r.total_cost_usd ?? 0);
      }
    }
    for (const r of allRows ?? []) add(periods.allTime, r);
    for (const x of errors ?? []) {
      const at = new Date(x.at as string).getTime();
      periods.allTime.errorCount += 1;
      if (at >= new Date(since30).getTime()) periods.last30d.errorCount += 1;
      if (at >= since7) periods.last7d.errorCount += 1;
      if (at >= startOfToday.getTime()) periods.today.errorCount += 1;
      const i = dayIndex.get((x.at as string).slice(0, 10));
      if (i != null) daily[i].errors += 1;
    }
  }

  const recentEventRows = (events ?? []).slice(0, 200);
  const userIds = [
    ...new Set(
      [...recentEventRows, ...(errors ?? [])]
        .map((r) => r.user_id as string | null)
        .filter((v): v is string => !!v),
    ),
  ];
  const emails = new Map<string, string>();
  await Promise.all(
    userIds.map(async (id) => {
      // Best effort: a row still shows without its user's email.
      const { data: u } = await getSupabaseAuth().auth.admin.getUserById(id).catch(() => ({ data: null }));
      if (u?.user?.email) emails.set(id, u.user.email);
    }),
  );
  const emailFor = (r: Record<string, unknown>) => (r.user_id ? (emails.get(r.user_id as string) ?? null) : null);

  const toEvent = (r: Record<string, unknown>) => ({
    id: r.id as string,
    at: r.at as string,
    operation: r.operation as VisionUsageEvent["operation"],
    modelId: r.model_id as string,
    inputTokens: Number(r.input_tokens ?? 0),
    outputTokens: Number(r.output_tokens ?? 0),
    inputCostUsd: Number(r.input_cost_usd ?? 0),
    outputCostUsd: Number(r.output_cost_usd ?? 0),
    totalCostUsd: Number(r.total_cost_usd ?? 0),
    hasImageOutput: Boolean(r.has_image_output),
    userId: (r.user_id as string | null) ?? null,
    userEmail: emailFor(r),
    instanceId: (r.instance_id as string | null) ?? null,
  });

  return {
    available: true,
    periods,
    byOperation: [...byOp.entries()]
      .map(([operation, v]) => ({ operation, ...v }))
      .sort((a, b) => b.totalCostUsd - a.totalCostUsd),
    daily,
    recentEvents: recentEventRows.map(toEvent),
    recentErrors: (errors ?? []).map((x) => ({
      id: x.id as string,
      at: x.at as string,
      operation: x.operation as VisionErrorEvent["operation"],
      modelId: x.model_id as string,
      kind: x.kind as VisionErrorEvent["kind"],
      httpStatus: (x.http_status as number | null) ?? null,
      message: x.message as string,
      userId: (x.user_id as string | null) ?? null,
      userEmail: emailFor(x),
      instanceId: (x.instance_id as string | null) ?? null,
    })),
  };
}
