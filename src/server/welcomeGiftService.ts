import "server-only";
import type { User } from "@/lib/api/types";
import { clientOrigin } from "@/lib/auth/clientOrigin";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { welcomeEmail } from "@/server/email/lifecycleEmails";
import { sendEmail } from "@/server/email/resend";
import { chargeableCents } from "@/server/pricingService";

/**
 * The sign-up gift as the signed-in account sees it (migration 0060): what is left, the last day,
 * and the one-time welcome email that states that day.
 */

function log(level: string, message: string, ctx: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level, message, ...ctx }));
}

type GiftRow = {
  welcome_credit_cents: number | null;
  welcome_credit_expires_at: string | null;
  welcome_credit_expired_at: string | null;
  welcome_email_sent_at: string | null;
};

async function sheetPrice(): Promise<number | null> {
  const price = await chargeableCents("ai.sheet_generation");
  return price.error || !price.data ? null : price.data;
}

/** Sends the welcome email unless it already went; claims it first so two tabs can't both send. */
async function sendWelcomeEmailOnce(userId: string, to: string, row: GiftRow, pricePerPage: number | null): Promise<void> {
  const { data: claimed, error } = await getSupabaseAdmin()
    .from("profiles")
    .update({ welcome_email_sent_at: new Date().toISOString() })
    .eq("id", userId)
    .is("welcome_email_sent_at", null)
    .select("id");
  if (error || !claimed?.length) return;

  const giftCents = row.welcome_credit_cents ?? 0;
  const ok = await sendEmail(
    welcomeEmail({
      to,
      pages: pricePerPage ? Math.floor(giftCents / pricePerPage) : null,
      giftCents,
      expiresAt: row.welcome_credit_expires_at!,
      url: `${clientOrigin()}/studio?utm_source=lifecycle&utm_medium=email&utm_campaign=welcome`,
    }),
  );
  if (!ok) {
    // Let the next sign-in try again.
    await getSupabaseAdmin().from("profiles").update({ welcome_email_sent_at: null }).eq("id", userId);
    log("warn", "Welcome email failed", { userId });
  }
}

/**
 * What is left of the sign-up gift while it can still be spent; null otherwise. Read on its own so a
 * failure here (or a database without migration 0060) never breaks loading the account.
 *
 * `afterResponse` receives the one-time welcome email to send once the response is out (the
 * caller passes next/server's `after`), so the first sign-in after the gift lands sends it.
 */
export async function getWelcomeGift(
  userId: string,
  email: string | null,
  afterResponse?: (task: () => Promise<void>) => void,
): Promise<User["welcomeGift"]> {
  const { data, error } = await getSupabaseAdmin()
    .from("profiles")
    .select("welcome_credit_cents, welcome_credit_expires_at, welcome_credit_expired_at, welcome_email_sent_at")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) {
    if (error) log("warn", "Welcome gift dates unavailable", { userId, error: error.message });
    return null;
  }
  const row = data as GiftRow;
  const expiresAt = row.welcome_credit_expires_at;
  if (!expiresAt || row.welcome_credit_expired_at || Date.parse(expiresAt) <= Date.now()) return null;

  const [unused, price] = await Promise.all([
    getSupabaseAdmin().rpc("welcome_credit_unused", { p_user_id: userId }),
    sheetPrice(),
  ]);
  if (unused.error) {
    log("warn", "Welcome gift balance unavailable", { userId, error: unused.error.message });
    return null;
  }

  if (!row.welcome_email_sent_at && email && afterResponse) {
    afterResponse(() => sendWelcomeEmailOnce(userId, email, row, price));
  }

  const unusedCents = Number(unused.data ?? 0);
  if (unusedCents <= 0) return null;
  return { unusedCents, expiresAt, pages: price ? Math.floor(unusedCents / price) : null };
}
