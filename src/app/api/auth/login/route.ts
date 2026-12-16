import { after } from "next/server";
import { jsonError, jsonResult } from "@/lib/api/respond";
import { authNotConfiguredMessage, supabaseServiceConfigured } from "@/lib/supabase/service";
import * as authService from "@/server/authService";
import { notifyReferralCredit } from "@/server/marketing/lifecycleEmailService";

export async function POST(request: Request) {
  if (!supabaseServiceConfigured()) {
    return jsonError(authNotConfiguredMessage(), 503);
  }
  const body = (await request.json()) as { email?: string; password?: string };
  if (!body.email || !body.password) {
    return jsonError("email and password are required", 400);
  }
  const result = await authService.login(body.email, body.password);
  if (result.error) return jsonResult(result, 401);
  // A first sign-in usually follows confirming the email, which is when a friend's sign-up credit
  // lands: tell the sharer now rather than in tonight's batch.
  const userId = (result.data as { user?: { id?: string } | null } | null)?.user?.id;
  if (userId) after(() => notifyReferralCredit(userId));
  return jsonResult(result);
}
