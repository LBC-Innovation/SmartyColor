import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { loadStaffUserIds } from "@/server/staffAccounts";

export const dynamic = "force-dynamic";

/** Ids of staff accounts (any permission), so admin pages can hide their activity. Staff only. */
export async function GET(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  if (auth.user.permissions.length === 0) return jsonError("Staff only", 403);
  try {
    return jsonResult({ data: { ids: [...(await loadStaffUserIds())] }, error: null });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : "Couldn't list staff", 500);
  }
}
