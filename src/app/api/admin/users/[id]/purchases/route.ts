import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { listCustomerPurchases } from "@/server/adminCustomerOrdersService";

type Params = { params: Promise<{ id: string }> };

/** Orders tab list: the customer's orders, unused prepaid books and a money roll-up. No printer calls. */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  if (!auth.user.permissions.includes("usermanage:manageorders")) {
    return jsonError("Missing required permission: usermanage:manageorders", 403);
  }
  const { id } = await params;
  const result = await listCustomerPurchases(id);
  return jsonResult(result, result.error ? 500 : 200);
}
