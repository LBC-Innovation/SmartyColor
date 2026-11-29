import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { seekAnswerKeyPath } from "@/lib/seek/types";
import { SITE_URL } from "@/lib/siteUrl";
import { getSupabaseAdmin } from "@/lib/supabase/service";

type Params = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type KeyRow = { id: string; token: string; revoked_at: string | null };

/** The answer key of one of the signed-in customer's orders, or null if it isn't theirs or has none. */
async function ownKey(orderId: string, userId: string): Promise<KeyRow | null> {
  if (!UUID.test(orderId)) return null;
  const db = getSupabaseAdmin();
  const { data: order } = await db.from("book_orders").select("id").eq("id", orderId).eq("user_id", userId).maybeSingle();
  if (!order) return null;
  const { data } = await db
    .from("seek_answer_keys")
    .select("id, token, revoked_at")
    .eq("order_id", orderId)
    .maybeSingle();
  return (data as KeyRow | null) ?? null;
}

function shape(row: KeyRow) {
  const path = `${seekAnswerKeyPath(row.token)}?utm_source=book&utm_medium=qr&utm_campaign=seek_answers`;
  return { url: `${SITE_URL}${path}`, revoked: row.revoked_at !== null };
}

/** Customer: the public answer link for this order, and whether it is turned off. */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const key = await ownKey(id, auth.user.id);
  if (!key) return jsonError("No answer key for this order.", 404, "NOT_FOUND");
  return jsonResult({ data: shape(key), error: null });
}

/** Customer: body { revoked: boolean } turns the answer link off or back on. */
export async function POST(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { revoked?: unknown } | null;
  if (typeof body?.revoked !== "boolean") return jsonError("Say whether to turn the link off or on.", 400);

  const key = await ownKey(id, auth.user.id);
  if (!key) return jsonError("No answer key for this order.", 404, "NOT_FOUND");

  const revokedAt = body.revoked ? (key.revoked_at ?? new Date().toISOString()) : null;
  const { error } = await getSupabaseAdmin().from("seek_answer_keys").update({ revoked_at: revokedAt }).eq("id", key.id);
  if (error) return jsonError("We couldn't change that. Please try again.", 500);
  return jsonResult({ data: shape({ ...key, revoked_at: revokedAt }), error: null });
}
