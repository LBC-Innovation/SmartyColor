import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { getMetaReport } from "@/server/marketing/metaReport";

export const dynamic = "force-dynamic";

const PERIODS = new Set(["7", "30", "90", "365", "all"]);

/** What Facebook and Instagram brought in: ?days=7|30|90|365|all. */
export async function GET(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  if (!auth.user.permissions.includes("finance:view")) {
    return jsonError("Missing required permission: finance:view", 403);
  }
  const period = new URL(request.url).searchParams.get("days") ?? "30";
  if (!PERIODS.has(period)) return jsonError("days must be 7, 30, 90, 365 or all", 400);
  const report = await getMetaReport(period === "all" ? null : Number(period));
  return jsonResult(report, report.error ? 500 : 200);
}
