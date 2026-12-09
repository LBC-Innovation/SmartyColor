import { timingSafeEqual } from "node:crypto";
import { jsonError } from "@/lib/api/respond";
import { sendShippedOrderEmails } from "@/server/ordersService";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "", "utf8");
  const expected = Buffer.from(`Bearer ${secret}`, "utf8");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Vercel Cron, each morning after lulu-sync: "your book is on its way" emails for orders that
 * shipped the day before (or on a day a run was missed).
 */
export async function GET(request: Request) {
  if (!authorized(request)) return jsonError("Unauthorized", 401);
  const summary = await sendShippedOrderEmails();
  return Response.json({ data: summary, error: null });
}
