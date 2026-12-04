import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { PACKAGE_SLOT_ACTIONS, type PackageSlotAction } from "@/lib/admin/userAlbums";
import { PURCHASE_CODES_PERMISSION } from "@/lib/purchaseCodes/permissions";
import { adjustPackageSlots } from "@/server/adminUserAlbumsService";

type Params = { params: Promise<{ codeId: string }> };

const USAGE = "Send { action, amount, reason }.";

/**
 * Adjusts a pre-paid book's slots: { action: give_back | take_away | add_slots | remove_slots |
 * recount, amount: 1-50 (not for recount), reason }. Logged in the book's slot history.
 */
export async function POST(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  if (!auth.user.permissions.includes(PURCHASE_CODES_PERMISSION)) {
    return jsonError(`Missing required permission: ${PURCHASE_CODES_PERMISSION}`, 403);
  }
  const { codeId } = await params;
  let body: { action?: unknown; amount?: unknown; reason?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError(USAGE, 400);
  }
  if (typeof body.action !== "string" || !PACKAGE_SLOT_ACTIONS.includes(body.action as PackageSlotAction)) {
    return jsonError(USAGE, 400);
  }
  const action = body.action as PackageSlotAction;
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!reason) return jsonError("Add a reason. It's saved in the slot history.", 400);
  if (reason.length > 500) return jsonError("Keep the reason under 500 characters.", 400);
  let amount: number | null = null;
  if (action !== "recount") {
    if (typeof body.amount !== "number" || !Number.isInteger(body.amount) || body.amount < 1 || body.amount > 50) {
      return jsonError("The amount must be a whole number from 1 to 50.", 400);
    }
    amount = body.amount;
  }
  const result = await adjustPackageSlots(auth.user.id, codeId, action, amount, reason);
  const status = !result.error ? 200 : result.error.code === "NOT_FOUND" ? 404 : result.error.code === "INVALID" ? 409 : 500;
  return jsonResult(result, status);
}
