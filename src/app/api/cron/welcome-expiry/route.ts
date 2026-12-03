import { timingSafeEqual } from "node:crypto";
import { jsonError } from "@/lib/api/respond";
import { getSupabaseAdmin } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "", "utf8");
  const expected = Buffer.from(`Bearer ${secret}`, "utf8");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Vercel Cron, daily shortly after midnight US Eastern: takes back whatever is left of each sign-up
 * gift whose time is up (promo_settings.welcome_credit_days after it was granted), as /terms says.
 * The gift counts as spent first, so only the unused part leaves the wallet.
 */
export async function GET(request: Request) {
  if (!authorized(request)) return jsonError("Unauthorized", 401);
  const { data, error } = await getSupabaseAdmin().rpc("expire_welcome_credits");
  if (error) {
    console.error(JSON.stringify({ level: "error", message: "welcome credit expiry failed", error: error.message }));
    return jsonError(error.message, 500);
  }
  const expired = Number(data ?? 0);
  console.log(JSON.stringify({ level: "info", message: "welcome credit expiry ran", expired }));
  return Response.json({ data: { expired }, error: null });
}
