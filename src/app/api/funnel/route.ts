import { jsonResult } from "@/lib/api/respond";
import { authenticateBearer } from "@/lib/auth/authenticate";
import { cleanFunnelEvents, isUuid } from "@/lib/funnel/steps";
import { recordFunnelEvents } from "@/server/guestFunnelService";
import { isBotUserAgent } from "@/server/siteVisitsService";

/**
 * Records guest funnel steps (migration 0066). Open to guests. Body:
 * { visitorId, sessionId, events: [{ step, path, detail }] }. Steps from a signed-in account are
 * dropped except signed_up, which links the guest's earlier steps to the new account. Staff
 * accounts and crawlers are never recorded.
 */
export async function POST(request: Request) {
  const skipped = () => jsonResult({ data: { recorded: 0 }, error: null });
  if (isBotUserAgent(request.headers.get("user-agent"))) return skipped();

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return skipped();
  }
  if (!isUuid(body.visitorId) || !isUuid(body.sessionId)) return skipped();
  let events = cleanFunnelEvents(body.events);
  if (!events.length) return skipped();

  let userId: string | null = null;
  const authHeader = request.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const session = await authenticateBearer(authHeader);
    if (!("error" in session)) {
      if (session.user.permissions.length > 0) return skipped();
      userId = session.user.id;
      events = events.filter((e) => e.step === "signed_up");
      if (!events.length) return skipped();
    }
  }

  const recorded = await recordFunnelEvents(request, { visitorId: body.visitorId, sessionId: body.sessionId, userId }, events);
  return jsonResult({ data: { recorded }, error: null });
}
