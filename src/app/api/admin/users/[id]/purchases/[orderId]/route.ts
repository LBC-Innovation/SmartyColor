import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { getCustomerOrderDetail } from "@/server/adminCustomerOrdersService";

type Params = { params: Promise<{ id: string; orderId: string }> };

/** One order in full for the Orders tab. `?live=1` also asks Lulu now and saves what it says. */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  if (!auth.user.permissions.includes("usermanage:manageorders")) {
    return jsonError("Missing required permission: usermanage:manageorders", 403);
  }
  const { id, orderId } = await params;
  const live = new URL(request.url).searchParams.get("live") === "1";
  const result = await getCustomerOrderDetail(id, orderId, { live });
  const status = result.error ? (result.error.code === "NOT_FOUND" ? 404 : 500) : 200;
  return jsonResult(result, status);
}
