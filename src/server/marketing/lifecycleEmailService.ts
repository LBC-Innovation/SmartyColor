import "server-only";
import { clientOrigin } from "@/lib/auth/clientOrigin";
import { packageTokens } from "@/lib/bookPackages/copy";
import { DIGITAL_FORMAT, isPrintBindingId } from "@/lib/print/bookBindings";
import { getSupabaseAdmin, getSupabaseAuth } from "@/lib/supabase/service";
import {
  prepaidBookEmail,
  referralCreditEmail,
  reviewRequestEmail,
  unfinishedBookEmail,
  welcomeExpiryEmail,
} from "@/server/email/lifecycleEmails";
import { emailConfigured, sendEmail, type OutgoingEmail } from "@/server/email/resend";
import { unsubscribeUrls } from "@/server/marketing/unsubscribe";
import { chargeableCents } from "@/server/pricingService";

/**
 * The daily follow-up job (/api/cron/lifecycle-emails):
 *  - unfinished_book: a book started 1–7 days ago and not ordered since. At most one every 14 days.
 *    Albums with a prepaid book get prepaid_book instead.
 *  - prepaid_book / prepaid_book_again: a prepaid book (book package) not yet sent to print, once
 *    the album has sat untouched for a day; the follow-up 14 days after the first, and no more.
 *  - review_request: once per account, 2 days after a book is delivered (10 days after it ships
 *    when no delivery date comes back, 3 days after a digital order). Needs REVIEW_URL.
 *  - referral_credit: tells the sharer their friend's sign-up earned them credit. Usually already
 *    sent at the friend's sign-in by notifyReferralCredit; this catches any that missed.
 *  - welcome_expiry_soon / welcome_expiry_today: the sign-up gift still has at least one page left
 *    and expires in 5 days / at the end of today (US Eastern). The job runs at 18:45 Eastern (23:45 UTC; 19:45 in summer time), and
 *    /api/cron/welcome-expiry takes the rest back just after midnight.
 * Each email is claimed in lifecycle_emails before sending, so a rerun never sends twice.
 * Accounts that unsubscribed get neither reminders nor review requests; account notices still go.
 */

const DAY_MS = 86_400_000;
const MAX_PER_KIND = 200;
const NOT_SOLD = ["canceled", "refunded", "failed"];

type Kind =
  | "unfinished_book"
  | "prepaid_book"
  | "prepaid_book_again"
  | "review_request"
  | "referral_credit"
  | "welcome_expiry_soon"
  | "welcome_expiry_today";
type Summary = Record<Kind, { sent: number; skipped: number; failed: number }>;

function db() {
  return getSupabaseAdmin();
}

function log(level: string, message: string, ctx: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level, message, ...ctx }));
}

const ago = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();

async function emailOf(userId: string, cache: Map<string, string | null>): Promise<string | null> {
  if (cache.has(userId)) return cache.get(userId)!;
  const { data } = await getSupabaseAuth().auth.admin.getUserById(userId).catch(() => ({ data: null }));
  const email = data?.user?.email ?? null;
  cache.set(userId, email);
  return email;
}

async function optedOut(userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const { data } = await db().from("profiles").select("id").in("id", userIds).eq("marketing_emails_opt_out", true);
  return new Set((data ?? []).map((r) => r.id as string));
}

/** Claim, then send; a failed send releases the claim so tomorrow's run retries. */
async function claimAndSend(kind: Kind, userId: string, refId: string, message: OutgoingEmail): Promise<"sent" | "skipped" | "failed"> {
  const { error } = await db().from("lifecycle_emails").insert({ kind, user_id: userId, ref_id: refId });
  if (error) return error.code === "23505" ? "skipped" : "failed";
  const ok = await sendEmail(message);
  if (!ok) {
    await db().from("lifecycle_emails").delete().eq("kind", kind).eq("ref_id", refId);
    return "failed";
  }
  return "sent";
}

async function unfinishedBooks(summary: Summary, emails: Map<string, string | null>) {
  const { data: carts, error } = await db()
    .from("book_order_carts")
    .select("id, user_id, title, page_count, updated_at, album_id:state->selectedProjectIds->>0")
    .gt("page_count", 0)
    .lte("updated_at", ago(1))
    .gte("updated_at", ago(7))
    .order("updated_at", { ascending: false })
    .limit(MAX_PER_KIND);
  if (error) throw new Error(error.message);
  const rows = carts ?? [];
  const users = [...new Set(rows.map((c) => c.user_id as string))];
  const blocked = await optedOut(users);

  // Reminded recently, or ordered since starting the cart.
  const { data: recent } = await db().from("lifecycle_emails").select("user_id").eq("kind", "unfinished_book").in("user_id", users).gte("sent_at", ago(14));
  const remindedRecently = new Set((recent ?? []).map((r) => r.user_id as string));
  const { data: paid } = await db()
    .from("book_orders")
    .select("user_id, paid_at")
    .in("user_id", users)
    .not("paid_at", "is", null)
    .gte("paid_at", ago(8));
  const lastPaid = new Map<string, number>();
  for (const p of paid ?? []) lastPaid.set(p.user_id as string, Math.max(lastPaid.get(p.user_id as string) ?? 0, Date.parse(p.paid_at as string)));

  // A prepaid book gets its own reminder (prepaid_book), which says it's already paid for.
  const albums = [...new Set(rows.map((c) => c.album_id as string | null).filter((a): a is string => Boolean(a)))];
  const prepaid = new Set<string>();
  if (albums.length > 0) {
    const { data: pkgs } = await db()
      .from("purchase_codes")
      .select("project_id")
      .eq("source", "package")
      .eq("status", "active")
      .is("book_order_id", null)
      .in("project_id", albums);
    for (const p of pkgs ?? []) prepaid.add(p.project_id as string);
  }

  const done = new Set<string>();
  for (const cart of rows) {
    const uid = cart.user_id as string;
    if (
      done.has(uid) ||
      blocked.has(uid) ||
      remindedRecently.has(uid) ||
      prepaid.has(cart.album_id as string) ||
      (lastPaid.get(uid) ?? 0) >= Date.parse(cart.updated_at as string)
    ) {
      summary.unfinished_book.skipped++;
      continue;
    }
    done.add(uid);
    const to = await emailOf(uid, emails);
    if (!to) {
      summary.unfinished_book.skipped++;
      continue;
    }
    const url = `${clientOrigin()}/studio?cart=${encodeURIComponent(cart.id as string)}&book=open&utm_source=lifecycle&utm_medium=email&utm_campaign=unfinished_book`;
    const result = await claimAndSend(
      "unfinished_book",
      uid,
      cart.id as string,
      unfinishedBookEmail({ to, bookTitle: (cart.title as string) ?? "", pageCount: (cart.page_count as number) ?? 0, url, unsubscribe: unsubscribeUrls(uid) }),
    );
    summary.unfinished_book[result]++;
  }
}

/**
 * Prepaid books (book packages) not sent to print yet. The first reminder goes once the package is
 * a day old and the album has sat untouched for a day; the follow-up goes 14 days after the first,
 * on the same terms. Each is sent once per package.
 */
async function prepaidBooks(kind: "prepaid_book" | "prepaid_book_again", summary: Summary, emails: Map<string, string | null>) {
  const followUp = kind === "prepaid_book_again";
  const { data: codes, error } = await db()
    .from("purchase_codes")
    .select("id, project_id, redeemed_by, binding_id, included_pages, pages_used, shipping_prepaid_cents, redeemed_at")
    .eq("source", "package")
    .eq("status", "active")
    .is("book_order_id", null)
    .is("refunded_at", null)
    .not("project_id", "is", null)
    .not("redeemed_by", "is", null)
    .lte("redeemed_at", ago(1))
    .order("redeemed_at", { ascending: true })
    .limit(MAX_PER_KIND);
  if (error) throw new Error(error.message);
  let rows = codes ?? [];
  if (rows.length === 0) return;
  const ids = rows.map((c) => c.id as string);

  // The follow-up only after the first went 14 or more days ago.
  if (followUp) {
    const { data: first } = await db()
      .from("lifecycle_emails")
      .select("ref_id")
      .eq("kind", "prepaid_book")
      .in("ref_id", ids)
      .lte("sent_at", ago(14));
    const due = new Set((first ?? []).map((r) => r.ref_id as string));
    rows = rows.filter((c) => due.has(c.id as string));
    if (rows.length === 0) return;
  }

  // Someone working on the album right now doesn't need a nudge.
  const albumIds = rows.map((c) => c.project_id as string);
  const [albums, recentPhotos] = await Promise.all([
    db().from("library_projects").select("id, name, updated_at").in("id", albumIds),
    db().from("library_photos").select("project_id").in("project_id", albumIds).gt("updated_at", ago(1)),
  ]);
  if (albums.error) throw new Error(albums.error.message);
  const albumOf = new Map((albums.data ?? []).map((a) => [a.id as string, a]));
  const busy = new Set((recentPhotos.data ?? []).map((p) => p.project_id as string));
  const blocked = await optedOut([...new Set(rows.map((c) => c.redeemed_by as string))]);

  for (const code of rows) {
    const uid = code.redeemed_by as string;
    const albumId = code.project_id as string;
    const album = albumOf.get(albumId);
    if (!album || blocked.has(uid) || busy.has(albumId) || Date.parse(album.updated_at as string) > Date.parse(ago(1))) {
      summary[kind].skipped++;
      continue;
    }
    const to = await emailOf(uid, emails);
    if (!to) {
      summary[kind].skipped++;
      continue;
    }
    const binding = code.binding_id as unknown;
    const bookNoun = isPrintBindingId(binding)
      ? String(packageTokens({ bindingId: binding, includedPhotos: 0, editsPerPhoto: 0 }).bindingNameLower)
      : "coloring book";
    const url = `${clientOrigin()}/studio?album=${encodeURIComponent(albumId)}&book=open&utm_source=lifecycle&utm_medium=email&utm_campaign=${kind}`;
    const result = await claimAndSend(
      kind,
      uid,
      code.id as string,
      prepaidBookEmail({
        to,
        bookTitle: (album.name as string | null) ?? "",
        bookNoun,
        includedPages: Number(code.included_pages) || 0,
        pagesMade: Number(code.pages_used) || 0,
        shippingPrepaid: Number(code.shipping_prepaid_cents) > 0,
        followUp,
        url,
        unsubscribe: unsubscribeUrls(uid),
      }),
    );
    summary[kind][result]++;
  }
}

async function reviewRequests(summary: Summary, emails: Map<string, string | null>) {
  const reviewUrl = process.env.REVIEW_URL?.trim();
  if (!reviewUrl || !/^https:\/\//.test(reviewUrl)) return;

  const { data: orders, error } = await db()
    .from("book_orders")
    .select("id, user_id, product_id, status, paid_at, shipped_at, delivered_at")
    .not("paid_at", "is", null)
    .gte("paid_at", ago(60))
    .not("status", "in", `(${NOT_SOLD.join(",")})`)
    .order("paid_at", { ascending: true })
    .limit(1000);
  if (error) throw new Error(error.message);

  const now = Date.now();
  const ready = (orders ?? []).filter((o) => {
    const digital = o.product_id === DIGITAL_FORMAT.productId;
    if (digital) return now - Date.parse(o.paid_at as string) >= 3 * DAY_MS;
    if (o.delivered_at) return now - Date.parse(o.delivered_at as string) >= 2 * DAY_MS;
    if (o.shipped_at) return now - Date.parse(o.shipped_at as string) >= 10 * DAY_MS;
    return false;
  });
  const users = [...new Set(ready.map((o) => o.user_id as string))];
  if (users.length === 0) return;
  const blocked = await optedOut(users);
  const { data: asked } = await db().from("lifecycle_emails").select("user_id").eq("kind", "review_request").in("user_id", users);
  const alreadyAsked = new Set((asked ?? []).map((r) => r.user_id as string));

  let sentCount = 0;
  const done = new Set<string>();
  for (const o of ready) {
    const uid = o.user_id as string;
    if (sentCount >= MAX_PER_KIND) break;
    if (done.has(uid) || blocked.has(uid) || alreadyAsked.has(uid)) {
      summary.review_request.skipped++;
      continue;
    }
    done.add(uid);
    const to = await emailOf(uid, emails);
    if (!to) {
      summary.review_request.skipped++;
      continue;
    }
    const result = await claimAndSend(
      "review_request",
      uid,
      o.id as string,
      reviewRequestEmail({ to, digital: o.product_id === DIGITAL_FORMAT.productId, reviewUrl, unsubscribe: unsubscribeUrls(uid) }),
    );
    if (result === "sent") sentCount++;
    summary.review_request[result]++;
  }
}

type ReferralCreditRow = { referred_user_id: string; referrer_id: string; amount_cents: number };

/** True when the referred account came in through the QR code on a printed book's back cover. */
async function cameFromBook(referredUserId: string): Promise<boolean> {
  const { data } = await db().from("profiles").select("attribution").eq("id", referredUserId).maybeSingle();
  const attr = (data?.attribution ?? null) as { first?: Record<string, unknown>; last?: Record<string, unknown> } | null;
  // The same touch grant_friend_signup_credit credits: the first one with the campaign, else the last.
  const touch = [attr?.first, attr?.last].find((t) => t?.utm_campaign === "share_with_a_friend" && t?.ref);
  return touch?.utm_content === "book";
}

async function sendReferralCredit(c: ReferralCreditRow, emails: Map<string, string | null>): Promise<"sent" | "skipped" | "failed"> {
  const to = await emailOf(c.referrer_id, emails);
  if (!to) return "skipped";
  return claimAndSend(
    "referral_credit",
    c.referrer_id,
    c.referred_user_id,
    referralCreditEmail({
      to,
      amountCents: c.amount_cents,
      fromBook: await cameFromBook(c.referred_user_id).catch(() => false),
      url: `${clientOrigin()}/share?utm_source=lifecycle&utm_medium=email&utm_campaign=referral_credit`,
    }),
  );
}

async function referralCredits(summary: Summary, emails: Map<string, string | null>) {
  const { data: credits, error } = await db()
    .from("referral_credits")
    .select("referred_user_id, referrer_id, amount_cents, created_at")
    .gte("created_at", ago(3))
    .gt("amount_cents", 0)
    .not("referrer_id", "is", null)
    .limit(MAX_PER_KIND);
  if (error) throw new Error(error.message);
  for (const c of (credits ?? []) as ReferralCreditRow[]) {
    summary.referral_credit[await sendReferralCredit(c, emails)]++;
  }
}

/**
 * Tell the sharer right away when `referredUserId`'s sign-up just earned them friend credit, rather
 * than waiting for the daily job (which still catches any this misses; the claim in
 * lifecycle_emails keeps it to one email). Called after sign-in and sign-up, when the credit (granted
 * by the database once the email is confirmed and the attribution saved) may have just landed.
 * An account notice, so it isn't held back by LIFECYCLE_EMAILS_ENABLED. Never throws.
 */
export async function notifyReferralCredit(referredUserId: string): Promise<void> {
  try {
    if (!emailConfigured()) return;
    const { data, error } = await db()
      .from("referral_credits")
      .select("referred_user_id, referrer_id, amount_cents, created_at")
      .eq("referred_user_id", referredUserId)
      .gt("amount_cents", 0)
      .not("referrer_id", "is", null)
      .gte("created_at", ago(3))
      .maybeSingle();
    if (error || !data) return;
    const result = await sendReferralCredit(data as ReferralCreditRow, new Map());
    if (result !== "skipped") log("info", "referral credit email", { referredUserId, result });
  } catch (e) {
    log("warn", "referral credit email failed", { referredUserId, error: e instanceof Error ? e.message : String(e) });
  }
}

const inDays = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();

/** Warns accounts whose sign-up gift expires in the window and still covers at least one page. */
async function welcomeExpiry(kind: "welcome_expiry_soon" | "welcome_expiry_today", summary: Summary, emails: Map<string, string | null>) {
  const today = kind === "welcome_expiry_today";
  const { data: rows, error } = await db().rpc("welcome_credits_expiring", {
    p_from: today ? new Date().toISOString() : inDays(4),
    p_to: today ? inDays(1) : inDays(5),
  });
  if (error) throw new Error(error.message);
  const list = ((rows ?? []) as { user_id: string; unused_cents: number; expires_at: string }[]).slice(0, MAX_PER_KIND);
  if (list.length === 0) return;
  const price = await chargeableCents("ai.sheet_generation");
  if (price.error || !price.data) throw new Error(price.error?.message ?? "Sheet price unavailable");
  for (const r of list) {
    const pages = Math.floor(r.unused_cents / price.data);
    if (pages < 1) {
      summary[kind].skipped++;
      continue;
    }
    const to = await emailOf(r.user_id, emails);
    if (!to) {
      summary[kind].skipped++;
      continue;
    }
    const result = await claimAndSend(
      kind,
      r.user_id,
      r.user_id,
      welcomeExpiryEmail({
        to,
        pages,
        unusedCents: r.unused_cents,
        expiresAt: r.expires_at,
        today,
        url: `${clientOrigin()}/studio?utm_source=lifecycle&utm_medium=email&utm_campaign=${kind}`,
      }),
    );
    summary[kind][result]++;
  }
}

export async function runLifecycleEmails(): Promise<Summary> {
  const summary: Summary = {
    unfinished_book: { sent: 0, skipped: 0, failed: 0 },
    prepaid_book: { sent: 0, skipped: 0, failed: 0 },
    prepaid_book_again: { sent: 0, skipped: 0, failed: 0 },
    review_request: { sent: 0, skipped: 0, failed: 0 },
    referral_credit: { sent: 0, skipped: 0, failed: 0 },
    welcome_expiry_soon: { sent: 0, skipped: 0, failed: 0 },
    welcome_expiry_today: { sent: 0, skipped: 0, failed: 0 },
  };
  if (process.env.NODE_ENV === "production" && !emailConfigured()) {
    log("warn", "lifecycle emails skipped: email not configured");
    return summary;
  }
  if (process.env.LIFECYCLE_EMAILS_ENABLED?.trim() !== "1") {
    log("info", "lifecycle emails skipped: LIFECYCLE_EMAILS_ENABLED is not 1");
    return summary;
  }
  const emails = new Map<string, string | null>();
  for (const [name, job] of [
    ["unfinished_book", unfinishedBooks],
    ["prepaid_book", (s: Summary, e: Map<string, string | null>) => prepaidBooks("prepaid_book", s, e)],
    ["prepaid_book_again", (s: Summary, e: Map<string, string | null>) => prepaidBooks("prepaid_book_again", s, e)],
    ["review_request", reviewRequests],
    ["referral_credit", referralCredits],
    ["welcome_expiry_soon", (s: Summary, e: Map<string, string | null>) => welcomeExpiry("welcome_expiry_soon", s, e)],
    ["welcome_expiry_today", (s: Summary, e: Map<string, string | null>) => welcomeExpiry("welcome_expiry_today", s, e)],
  ] as const) {
    try {
      await job(summary, emails);
    } catch (e) {
      log("error", "lifecycle email job failed", { job: name, error: e instanceof Error ? e.message : String(e) });
    }
  }
  log("info", "lifecycle emails ran", summary);
  return summary;
}

/** Unsubscribe from reminders and review requests. */
export async function optOutOfMarketingEmails(userId: string): Promise<boolean> {
  const { error } = await db().from("profiles").update({ marketing_emails_opt_out: true }).eq("id", userId);
  if (error) log("warn", "unsubscribe failed", { userId, error: error.message });
  return !error;
}
