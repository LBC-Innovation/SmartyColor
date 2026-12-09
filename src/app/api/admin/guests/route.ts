import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { getGuestCalls, getGuestCostsReport } from "@/server/guestCostsService";
import { getFunnelReport } from "@/server/guestFunnelService";
import { getVisitorsReport } from "@/server/siteVisitsService";

export const dynamic = "force-dynamic";

/**
 * What guests' AI calls cost, by address and country; ?ip=<address> lists that address's calls;
 * ?view=visitors lists the last 30 days of site visits by address; ?view=funnel lists the last 30
 * days of guest funnel visitors (how far each got).
 */
export async function GET(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  if (!auth.user.permissions.includes("costs:viewai")) {
    return jsonError("Missing required permission: costs:viewai", 403);
  }

  const params = new URL(request.url).searchParams;
  if (params.get("view") === "visitors") {
    const visitors = await getVisitorsReport();
    return jsonResult(visitors, visitors.error ? 500 : 200);
  }
  if (params.get("view") === "funnel") {
    const funnel = await getFunnelReport();
    return jsonResult(funnel, funnel.error ? 500 : 200);
  }
  const ip = params.get("ip")?.trim();
  if (ip) {
    if (ip.length > 64) return jsonError("ip is too long", 400);
    const calls = await getGuestCalls(ip);
    return jsonResult(calls, calls.error ? 500 : 200);
  }
  const report = await getGuestCostsReport();
  return jsonResult(report, report.error ? 500 : 200);
}
