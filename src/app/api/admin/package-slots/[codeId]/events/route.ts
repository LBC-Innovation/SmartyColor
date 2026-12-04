import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { getPackageSlotEvents } from "@/server/adminUserAlbumsService";

type Params = { params: Promise<{ codeId: string }> };

/** A pre-paid book's slot history, newest first. `?before=<occurredAt>` pages back. */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  // The same permission that shows the customer's albums, where this history is read.
  if (!auth.user.permissions.includes("usermanage:listusers")) {
    return jsonError("Missing required permission: usermanage:listusers", 403);
  }
  const { codeId } = await params;
  const before = new URL(request.url).searchParams.get("before");
  if (before && Number.isNaN(Date.parse(before))) return jsonError("`before` must be a date.", 400);
  const result = await getPackageSlotEvents(codeId, before);
  return jsonResult(result, result.error ? 500 : 200);
}
