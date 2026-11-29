import { after } from "next/server";
import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import * as orders from "@/server/ordersService";

type Params = { params: Promise<{ id: string }> };

/**
 * Admin: reopen a paid print order so the customer can edit the book and order it again. Cancels
 * the Lulu print job, returns the wallet part to the wallet, releases any package or code that
 * paid for it, puts the book back in the cart, records it on the order's history, and emails the
 * customer how to change and reorder it.
 */
export async function POST(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  if (!auth.user.permissions.includes("usermanage:manageorders")) {
    return jsonError("Missing required permission: usermanage:manageorders", 403);
  }

  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { note?: unknown } | null;
  const note = typeof body?.note === "string" ? body.note : null;

  const result = await orders.reopenOrderForEdits({ orderId: id, adminId: auth.user.id, note });
  if (result.error?.code === "NOT_FOUND") return jsonError(result.error.message, 404, result.error.code);
  if (result.error?.code === "NOT_CANCELABLE") return jsonError(result.error.message, 409, result.error.code);
  if (!result.error) after(() => orders.sendOrderReopenedEmail(id));
  return jsonResult(result, result.error ? 500 : 200);
}
