import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { isPrintBindingId } from "@/lib/print/bookBindings";
import { PURCHASE_CODES_PERMISSION } from "@/lib/purchaseCodes/permissions";
import { changePackageBinding, quotePackageBinding } from "@/server/adminUserAlbumsService";

type Params = { params: Promise<{ codeId: string }> };

const USAGE = "Send { bindingId, reason, notify }.";

function statusFor(code: string | undefined): number {
  return code === "NOT_FOUND" ? 404 : code === "INVALID" ? 409 : code === "QUOTE_UNAVAILABLE" ? 503 : 500;
}

/** The bindings a pre-paid book could move to, each with its printing price for this package. */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  if (!auth.user.permissions.includes(PURCHASE_CODES_PERMISSION)) {
    return jsonError(`Missing required permission: ${PURCHASE_CODES_PERMISSION}`, 403);
  }
  const { codeId } = await params;
  const result = await quotePackageBinding(codeId);
  return jsonResult(result, result.error ? statusFor(result.error.code) : 200);
}

/**
 * Moves a pre-paid book to another binding: { bindingId, reason, notify }. Nothing is charged; a
 * dearer binding's extra printing cost is credited to the package, with the reason.
 */
export async function POST(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  if (!auth.user.permissions.includes(PURCHASE_CODES_PERMISSION)) {
    return jsonError(`Missing required permission: ${PURCHASE_CODES_PERMISSION}`, 403);
  }
  const { codeId } = await params;
  let body: { bindingId?: unknown; reason?: unknown; notify?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError(USAGE, 400);
  }
  if (!isPrintBindingId(body.bindingId)) return jsonError(USAGE, 400);
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!reason) return jsonError("Add a reason. It's saved with the change and shown to the customer.", 400);
  if (reason.length > 500) return jsonError("Keep the reason under 500 characters.", 400);
  const result = await changePackageBinding({
    adminId: auth.user.id,
    codeId,
    toBindingId: body.bindingId,
    reason,
    notify: body.notify === true,
  });
  return jsonResult(result, result.error ? statusFor(result.error.code) : 200);
}
