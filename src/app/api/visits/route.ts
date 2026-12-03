import { jsonResult } from "@/lib/api/respond";
import { authenticateBearer } from "@/lib/auth/authenticate";
import { isBotUserAgent, recordSiteVisit, type VisitInput } from "@/server/siteVisitsService";

/**
 * Records a site visit, once per browser session (and again after signing in). Open to guests:
 * the database keeps at most one row per address and account every 30 minutes. Staff accounts
 * and crawlers are not recorded. Body: { path, search, referrer }.
 */
export async function POST(request: Request) {
  const skipped = () => jsonResult({ data: { recorded: false }, error: null });
  if (isBotUserAgent(request.headers.get("user-agent"))) return skipped();

  let body: VisitInput = {};
  try {
    body = (await request.json()) as VisitInput;
  } catch {
    /* no body: still a visit */
  }

  let userId: string | null = null;
  const authHeader = request.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const session = await authenticateBearer(authHeader);
    if (!("error" in session)) {
      if (session.user.permissions.length > 0) return skipped();
      userId = session.user.id;
    }
  }

  const recorded = await recordSiteVisit(request, userId, body);
  return jsonResult({ data: { recorded }, error: null });
}
