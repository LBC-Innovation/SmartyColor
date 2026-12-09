import "server-only";
import type { ApiResult } from "@/lib/api/types";
import type { FunnelReport, FunnelVisitor, VisitDevice } from "@/lib/guests/types";
import type { FunnelEventInput } from "@/lib/funnel/steps";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { supabaseServiceConfigured } from "@/lib/supabase/authServerConfig";
import { deviceFromUserAgent, isPrivateVisitKey } from "@/server/siteVisitsService";
import { visionGuestFromRequest } from "@/server/visionAttribution";

/**
 * Guest funnel (migration 0066): the steps visitors without an account take, so the admin Guests
 * page can show where they stop. Rows carry random browser ids, the guest address key, the rough
 * source and a few fixed detail keys; never personal content.
 */

const DAY_MS = 86_400_000;

/** Writes a batch of steps for one browser. Never throws; returns how many rows were written. */
export async function recordFunnelEvents(
  request: Request,
  ids: { visitorId: string; sessionId: string; userId: string | null },
  events: FunnelEventInput[],
): Promise<number> {
  if (!events.length || !supabaseServiceConfigured()) return 0;
  const guest = visionGuestFromRequest(request);
  if (!guest.ip || guest.ip === "unknown" || isPrivateVisitKey(guest.ip)) return 0;
  try {
    const { data, error } = await getSupabaseAdmin().rpc("record_guest_funnel_events", {
      p_visitor_id: ids.visitorId,
      p_session_id: ids.sessionId,
      p_user_id: ids.userId,
      p_ip: guest.ip,
      p_device: deviceFromUserAgent(request.headers.get("user-agent")),
      p_channel: guest.channel ?? "direct",
      p_source: guest.source ?? "(direct)",
      p_campaign: guest.campaign,
      p_events: events,
    });
    if (error) {
      console.log(JSON.stringify({ level: "warn", message: "funnel events not recorded", error: error.message }));
      return 0;
    }
    return Number(data ?? 0);
  } catch (error) {
    console.log(JSON.stringify({ level: "warn", message: "funnel events not recorded", error: String(error) }));
    return 0;
  }
}

function str(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function int(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function toFunnelVisitor(r: Record<string, unknown>): FunnelVisitor {
  return {
    visitorId: r.visitor_id as string,
    firstAt: r.first_at as string,
    lastAt: r.last_at as string,
    sessions: Number(r.sessions) || 1,
    ip: str(r.ip),
    device: str(r.device) as VisitDevice | null,
    channel: str(r.channel),
    source: str(r.source),
    campaign: str(r.campaign),
    landingPath: str(r.landing_path),
    steps: Array.isArray(r.steps) ? (r.steps as unknown[]).filter((s): s is string => typeof s === "string") : [],
    maxDepth: int(r.max_depth),
    landingSeconds: int(r.landing_seconds),
    exitWhere: str(r.exit_where),
    exitAnswer: str(r.exit_answer),
    accountId: str(r.user_id),
  };
}

/** Every funnel visitor of the last 30 days, newest first. */
export async function getFunnelReport(): Promise<ApiResult<FunnelReport>> {
  const since = new Date(Date.now() - 30 * DAY_MS).toISOString();
  const { data, error } = await getSupabaseAdmin().rpc("admin_guest_funnel", { p_from: since });
  if (error) {
    if (/does not exist|could not find the function|schema cache/i.test(error.message)) {
      return { data: { tracking: false, visitors: [] }, error: null };
    }
    return { data: null, error: { message: error.message } };
  }
  const visitors = ((data ?? []) as Record<string, unknown>[])
    .map(toFunnelVisitor)
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  return { data: { tracking: true, visitors }, error: null };
}
