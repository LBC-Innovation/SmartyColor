import "server-only";
import type { ApiResult } from "@/lib/api/types";
import type { AuthUser } from "@/lib/auth/authenticate";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { emailConfigured, sendEmail } from "@/server/email/resend";
import { supportRequestEmail, type SupportRequestContext } from "@/server/email/supportRequestEmail";
import { listOrdersForUser } from "@/server/ordersService";

/** Where "Contact for help" messages go. */
export const SUPPORT_INBOX = "hello@colorfulmemories.net";

const MAX_NAME_LENGTH = 120;
const MAX_MESSAGE_LENGTH = 5000;
/** Orders listed in the email: enough for an agent to find the one the customer means. */
const MAX_ORDERS = 10;

/**
 * Per-instance guard against a stuck button or script flooding the inbox. Serverless instances
 * don't share it, so it's a speed bump, not a quota.
 */
const RECENT_LIMIT = 5;
const RECENT_WINDOW_MS = 60 * 60 * 1000;
const recentSends = new Map<string, number[]>();

function underLimit(userId: string): boolean {
  const now = Date.now();
  const recent = (recentSends.get(userId) ?? []).filter((t) => now - t < RECENT_WINDOW_MS);
  if (recent.length >= RECENT_LIMIT) {
    recentSends.set(userId, recent);
    return false;
  }
  recent.push(now);
  recentSends.set(userId, recent);
  return true;
}

const err = (message: string, code?: string): ApiResult<never> => ({ data: null, error: { message, ...(code ? { code } : {}) } });

/** What the browser adds about where the customer was; all optional and capped. */
export type SupportClientContext = {
  pageUrl?: string;
  timeZone?: string;
  locale?: string;
  localTime?: string;
  screen?: string;
};

function clip(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

async function accountContext(user: AuthUser): Promise<Omit<SupportRequestContext, "client" | "userAgent" | "appVersion">> {
  const db = getSupabaseAdmin();
  const [profileRes, albumsRes, ordersRes] = await Promise.all([
    db
      .from("profiles")
      .select("display_name, status, plan_tier, credits_balance, created_at")
      .eq("id", user.id)
      .maybeSingle(),
    db.from("library_projects").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    listOrdersForUser(user.id),
  ]);
  const profile = profileRes.data as {
    display_name: string | null;
    status: string | null;
    plan_tier: string | null;
    credits_balance: number | null;
    created_at: string | null;
  } | null;
  return {
    accountId: user.id,
    email: user.email,
    emailVerified: user.emailVerified,
    signInMethods: user.providers,
    accountName: profile?.display_name ?? null,
    accountStatus: profile?.status ?? null,
    planTier: profile?.plan_tier ?? null,
    walletCents: profile?.credits_balance ?? null,
    accountCreatedAt: profile?.created_at ?? null,
    albumCount: albumsRes.count ?? null,
    orders: (ordersRes.data ?? []).slice(0, MAX_ORDERS).map((o) => ({
      id: o.id,
      title: o.projectTitle?.trim() || o.productName,
      albumId: o.projectId,
      status: o.status,
      fulfillment: o.fulfillment,
      totalCents: o.totalCents,
      createdAt: o.createdAt,
      printerStatus: o.luluStatusName,
      trackingNumber: o.trackingNumber,
      estimatedDelivery:
        o.estimatedDeliveryMin || o.estimatedDeliveryMax
          ? [o.estimatedDeliveryMin, o.estimatedDeliveryMax].filter(Boolean).join(" to ")
          : null,
    })),
    orderCount: ordersRes.data?.length ?? null,
  };
}

/** Email the customer's help request, with their account details, to the support inbox. */
export async function sendSupportRequest(input: {
  user: AuthUser;
  name: string;
  message: string;
  client: SupportClientContext;
  userAgent: string | null;
}): Promise<ApiResult<{ sent: true }>> {
  const name = input.name.replace(/[\r\n]+/g, " ").trim().slice(0, MAX_NAME_LENGTH);
  const message = input.message.trim();
  if (!name) return err("Please tell us your name.", "INVALID");
  if (!message) return err("Please describe what's going on.", "INVALID");
  if (message.length > MAX_MESSAGE_LENGTH) {
    return err(`Please keep your message under ${MAX_MESSAGE_LENGTH.toLocaleString()} characters.`, "INVALID");
  }
  if (process.env.NODE_ENV === "production" && !emailConfigured()) {
    return err("Email isn't available right now. Please write to hello@colorfulmemories.net.", "UNAVAILABLE");
  }
  if (!underLimit(input.user.id)) {
    return err("You've sent us a few messages already. We'll be in touch soon.", "LIMIT");
  }

  // The account details help but aren't worth losing the message over.
  const account = await accountContext(input.user).catch((e) => {
    console.error(JSON.stringify({ level: "error", message: "support: account context failed", error: String(e) }));
    return {
      accountId: input.user.id,
      email: input.user.email,
      emailVerified: input.user.emailVerified,
      signInMethods: input.user.providers,
      accountName: null,
      accountStatus: null,
      planTier: null,
      walletCents: null,
      accountCreatedAt: null,
      albumCount: null,
      orders: [],
      orderCount: null,
    };
  });

  const c = input.client;
  const sent = await sendEmail(
    supportRequestEmail({
      to: SUPPORT_INBOX,
      name,
      message,
      sentAt: new Date().toISOString(),
      context: {
        ...account,
        userAgent: clip(input.userAgent, 400),
        client: {
          pageUrl: clip(c.pageUrl, 500),
          timeZone: clip(c.timeZone, 64),
          locale: clip(c.locale, 32),
          localTime: clip(c.localTime, 64),
          screen: clip(c.screen, 32),
        },
        appVersion: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
      },
    }),
  );
  if (!sent) return err("Your message couldn't be sent. Please try again.", "SEND_FAILED");
  console.log(JSON.stringify({ level: "info", message: "support request emailed", userId: input.user.id }));
  return { data: { sent: true }, error: null };
}
