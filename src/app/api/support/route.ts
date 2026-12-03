import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { sendSupportRequest, type SupportClientContext } from "@/server/supportRequestService";

/** "Contact for help": body { name, message, client? }. Emails the support inbox with the account's details. */
export async function POST(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => ({}))) as { name?: unknown; message?: unknown; client?: unknown };
  if (typeof body.name !== "string" || typeof body.message !== "string") {
    return jsonError("name and message are required", 400);
  }
  const client = body.client && typeof body.client === "object" ? (body.client as SupportClientContext) : {};
  const result = await sendSupportRequest({
    user: auth.user,
    name: body.name,
    message: body.message,
    client,
    userAgent: request.headers.get("user-agent"),
  });
  const code = result.error?.code;
  if (code === "INVALID") return jsonError(result.error!.message, 400, code);
  if (code === "LIMIT") return jsonError(result.error!.message, 429, code);
  if (code === "UNAVAILABLE") return jsonError(result.error!.message, 503, code);
  return jsonResult(result, result.error ? 500 : 200);
}
