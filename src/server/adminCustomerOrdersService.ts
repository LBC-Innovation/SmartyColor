import "server-only";
import type { ApiResult } from "@/lib/api/types";
import type {
  AdminCustomerMoney,
  AdminCustomerPurchases,
  AdminLuluSnapshot,
  AdminOrderDetail,
  AdminOrderListItem,
  AdminPrepaidBook,
} from "@/lib/orders/adminTypes";
import { buildFulfillmentTimeline } from "@/lib/orders/fulfillmentTimeline";
import type { BookPaymentMethod, ShippingAddress } from "@/lib/orders/types";
import { getBookBinding, isPrintBindingId } from "@/lib/print/bookBindings";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { luluConfigured } from "@/server/lulu/config";
import { fetchLuluPrintJob, type LuluPrintJob } from "@/server/lulu/printJobs";
import { attachPickupStores, mapAdminOrder, syncOrderFromLulu, type AdminOrderRow } from "@/server/ordersService";

/**
 * The customer drawer's Orders tab: what someone bought, where each book is, and where their money
 * went. The list is one round of indexed reads by user and never calls the printer; one order's
 * detail is a handful of reads keyed by that order, plus Lulu only when asked (?live=1).
 */

const db = () => getSupabaseAdmin();

function log(level: string, message: string, ctx: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level, message, ...ctx }));
}

/** Orders that were paid for and not undone: these count toward book, shipping and tax spent. */
const PAID_STATUSES = new Set(["paid", "submitting_to_lulu", "submitted_to_lulu", "in_production", "shipped", "delivered"]);

const USAGE_REASONS = new Set(["sheet_generation", "sheet_edit", "photo_portrait"]);
const GRANT_REASONS = new Set(["admin_grant", "welcome_credit", "welcome_credit_expired", "referral_credit"]);

const LIST_COLUMNS = `
  id, user_id, project_id, project_title, page_count, blank_backs, lined_backs, status, total_cents, created_at,
  contact_email, canceled_at, cancel_reason, refunded_cents, deleted_at, lulu_print_job_id, lulu_status_name,
  lulu_production_due_at, fulfillment, subtotal_cents, shipping_cents, tax_cents, lulu_cost_cents, covered_cents,
  credits_applied, shipping_level, paid_at, shipped_at, delivered_at, estimated_delivery_min, estimated_delivery_max,
  tracking_number, shipping_address, is_gift, price_sku, print_products ( name )
`;

const CODE_COLUMNS =
  "id, code, source, status, binding_id, project_id, package_price_cents, paid_with, shipping_prepaid_cents, included_pages, pages_used, book_order_id, created_at, redeemed_at, refunded_at, expires_at";

type ListRow = AdminOrderRow & {
  project_id: string | null;
  paid_at: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  estimated_delivery_min: string | null;
  estimated_delivery_max: string | null;
  tracking_number: string | null;
  shipping_address: ShippingAddress | null;
  is_gift: boolean | null;
};

type CodeRow = {
  id: string;
  code: string;
  source: string | null;
  status: string;
  binding_id: string | null;
  project_id: string | null;
  package_price_cents: number | null;
  paid_with: string | null;
  shipping_prepaid_cents: number | null;
  included_pages: number | null;
  pages_used: number | null;
  book_order_id: string | null;
  created_at: string;
  redeemed_at: string | null;
  refunded_at: string | null;
  expires_at: string | null;
};

function shipToLabel(a: ShippingAddress | null): string | null {
  if (!a) return null;
  const parts = [a.city, a.state_code, a.country_code].map((p) => p?.trim()).filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

function toListItem(row: ListRow): AdminOrderListItem {
  return {
    ...mapAdminOrder(row),
    projectId: row.project_id ?? null,
    paidAt: row.paid_at,
    shippedAt: row.shipped_at,
    deliveredAt: row.delivered_at,
    estimatedDeliveryMin: row.estimated_delivery_min,
    estimatedDeliveryMax: row.estimated_delivery_max,
    trackingNumber: row.tracking_number,
    shipTo: shipToLabel(row.shipping_address),
    isGift: row.is_gift === true,
  };
}

function toPrepaid(row: CodeRow, projectName: string | null): AdminPrepaidBook {
  const isPackage = row.source === "package";
  return {
    id: row.id,
    source: row.source ?? "admin",
    code: row.code,
    status: row.status,
    bindingLabel: row.binding_id && isPrintBindingId(row.binding_id) ? getBookBinding(row.binding_id).shortLabel : "Book",
    projectId: row.project_id,
    projectName,
    priceCents: isPackage ? (row.package_price_cents ?? 0) : null,
    paidWith: row.paid_with === "card" ? "card" : row.paid_with === "credit" ? "credit" : null,
    shippingPrepaidCents: row.shipping_prepaid_cents ?? 0,
    includedPages: row.included_pages ?? 0,
    pagesUsed: row.pages_used ?? 0,
    bookOrderId: row.book_order_id,
    createdAt: row.created_at,
    redeemedAt: row.redeemed_at,
    refundedAt: row.refunded_at,
    expiresAt: row.expires_at,
  };
}

async function projectNames(ids: Array<string | null | undefined>): Promise<Map<string, string | null>> {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!unique.length) return new Map();
  const { data } = await db().from("library_projects").select("id, name").in("id", unique);
  return new Map(((data ?? []) as Array<{ id: string; name: string | null }>).map((p) => [p.id, p.name]));
}

async function fetchLedger(userId: string): Promise<Array<{ reason: string; delta: number }>> {
  const rows: Array<{ reason: string; delta: number }> = [];
  const PAGE = 1000;
  for (let from = 0; from < 20_000; from += PAGE) {
    const { data, error } = await db()
      .from("credit_ledger")
      .select("reason, delta")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Array<{ reason: string; delta: number }>));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

/** card_refunds may be missing on an old database: no card refunds then. */
async function succeededCardRefunds(userId: string): Promise<Array<{ kind: string; amount_cents: number }>> {
  const { data, error } = await db().from("card_refunds").select("kind, amount_cents").eq("user_id", userId).eq("status", "succeeded");
  if (error) return [];
  return (data ?? []) as Array<{ kind: string; amount_cents: number }>;
}

export async function listCustomerPurchases(userId: string): Promise<ApiResult<AdminCustomerPurchases>> {
  try {
    const [ordersRes, codesRes, ledger, sessionsRes, refunds, profileRes] = await Promise.all([
      db()
        .from("book_orders")
        .select(LIST_COLUMNS)
        .eq("user_id", userId)
        // Drafts and quotes are a cart being priced, not an order.
        .not("status", "in", "(draft,quoted)")
        .order("created_at", { ascending: false }),
      db().from("purchase_codes").select(CODE_COLUMNS).eq("redeemed_by", userId).order("created_at", { ascending: false }),
      fetchLedger(userId),
      db().from("credit_stripe_sessions").select("amount_cents").eq("user_id", userId),
      succeededCardRefunds(userId),
      db().from("profiles").select("credits_balance").eq("id", userId).maybeSingle(),
    ]);
    if (ordersRes.error) throw new Error(ordersRes.error.message);
    if (codesRes.error) throw new Error(codesRes.error.message);
    if (sessionsRes.error) throw new Error(sessionsRes.error.message);

    const orders = await attachPickupStores((ordersRes.data as unknown as ListRow[]).map(toListItem));
    const codes = (codesRes.data ?? []) as CodeRow[];
    const names = await projectNames(codes.map((c) => c.project_id));

    const sum = (pred: (reason: string) => boolean) => ledger.filter((l) => pred(l.reason)).reduce((t, l) => t + l.delta, 0);
    const cardPackageCents = codes
      .filter((c) => c.source === "package" && c.paid_with === "card")
      .reduce((t, c) => t + (c.package_price_cents ?? 0), 0);
    const cardPackageRefunds = refunds.filter((r) => r.kind === "book_package").reduce((t, r) => t + r.amount_cents, 0);
    const paid = orders.filter((o) => PAID_STATUSES.has(o.status) && !o.deletedAt);
    const kept = orders
      .filter((o) => o.status === "canceled" || o.status === "refunded")
      .map((o) => Math.max(0, (o.creditsAppliedCents ?? 0) - (o.refundedCents ?? 0)))
      .filter((c) => c > 0);

    const money: AdminCustomerMoney = {
      cardNetCents:
        ((sessionsRes.data ?? []) as Array<{ amount_cents: number }>).reduce((t, s) => t + s.amount_cents, 0) +
        cardPackageCents -
        refunds.reduce((t, r) => t + r.amount_cents, 0),
      grantedCents: sum((r) => GRANT_REASONS.has(r)),
      pageFeesCents: -sum((r) => USAGE_REASONS.has(r) || r === "usage_refund"),
      pageFeeCount: ledger.filter((l) => USAGE_REASONS.has(l.reason)).length,
      packagesCents: -sum((r) => r === "book_package" || r === "book_package_refund") + cardPackageCents - cardPackageRefunds,
      bookOrdersCents: -sum((r) => r === "order_payment" || r === "digital_book_payment" || r === "order_refund"),
      paidOrdersCents: paid.reduce((t, o) => t + (o.totalCents ?? 0), 0),
      paidOrdersCount: paid.length,
      canceledNotRefundedCents: kept.reduce((t, c) => t + c, 0),
      canceledNotRefundedCount: kept.length,
      bookCents: paid.reduce((t, o) => t + (o.subtotalCents ?? 0), 0),
      shippingCents: paid.reduce((t, o) => t + (o.fulfillment === "print" ? (o.shippingCents ?? 0) : 0), 0),
      taxCents: paid.reduce((t, o) => t + (o.taxCents ?? 0), 0),
      luluCostCents: paid.reduce((t, o) => t + (o.luluCostCents ?? 0), 0),
      balanceCents: Number((profileRes.data as { credits_balance?: number } | null)?.credits_balance ?? 0),
    };

    return {
      data: {
        orders,
        // A used package shows on its order; only unused ones get their own row.
        prepaidBooks: codes.filter((c) => !c.book_order_id).map((c) => toPrepaid(c, c.project_id ? (names.get(c.project_id) ?? null) : null)),
        money,
      },
      error: null,
    };
  } catch (e) {
    log("error", "Customer purchases failed", { userId, error: String(e) });
    return { data: null, error: { message: e instanceof Error ? e.message : "Couldn't load orders" } };
  }
}

// --- One order ----------------------------------------------------------------------------------

/** Lulu sends money as decimal strings ("12.34"). */
function cents(value: string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

function sumCents(values: Array<number | null>): number | null {
  const real = values.filter((v): v is number => v != null);
  return real.length ? real.reduce((t, v) => t + v, 0) : null;
}

export function luluSnapshot(job: LuluPrintJob, printJobId: number): AdminLuluSnapshot {
  const c = job.costs;
  const dates = job.estimated_shipping_dates;
  const statusLines = job.status?.line_item_statuses ?? [];
  return {
    fetchedAt: new Date().toISOString(),
    printJobId: job.id ?? printJobId,
    statusName: job.status?.name ?? null,
    statusMessage: job.status?.message ?? null,
    statusChangedAt: job.status?.changed ?? null,
    isCancellable: typeof job.is_cancellable === "boolean" ? job.is_cancellable : null,
    productionDueAt: job.production_due_time ?? null,
    productionDelayMinutes: job.production_delay ?? null,
    shippingLevel: job.shipping_level ?? null,
    dispatchMin: dates?.dispatch_min ?? null,
    dispatchMax: dates?.dispatch_max ?? null,
    arrivalMin: dates?.arrival_min ?? null,
    arrivalMax: dates?.arrival_max ?? null,
    costs: c
      ? {
          currency: c.currency ?? null,
          printingCents: sumCents((c.line_item_costs ?? []).map((l) => cents(l.total_cost_excl_tax))),
          shippingCents: cents(c.shipping_cost?.total_cost_excl_tax),
          fulfillmentCents: cents(c.fulfillment_cost?.total_cost_excl_tax),
          taxCents: cents(c.total_tax),
          totalCents: cents(c.total_cost_incl_tax),
        }
      : null,
    lineItems: (job.line_items ?? []).map((l, i) => {
      const msgs = statusLines[i]?.messages;
      return {
        id: l.id ?? null,
        title: l.title ?? null,
        quantity: l.quantity ?? null,
        statusName: l.status?.name ?? statusLines[i]?.name ?? null,
        trackingId: l.tracking_id ?? msgs?.tracking_id ?? null,
        trackingUrls: [...new Set([...(l.tracking_urls ?? []), ...(msgs?.tracking_urls ?? [])])],
        carrier: l.carrier_name ?? msgs?.carrier_name ?? null,
      };
    }),
    createdAt: job.date_created ?? null,
    modifiedAt: job.date_modified ?? null,
  };
}

type DetailRow = ListRow & {
  payment_method: BookPaymentMethod | null;
  billing_address: ShippingAddress | null;
  gift_note: string | null;
  carrier: string | null;
  tracking_urls: string[] | null;
  estimated_dispatch_min: string | null;
  estimated_dispatch_max: string | null;
  submitted_to_lulu_at: string | null;
  lulu_status_message: string | null;
  lulu_status_changed_at: string | null;
  proof_confirmed_at: string | null;
  cover_pdf_path: string | null;
  digital_pdf_path: string | null;
  stripe_checkout_session_id: string | null;
  markup_cents: number | null;
  price_sku: string | null;
  attribution: Record<string, unknown> | null;
  purchase_code_id: string | null;
  updated_at: string;
};

async function readOrder(userId: string, orderId: string) {
  return db()
    .from("book_orders")
    .select("*, print_products ( name )")
    .eq("id", orderId)
    .eq("user_id", userId)
    .maybeSingle();
}

/** Wallet charges for the album's pages, matched by page id in batches (URL length). */
async function albumPageFees(userId: string, photoIds: string[]): Promise<{ cents: number; count: number }> {
  let total = 0;
  let n = 0;
  for (let i = 0; i < photoIds.length; i += 150) {
    const { data, error } = await db()
      .from("credit_ledger")
      .select("reason, delta")
      .eq("user_id", userId)
      .eq("reference_type", "library_photo")
      .in("reference_id", photoIds.slice(i, i + 150));
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as Array<{ reason: string; delta: number }>) {
      if (USAGE_REASONS.has(r.reason)) n += 1;
      total -= r.delta;
    }
  }
  return { cents: total, count: n };
}

async function albumDetail(userId: string, projectId: string, fallbackName: string | null): Promise<AdminOrderDetail["album"]> {
  const [projectRes, photosRes, aiRes] = await Promise.all([
    db().from("library_projects").select("id, name").eq("id", projectId).maybeSingle(),
    db().from("library_photos").select("id").eq("project_id", projectId).limit(2000),
    db().from("vision_usage_events").select("operation, total_cost_usd").eq("project_id", projectId).limit(10_000),
  ]);
  const photoIds = ((photosRes.data ?? []) as Array<{ id: string }>).map((p) => p.id);
  const fees = photoIds.length ? await albumPageFees(userId, photoIds) : { cents: 0, count: 0 };

  const byOp = new Map<string, { calls: number; costUsd: number }>();
  for (const e of (aiRes.data ?? []) as Array<{ operation: string; total_cost_usd: number | string | null }>) {
    const cur = byOp.get(e.operation) ?? { calls: 0, costUsd: 0 };
    cur.calls += 1;
    cur.costUsd += Number(e.total_cost_usd ?? 0);
    byOp.set(e.operation, cur);
  }
  const aiByOperation = [...byOp.entries()].map(([operation, v]) => ({ operation, ...v })).sort((a, b) => b.costUsd - a.costUsd);

  return {
    projectId,
    name: (projectRes.data as { name: string | null } | null)?.name ?? fallbackName,
    exists: Boolean(projectRes.data),
    photoCount: photoIds.length,
    pageFeesCents: fees.cents,
    pageFeeCount: fees.count,
    aiCostUsd: aiByOperation.reduce((t, o) => t + o.costUsd, 0),
    aiCalls: aiByOperation.reduce((t, o) => t + o.calls, 0),
    aiByOperation,
  };
}

export async function getCustomerOrderDetail(
  userId: string,
  orderId: string,
  options: { live?: boolean } = {},
): Promise<ApiResult<AdminOrderDetail>> {
  try {
    const first = await readOrder(userId, orderId);
    if (first.error) throw new Error(first.error.message);
    let data = first.data;
    if (!data) return { data: null, error: { message: "Order not found", code: "NOT_FOUND" } };

    // Ask the printer now, save what it says, and read the order again so both agree.
    let lulu: AdminOrderDetail["lulu"] = null;
    const jobId = (data as DetailRow).lulu_print_job_id;
    if (options.live) {
      if (!jobId) lulu = { snapshot: null, error: "This order hasn't been sent to the printer." };
      else if (!luluConfigured()) lulu = { snapshot: null, error: "Lulu isn't configured on this server." };
      else {
        try {
          const job = await fetchLuluPrintJob(jobId);
          lulu = { snapshot: luluSnapshot(job, jobId), error: null };
          if (!(data as DetailRow).deleted_at) {
            const sync = await syncOrderFromLulu(orderId, userId, job);
            if (sync.error) log("warn", "Lulu sync from admin detail failed", { orderId, error: sync.error.message });
            const again = await readOrder(userId, orderId);
            if (again.data) data = again.data;
          }
        } catch (e) {
          lulu = { snapshot: null, error: e instanceof Error ? e.message : "Couldn't reach Lulu" };
        }
      }
    }

    const row = data as DetailRow;
    const [eventsRes, codeRes, album] = await Promise.all([
      db().from("book_order_events").select("id, kind, title, detail, occurred_at").eq("order_id", orderId).order("occurred_at", { ascending: false }),
      row.purchase_code_id
        ? db().from("purchase_codes").select(CODE_COLUMNS).eq("id", row.purchase_code_id).maybeSingle()
        : db().from("purchase_codes").select(CODE_COLUMNS).eq("book_order_id", orderId).maybeSingle(),
      row.project_id ? albumDetail(userId, row.project_id, row.project_title) : Promise.resolve(null),
    ]);
    if (eventsRes.error) throw new Error(eventsRes.error.message);
    const code = (codeRes.data ?? null) as CodeRow | null;
    const prepaid = code ? toPrepaid(code, album?.name ?? null) : null;

    const base = toListItem(row);
    const isPrint = base.fulfillment === "print";
    const total = row.total_cents ?? 0;
    const covered = row.covered_cents ?? 0;
    const wallet = row.credits_applied ?? (row.payment_method === "credits" ? Math.max(0, total - covered) : 0);
    const card = row.payment_method === "stripe" || row.payment_method === "mixed" ? Math.max(0, total - covered - wallet) : 0;
    const refunded = row.refunded_cents ?? 0;
    const unpaid = !row.paid_at && ["awaiting_payment", "draft", "quoted"].includes(row.status);
    const packagePrice = prepaid?.source === "package" ? (prepaid.priceCents ?? 0) : null;
    const pageFees = album?.pageFeesCents ?? 0;
    const customerTotal = unpaid ? pageFees + (packagePrice ?? 0) : total - covered + (packagePrice ?? 0) + pageFees - refunded;
    const luluCost = isPrint ? (row.lulu_cost_cents ?? lulu?.snapshot?.costs?.totalCents ?? null) : 0;
    const aiCostCents = Math.round((album?.aiCostUsd ?? 0) * 100);

    const timeline = buildFulfillmentTimeline({
      status: row.status,
      paidAt: row.paid_at,
      submittedToLuluAt: row.submitted_to_lulu_at,
      shippedAt: row.shipped_at,
      deliveredAt: row.delivered_at,
    }).map(({ id, label, state, occurredAt }) => ({ id, label, state, occurredAt }));

    return {
      data: {
        order: {
          ...base,
          paymentMethod: row.payment_method,
          contactEmail: row.contact_email,
          shippingAddress: row.shipping_address,
          billingAddress: row.billing_address ?? null,
          giftNote: row.gift_note ?? null,
          carrier: row.carrier,
          trackingUrls: row.tracking_urls ?? [],
          estimatedDispatchMin: row.estimated_dispatch_min,
          estimatedDispatchMax: row.estimated_dispatch_max,
          submittedToLuluAt: row.submitted_to_lulu_at,
          luluStatusMessage: row.lulu_status_message,
          luluStatusChangedAt: row.lulu_status_changed_at,
          proofConfirmedAt: row.proof_confirmed_at ?? null,
          hasPrintFiles: Boolean(row.cover_pdf_path || row.digital_pdf_path),
          hasStripeCharge: Boolean(row.stripe_checkout_session_id),
          markupCents: row.markup_cents ?? null,
          priceSku: row.price_sku ?? null,
          attribution: row.attribution ?? null,
          updatedAt: row.updated_at,
        },
        timeline: isPrint ? timeline : [],
        events: ((eventsRes.data ?? []) as Array<{ id: string; kind: string; title: string; detail: string | null; occurred_at: string }>).map((e) => ({
          id: e.id,
          kind: e.kind,
          title: e.title,
          detail: e.detail,
          occurredAt: e.occurred_at,
        })),
        prepaid,
        album,
        money: {
          chargedCents: row.total_cents,
          bookCents: row.subtotal_cents ?? null,
          shippingCents: isPrint ? (row.shipping_cents ?? null) : null,
          taxCents: row.tax_cents ?? null,
          walletCents: unpaid ? 0 : wallet,
          coveredCents: covered,
          cardCents: unpaid ? 0 : card,
          refundedCents: refunded,
          packagePriceCents: packagePrice,
          customerTotalCents: customerTotal,
          luluCostCents: luluCost,
          aiCostCents,
          // Lulu's bill already includes the sales tax we collected, so tax isn't taken off twice.
          marginCents: luluCost == null ? null : customerTotal - luluCost - aiCostCents,
        },
        lulu,
      },
      error: null,
    };
  } catch (e) {
    log("error", "Customer order detail failed", { userId, orderId, error: String(e) });
    return { data: null, error: { message: e instanceof Error ? e.message : "Couldn't load the order" } };
  }
}
