"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronRight, Copy, ExternalLink, FileDown, Gift, Loader2, Package, RefreshCw, Truck } from "lucide-react";
import type { AdminUser } from "@/lib/api/types";
import type {
  AdminCustomerPurchases,
  AdminLuluSnapshot,
  AdminOrderDetail,
  AdminOrderListItem,
  AdminPrepaidBook,
} from "@/lib/orders/adminTypes";
import type { ShippingAddress } from "@/lib/orders/types";
import * as api from "@/lib/api/client";
import { shippingLevelLabel } from "@/lib/orders/shippingLevels";
import { aiActionLabel, count, fullDateTime, money, relativeTime, shortDate, shortId, usdExact } from "@/components/v2/admin/format";
import { Callout, DefinitionList, EmptyState, StatusPill } from "@/components/v2/admin/ui";
import { bookLabel, bookLabelLong, OrderStatusPill, orderTitle } from "@/components/v2/admin/orders/orderDisplay";
import { useUrlParam } from "@/components/v2/admin/useUrlParam";
import { cn } from "@/lib/cn";

/**
 * Orders tab of the customer drawer: what they bought, where each book is, and where their money
 * went. The list loads once; an order loads on its own when opened (`?purchase=<order id>`), and
 * asks the printer only when you press "Check with Lulu now".
 */
export function CustomerOrdersTab({ user }: { user: AdminUser }) {
  const [openId, setOpenId] = useUrlParam("purchase");
  const [list, setList] = useState<AdminCustomerPurchases | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    void api.adminCustomerPurchases(user.id).then((r) => {
      if (!alive) return;
      if (api.isError(r)) setError(r.error.message);
      else {
        setError(null);
        setList(r.data);
      }
    });
    return () => {
      alive = false;
    };
  }, [user.id, reloadKey]);

  if (openId) {
    return (
      <OrderDetailView
        key={openId}
        userId={user.id}
        orderId={openId}
        onBack={() => setOpenId(null)}
        onChanged={() => setReloadKey((k) => k + 1)}
      />
    );
  }

  if (error) {
    return (
      <p className="text-sm text-red-700" role="alert">
        Couldn&apos;t load orders: {error}
      </p>
    );
  }
  if (!list) {
    return (
      <p className="flex items-center gap-2 text-sm text-v2-muted">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading orders…
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <NetProfit money={list.money} user={user} prepaidBooks={list.prepaidBooks} />

      <MoneySummary money={list.money} user={user} />

      <PrepaidSection books={list.prepaidBooks} />

      <section aria-labelledby="customer-order-list">
        <h3 id="customer-order-list" className="mb-2 text-sm font-semibold text-v2-ink">
          Book orders
        </h3>
        {list.orders.length === 0 ? (
          <div className="rounded-xl border border-gray-200">
            <EmptyState icon={Package} title="No orders placed yet." />
          </div>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
            {list.orders.map((o) => (
              <li key={o.id}>
                <OrderRow order={o} onOpen={() => setOpenId(o.id)} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// --- List ---------------------------------------------------------------------------------------

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "bad" | "good" }) {
  return (
    <div className="rounded-xl border border-gray-200 px-3 py-2.5">
      <p className="text-xs text-v2-muted">{label}</p>
      <p className={cn("text-base font-bold tabular-nums", tone === "bad" ? "text-red-700" : tone === "good" ? "text-emerald-700" : "text-v2-ink")}>
        {value}
      </p>
      {note ? <p className="text-xs text-v2-muted">{note}</p> : null}
    </div>
  );
}

/**
 * What this customer has made us, after costs. Revenue is what they spent less the free credit we
 * gave them (counted as spent first, so it's never revenue). Costs are the printer, every AI call
 * and keeping their images. Card fees aren't recorded, so they aren't taken off.
 */
function NetProfit({ money: m, user, prepaidBooks }: { money: AdminCustomerPurchases["money"]; user: AdminUser; prepaidBooks: AdminPrepaidBook[] }) {
  const cost = user.lifetimeCost;
  const spent = m.pageFeesCents + m.packagesCents + m.bookOrdersCents;
  const freeUsed = Math.min(Math.max(0, m.grantedCents), Math.max(0, spent));
  const revenue = spent - freeUsed;
  const aiCents = cost ? cost.aiUsd * 100 : null;
  const storageCents = cost ? cost.storageUsd * 100 : null;
  const net = aiCents == null || storageCents == null ? null : revenue - m.luluCostCents - aiCents - storageCents;
  // Packages paid for but not ordered: their printing isn't a cost yet.
  const unprinted = prepaidBooks.filter((p) => p.status === "active" && !p.refundedAt && !p.bookOrderId).reduce((t, p) => t + (p.priceCents ?? 0), 0);

  return (
    <section aria-labelledby="customer-net" className="rounded-xl border border-gray-200 p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 id="customer-net" className="text-sm font-semibold text-v2-ink">
            Net profit from this customer
          </h3>
          <p className="text-xs text-v2-muted">Revenue less printer, AI and storage costs. Card fees aren&apos;t included.</p>
        </div>
        <p className={cn("text-2xl font-bold tabular-nums", net == null ? "text-v2-muted" : net < 0 ? "text-red-700" : "text-emerald-700")}>
          {net == null ? "—" : money(net)}
        </p>
      </div>
      <DefinitionList
        className="mt-2"
        items={[
          { label: "Revenue", note: "What they spent, less free credit we gave", value: money(revenue) },
          ...(freeUsed ? [{ label: <span className="pl-3 text-v2-muted">Free credit used</span>, value: <span className="font-normal">−{money(freeUsed)}</span> }] : []),
          { label: "Printer (Lulu)", note: "Paid orders, including the tax Lulu charges", value: `−${money(m.luluCostCents)}` },
          { label: "AI", note: "Every AI call this account made", value: aiCents == null ? "Not available" : `−${usdExact(aiCents / 100)}` },
          { label: "Image storage", note: "Their saved images so far", value: storageCents == null ? "Not available" : `−${usdExact(storageCents / 100)}` },
        ]}
      />
      {unprinted > 0 ? (
        <p className="mt-2 text-xs text-amber-800">
          Includes {money(unprinted)} of book packages not ordered yet. Their printing isn&apos;t a cost until the book is ordered, so profit will drop when it is.
        </p>
      ) : null}
    </section>
  );
}

function MoneySummary({ money: m, user }: { money: AdminCustomerPurchases["money"]; user: AdminUser }) {
  const aiUsd = user.lifetimeCost?.aiUsd ?? null;
  const spent = m.pageFeesCents + m.packagesCents + m.bookOrdersCents;
  return (
    <section aria-labelledby="customer-money" className="space-y-3">
      <h3 id="customer-money" className="text-sm font-semibold text-v2-ink">
        Where their money went
      </h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Tile label="Paid by card" value={money(m.cardNetCents)} note="Top-ups and card packages, less card refunds" />
        <Tile label="Free credit" value={money(m.grantedCents)} note="Gift, referrals, admin grants" />
        <Tile label="Wallet balance" value={money(m.balanceCents)} note="Unspent now" />
        <Tile label="AI page fees" value={money(m.pageFeesCents)} note={`${count(m.pageFeeCount)} pages, touch-ups, portraits`} />
        <Tile label="Book packages" value={money(m.packagesCents)} note="Bought, less canceled" />
        <Tile label="Book orders" value={money(m.bookOrdersCents)} note="From the wallet, less refunds" />
      </div>
      {m.canceledNotRefundedCents > 0 ? (
        <Callout tone="warning" title={`${money(m.canceledNotRefundedCents)} kept from ${count(m.canceledNotRefundedCount)} canceled ${m.canceledNotRefundedCount === 1 ? "order" : "orders"}`}>
          Paid from the wallet and never refunded. Check those orders before answering a refund question.
        </Callout>
      ) : null}
      <DefinitionList
        items={[
          { label: "Total spent", note: "Page fees + packages + book orders", value: money(spent) },
          { label: "Paid orders", note: `${count(m.paidOrdersCount)} not canceled, whoever paid`, value: money(m.paidOrdersCents) },
          { label: "Books, as charged", note: "Across paid orders, before shipping and tax", value: money(m.bookCents) },
          { label: "Shipping charged", value: money(m.shippingCents) },
          { label: "Sales tax charged", value: money(m.taxCents) },
          { label: "Printer cost (Lulu)", note: "What Lulu charged us for those orders", value: money(m.luluCostCents) },
          ...(aiUsd != null ? [{ label: "Our AI cost", note: "Every AI call this account made", value: usdExact(aiUsd) }] : []),
        ]}
      />
    </section>
  );
}

function PrepaidSection({ books }: { books: AdminPrepaidBook[] }) {
  const open = books.filter((p) => p.status === "active" && !p.refundedAt);
  const closed = books.filter((p) => !(p.status === "active" && !p.refundedAt));
  if (!books.length) return null;
  return (
    <section aria-labelledby="customer-prepaid">
      <h3 id="customer-prepaid" className="mb-2 text-sm font-semibold text-v2-ink">
        Prepaid books not ordered yet
      </h3>
      {open.length ? (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
          {open.map((p) => (
            <PrepaidRow key={p.id} prepaid={p} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-v2-muted">None waiting to be ordered.</p>
      )}
      {closed.length ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-semibold text-v2-link">
            {count(closed.length)} canceled or void {closed.length === 1 ? "package" : "packages"}
          </summary>
          <ul className="mt-2 divide-y divide-gray-100 rounded-xl border border-gray-200">
            {closed.map((p) => (
              <PrepaidRow key={p.id} prepaid={p} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function prepaidState(p: AdminPrepaidBook): { label: string; tone: "good" | "neutral" | "warn" } {
  if (p.refundedAt) return { label: "Canceled, refunded", tone: "neutral" };
  if (p.status === "void") return { label: "Void", tone: "neutral" };
  return { label: "Not ordered yet", tone: "warn" };
}

function PrepaidRow({ prepaid: p }: { prepaid: AdminPrepaidBook }) {
  const state = prepaidState(p);
  return (
    <li className="flex items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-v2-ink">
          {p.source === "package" ? "Book package" : "Gift book code"} · {p.bindingLabel}
        </p>
        <p className="text-xs text-v2-muted">
          {p.projectName ? `Album “${p.projectName}” · ` : ""}
          {count(p.pagesUsed)} of {count(p.includedPages)} pages used
          {p.shippingPrepaidCents ? ` · shipping prepaid ${money(p.shippingPrepaidCents)}` : ""}
          {" · "}
          {shortDate(p.redeemedAt ?? p.createdAt)}
        </p>
      </div>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <StatusPill tone={state.tone}>{state.label}</StatusPill>
        {p.priceCents != null ? (
          <span className="text-sm font-semibold tabular-nums">
            {money(p.priceCents)} <span className="text-xs font-normal text-v2-muted">{p.paidWith === "card" ? "card" : "wallet"}</span>
          </span>
        ) : null}
      </span>
    </li>
  );
}

/**
 * Lulu's estimates are calendar days ("2026-11-27"), saved as UTC midnight. Read the date part as
 * is, so a browser west of UTC doesn't show the day before.
 */
function day(value: string | null | undefined): string {
  if (!value) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function dayRange(min: string | null | undefined, max: string | null | undefined): string | null {
  if (!min && !max) return null;
  if (!min || !max || day(min) === day(max)) return day(min ?? max);
  return `${day(min)} – ${day(max)}`;
}

function OrderRow({ order: o, onOpen }: { order: AdminOrderListItem; onOpen: () => void }) {
  const eta = dayRange(o.estimatedDeliveryMin, o.estimatedDeliveryMax);
  const where =
    o.fulfillment === "digital"
      ? "Print at home"
      : o.status === "delivered"
        ? `Delivered ${o.deliveredAt ? shortDate(o.deliveredAt) : ""}`.trim()
        : o.status === "shipped"
          ? `Shipped${eta ? ` · arrives ${eta}` : ""}`
          : eta && !["canceled", "refunded", "failed"].includes(o.status)
            ? `Arrives ${eta}`
            : null;
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-v2-bg-subtle focus-visible:bg-v2-bg-subtle">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-semibold text-v2-ink">{orderTitle(o)}</span>
          <OrderStatusPill order={o} />
          {o.deletedAt ? <StatusPill tone="neutral">Hidden</StatusPill> : null}
          {o.isGift ? <StatusPill tone="info" icon={Gift}>Gift</StatusPill> : null}
        </p>
        <p className="mt-0.5 text-xs text-v2-muted">
          {bookLabel(o)} · <span className="font-mono">{shortId(o.id)}</span> · placed {relativeTime(o.paidAt ?? o.createdAt)}
        </p>
        {o.shipTo || where ? (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-v2-navy">
            {o.fulfillment === "print" ? <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
            {[o.shipTo ? `To ${o.shipTo}` : null, where].filter(Boolean).join(" · ")}
          </p>
        ) : null}
      </div>
      <span className="flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums">
        {money(o.totalCents)}
        <ChevronRight className="h-4 w-4 text-v2-muted" aria-hidden />
      </span>
    </button>
  );
}

// --- One order ----------------------------------------------------------------------------------

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 font-mono text-xs text-v2-muted hover:text-v2-ink"
      title={`Copy ${label}`}
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      {text.length > 20 ? shortId(text) : text}
      {copied ? <Check className="h-3 w-3" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
      <span className="sr-only">{copied ? "Copied" : `Copy ${label}`}</span>
    </button>
  );
}

function Section({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-1 flex items-center justify-between gap-3">
        <h4 id={id} className="text-sm font-semibold text-v2-ink">
          {title}
        </h4>
        {action}
      </div>
      {children}
    </section>
  );
}

function AddressBlock({ address }: { address: ShippingAddress }) {
  return (
    <address className="text-sm not-italic leading-relaxed text-v2-ink">
      <span className="font-semibold">{address.name}</span>
      <br />
      {address.street1}
      {address.street2 ? (
        <>
          <br />
          {address.street2}
        </>
      ) : null}
      <br />
      {[address.city, address.state_code].filter(Boolean).join(", ")} {address.postcode}
      <br />
      {address.country_code}
      {address.phone_number ? (
        <>
          <br />
          <span className="text-v2-muted">{address.phone_number}</span>
        </>
      ) : null}
    </address>
  );
}

function OrderDetailView({
  userId,
  orderId,
  onBack,
  onChanged,
}: {
  userId: string;
  orderId: string;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<AdminOrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);

  useEffect(() => {
    let alive = true;
    void api.adminCustomerOrderDetail(userId, orderId).then((r) => {
      if (!alive) return;
      if (api.isError(r)) setError(r.error.message);
      else setDetail(r.data);
    });
    return () => {
      alive = false;
    };
  }, [userId, orderId]);

  const back = (
    <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm font-semibold text-v2-link hover:underline">
      <ArrowLeft className="h-4 w-4" aria-hidden /> All orders
    </button>
  );

  if (error && !detail) {
    return (
      <div className="space-y-3">
        {back}
        <p className="text-sm text-red-700" role="alert">
          Couldn&apos;t load the order: {error}
        </p>
      </div>
    );
  }
  if (!detail) {
    return (
      <div className="space-y-3">
        {back}
        <p className="flex items-center gap-2 text-sm text-v2-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading order…
        </p>
      </div>
    );
  }

  const { order: o, money: m } = detail;
  const isPrint = o.fulfillment === "print";
  const tracking = o.trackingNumber;
  const unpaid = !o.paidAt && o.status === "awaiting_payment";
  const arrives = dayRange(o.estimatedDeliveryMin, o.estimatedDeliveryMax);
  const expectation = !isPrint
    ? null
    : o.status === "delivered"
      ? `Delivered${o.deliveredAt ? ` ${shortDate(o.deliveredAt)}` : ""}`
      : o.status === "shipped"
        ? arrives
          ? `On the way, arrives ${arrives}`
          : "On the way"
        : ["canceled", "refunded", "failed"].includes(o.status)
          ? null
          : arrives
            ? `Estimated delivery ${arrives}`
            : "Delivery estimate appears once the printer has the order";

  /** Ask the printer now; the server saves what Lulu says, so the list refreshes too. */
  async function checkLulu() {
    setChecking(true);
    const r = await api.adminCustomerOrderDetail(userId, orderId, true);
    setChecking(false);
    if (api.isError(r)) {
      setDetail((prev) => (prev ? { ...prev, lulu: { snapshot: null, error: r.error.message } } : prev));
      return;
    }
    setDetail(r.data);
    onChangedRef.current();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {back}
        <span className="flex items-center gap-3">
          <Link href={`/admin/orders?order=${o.id}`} className="text-sm font-semibold text-v2-link hover:underline">
            Manage order
          </Link>
          <Link href={`/orders/${o.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-v2-link hover:underline">
            Customer view <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </Link>
        </span>
      </div>

      <div>
        <h3 className="flex flex-wrap items-center gap-2 text-lg font-bold text-v2-ink">
          {orderTitle(o)}
          <OrderStatusPill order={o} />
          {o.deletedAt ? <StatusPill tone="neutral">Hidden</StatusPill> : null}
        </h3>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-v2-muted">
          {bookLabelLong(o)} · <CopyButton text={o.id} label="order id" /> · placed {fullDateTime(o.paidAt ?? o.createdAt)}
        </p>
      </div>

      {o.status === "failed" ? (
        <Callout tone="critical" title="The printer couldn't take this order">
          {o.luluStatusMessage ?? "Open Manage order to resubmit it."}
        </Callout>
      ) : expectation ? (
        <Callout tone={o.status === "delivered" ? "good" : "info"} title={expectation}>
          {tracking ? (
            <span className="flex flex-wrap items-center gap-x-2">
              {o.carrier ? `${o.carrier} ` : ""}tracking <CopyButton text={tracking} label="tracking number" />
              {o.trackingUrls.map((url, i) => (
                <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-semibold underline">
                  Track{o.trackingUrls.length > 1 ? ` ${i + 1}` : ""} <ExternalLink className="h-3 w-3" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              ))}
            </span>
          ) : o.estimatedDispatchMin ? (
            `Leaves the printer ${dayRange(o.estimatedDispatchMin, o.estimatedDispatchMax)}`
          ) : null}
        </Callout>
      ) : null}

      {detail.timeline.length ? (
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Fulfillment steps">
          {detail.timeline.map((s) => (
            <li
              key={s.id}
              className={cn(
                "rounded-lg border px-3 py-2 text-xs",
                s.state === "complete" && "border-v2-success-border bg-v2-success-bg text-v2-success-text",
                s.state === "current" && "border-v2-primary bg-v2-primary-light text-v2-primary-dark",
                s.state === "canceled" && "border-red-200 bg-red-50 text-red-800",
                s.state === "upcoming" && "border-gray-200 text-v2-muted",
              )}
            >
              <span className="block font-semibold">{s.label}</span>
              {s.occurredAt ? <time dateTime={s.occurredAt}>{shortDate(s.occurredAt)}</time> : <span>{s.state === "current" ? "Now" : "—"}</span>}
            </li>
          ))}
        </ol>
      ) : null}

      {isPrint ? (
        <Section id="order-ship" title="Shipping">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-v2-muted">Ships to</p>
              {o.shippingAddress ? <AddressBlock address={o.shippingAddress} /> : <p className="text-sm text-v2-muted">No address</p>}
              {o.billingAddress ? (
                <>
                  <p className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-v2-muted">Bills to</p>
                  <AddressBlock address={o.billingAddress} />
                </>
              ) : null}
            </div>
            <DefinitionList
              items={[
                { label: "Speed", value: shippingLevelLabel(o.shippingLevel) },
                { label: "Leaves printer", note: "Estimate", value: dayRange(o.estimatedDispatchMin, o.estimatedDispatchMax) ?? "—" },
                { label: "Arrives", note: "Estimate", value: dayRange(o.estimatedDeliveryMin, o.estimatedDeliveryMax) ?? "—" },
                ...(o.shippedAt ? [{ label: "Shipped", value: shortDate(o.shippedAt) }] : []),
                ...(o.deliveredAt ? [{ label: "Delivered", value: shortDate(o.deliveredAt) }] : []),
                { label: "Contact email", value: o.contactEmail ?? "—" },
              ]}
            />
          </div>
          {o.isGift ? (
            <p className="mt-2 rounded-lg bg-v2-bg-subtle px-3 py-2 text-sm text-v2-navy">
              <Gift className="mr-1 inline h-4 w-4" aria-hidden />
              Gift{o.giftNote ? `: “${o.giftNote}”` : ", no note"}
            </p>
          ) : null}
        </Section>
      ) : null}

      {isPrint ? (
        <Section
          id="order-printer"
          title="Printer (Lulu)"
          action={
            o.luluPrintJobId ? (
              <button type="button" className="v2-btn-sm" disabled={checking} onClick={() => void checkLulu()}>
                {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
                Check with Lulu now
              </button>
            ) : null
          }
        >
          <DefinitionList
            items={[
              { label: "Print job", value: o.luluPrintJobId ? <CopyButton text={String(o.luluPrintJobId)} label="Lulu job number" /> : "Not sent yet" },
              { label: "Lulu status", note: o.luluStatusChangedAt ? `Changed ${relativeTime(o.luluStatusChangedAt)}` : undefined, value: o.luluStatusName ?? "—" },
              ...(o.luluStatusMessage ? [{ label: "Lulu says", value: <span className="font-normal">{o.luluStatusMessage}</span> }] : []),
              ...(o.submittedToLuluAt ? [{ label: "Sent to printer", value: fullDateTime(o.submittedToLuluAt) }] : []),
              ...(o.luluProductionDueAt ? [{ label: "Production starts", note: "Cancelable until then", value: fullDateTime(o.luluProductionDueAt) }] : []),
            ]}
          />
          {detail.lulu ? <LuluLive lulu={detail.lulu} /> : null}
        </Section>
      ) : null}

      {isPrint || o.paidAt ? <OrderFiles userId={userId} order={o} /> : null}

      <Section id="order-money" title="Money">
        {unpaid ? <p className="mb-1 text-sm text-v2-muted">Not paid yet, so nothing was charged for the order.</p> : null}
        <DefinitionList
          items={[
            ...(m.bookCents != null ? [{ label: "Book", value: money(m.bookCents) }] : []),
            ...(m.shippingCents != null ? [{ label: "Shipping", value: money(m.shippingCents) }] : []),
            ...(m.taxCents != null ? [{ label: "Sales tax", value: money(m.taxCents) }] : []),
            { label: "Order total", value: money(m.chargedCents) },
            ...(m.coveredCents ? [{ label: "Covered by package or code", note: "Paid earlier", value: money(m.coveredCents) }] : []),
            ...(m.walletCents ? [{ label: "Paid from wallet", value: money(m.walletCents) }] : []),
            ...(m.cardCents ? [{ label: "Paid by card at checkout", value: money(m.cardCents) }] : []),
            ...(m.refundedCents ? [{ label: "Refunded", tone: "bad" as const, value: `−${money(m.refundedCents)}` }] : []),
          ]}
        />
      </Section>

      {detail.prepaid ? (
        <Section id="order-prepaid" title={detail.prepaid.source === "package" ? "Book package" : "Gift book code"}>
          <DefinitionList
            items={[
              { label: "Code", value: <CopyButton text={detail.prepaid.code} label="code" /> },
              ...(detail.prepaid.priceCents != null
                ? [{ label: "Paid", note: detail.prepaid.paidWith === "card" ? "By card" : "From the wallet", value: money(detail.prepaid.priceCents) }]
                : []),
              { label: "Pages", value: `${count(detail.prepaid.pagesUsed)} of ${count(detail.prepaid.includedPages)} used` },
              ...(detail.prepaid.shippingPrepaidCents ? [{ label: "Shipping prepaid", value: money(detail.prepaid.shippingPrepaidCents) }] : []),
              { label: "Bought", value: shortDate(detail.prepaid.createdAt) },
            ]}
          />
        </Section>
      ) : null}

      {detail.album ? (
        <Section id="order-album" title="Album behind the book">
          <DefinitionList
            items={[
              { label: "Album", value: detail.album.exists ? (detail.album.name ?? "Untitled") : <span className="text-v2-muted">Deleted</span> },
              { label: "Pages in it now", value: count(detail.album.photoCount) },
              {
                label: "AI page fees",
                note: `${count(detail.album.pageFeeCount)} charges for pages still in the album`,
                value: money(detail.album.pageFeesCents),
              },
              {
                label: "Our AI cost",
                note: `${count(detail.album.aiCalls)} calls tagged to this album (tagging began Nov 29, 2026)`,
                value: usdExact(detail.album.aiCostUsd),
              },
              ...detail.album.aiByOperation.map((op) => ({
                label: <span className="pl-3 text-v2-muted">{aiActionLabel(op.operation)}</span>,
                value: <span className="font-normal">{`${count(op.calls)} · ${usdExact(op.costUsd)}`}</span>,
              })),
            ]}
          />
        </Section>
      ) : null}

      <Section id="order-bottom-line" title="Bottom line for this book">
        <DefinitionList
          items={[
            { label: "Customer paid", note: "Order (less package cover) + package + album page fees − refunds", value: money(m.customerTotalCents) },
            { label: "Printer cost", value: m.luluCostCents == null ? "Not known yet" : money(m.luluCostCents) },
            { label: "AI cost", value: money(m.aiCostCents) },
            {
              label: "Margin",
              note: "Customer paid − printer (its bill includes the tax) − AI",
              tone: m.marginCents != null && m.marginCents < 0 ? ("bad" as const) : ("good" as const),
              value: m.marginCents == null ? "—" : money(m.marginCents),
            },
          ]}
        />
      </Section>

      {o.cancelReason ? (
        <Section id="order-cancel" title="Cancel reason">
          <p className="text-sm text-v2-navy">“{o.cancelReason}”</p>
        </Section>
      ) : null}

      <Section id="order-events" title="History">
        {detail.events.length ? (
          <ol className="space-y-2">
            {detail.events.map((e) => (
              <li key={e.id} className="flex gap-3 text-sm">
                <time dateTime={e.occurredAt} title={fullDateTime(e.occurredAt)} className="w-24 shrink-0 text-xs text-v2-muted">
                  {shortDate(e.occurredAt)}
                </time>
                <span className="min-w-0">
                  <span className="font-semibold text-v2-ink">{e.title}</span>
                  {e.detail ? <span className="block text-xs text-v2-muted">{e.detail}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-v2-muted">No events yet.</p>
        )}
      </Section>

      <Section id="order-tech" title="Details">
        <DefinitionList
          items={[
            { label: "Payment method", value: o.paymentMethod ?? "—" },
            ...(o.priceSku ? [{ label: "Price", value: <span className="font-mono text-xs">{o.priceSku}</span> }] : []),
            ...(o.markupCents != null ? [{ label: "Markup", value: money(o.markupCents) }] : []),
            { label: "Proof confirmed", value: o.proofConfirmedAt ? fullDateTime(o.proofConfirmedAt) : "—" },
            { label: "Print files built", value: o.hasPrintFiles ? "Yes" : "No" },
            ...(o.attribution && Object.keys(o.attribution).length
              ? [
                  {
                    label: "Came from",
                    value: (
                      <span className="font-normal">
                        {Object.entries(o.attribution)
                          .filter(([, v]) => v != null && v !== "")
                          .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
                          .join(" · ")}
                      </span>
                    ),
                  },
                ]
              : []),
            { label: "Last updated", value: fullDateTime(o.updatedAt) },
          ]}
        />
      </Section>
    </div>
  );
}

type OrderFile = api.AdminOrderFile | "book";

/** A download in the Files list: `label` names it in the dropdown, `name` finishes "Download …". */
type OrderFileOption = { key: OrderFile; label: string; name: string; group: string };

const PRINT_FILE_OPTIONS: OrderFileOption[] = [
  { group: "Letter pages (8.5×11)", key: "book-full", label: "Full book: every page", name: "full book" },
  { group: "Letter pages (8.5×11)", key: "book-full-no-blanks", label: "Full book without blanks", name: "full book without blanks" },
  { group: "Letter pages (8.5×11)", key: "interior-no-blanks", label: "Interior pages without blanks", name: "interior without blanks" },
  { group: "Letter pages (8.5×11)", key: "cover-split", label: "Cover: front + back pages", name: "cover front + back" },
  { group: "As sent to Lulu", key: "interior", label: "Interior PDF", name: "interior PDF" },
  { group: "As sent to Lulu", key: "cover", label: "Cover PDF (one spread)", name: "cover PDF" },
];

const DIGITAL_FILE_OPTIONS: OrderFileOption[] = [{ group: "", key: "book", label: "Book PDF", name: "book PDF" }];

/**
 * The files the order produced, for support: a printed book's interior and cover exactly as sent to
 * the printer plus letter-size versions of them, or the book PDF a digital / Walgreens customer
 * downloads themselves. Pick one from the list, then download it.
 */
function OrderFiles({ userId, order: o }: { userId: string; order: AdminOrderDetail["order"] }) {
  const isPrint = o.fulfillment === "print";
  const options = isPrint ? (o.hasPrintFiles ? PRINT_FILE_OPTIONS : []) : DIGITAL_FILE_OPTIONS;
  const [selected, setSelected] = useState<OrderFile>(options[0]?.key ?? "book");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = orderTitle(o);
  const option = options.find((f) => f.key === selected) ?? options[0];

  async function download() {
    if (!option) return;
    setBusy(true);
    setError(null);
    const file = option.key === "book" ? undefined : option.key;
    const r = await api.adminDownloadOrderPdf(userId, o.id, `${title} ${file ?? "book"} ${shortId(o.id)}`, file);
    setBusy(false);
    if (api.isError(r)) setError(r.error.message);
  }

  const groups = [...new Set(options.map((f) => f.group))];
  const note = isPrint
    ? !o.hasPrintFiles
      ? "Print files are built when the order is paid; none yet."
      : o.submittedToLuluAt
        ? `Made from the files sent to Lulu ${fullDateTime(o.submittedToLuluAt)}.`
        : "Built, not sent to the printer yet."
    : "The same PDF the customer downloads. If no saved copy is left, it is rebuilt from the order's pages.";

  return (
    <Section id="order-files" title="Files">
      <p className="mb-2 text-sm text-v2-muted">{note}</p>
      {option ? (
        <div className="flex flex-wrap items-center gap-2">
          {options.length > 1 ? (
            <select
              aria-label="File to download"
              className="v2-input min-w-0 flex-1 sm:max-w-xs"
              value={option.key}
              disabled={busy}
              onChange={(e) => setSelected(e.target.value as OrderFile)}
            >
              {groups.map((group) => (
                <optgroup key={group} label={group}>
                  {options
                    .filter((f) => f.group === group)
                    .map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          ) : null}
          <button type="button" className="v2-btn-sm" disabled={busy} onClick={() => void download()}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <FileDown className="h-3.5 w-3.5" aria-hidden />}
            Download {option.name}
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="mt-2 text-sm text-red-700" role="alert">
          Couldn&apos;t download: {error}
        </p>
      ) : null}
    </Section>
  );
}

function LuluLive({ lulu }: { lulu: NonNullable<AdminOrderDetail["lulu"]> }) {
  if (lulu.error || !lulu.snapshot) {
    return (
      <p className="mt-2 text-sm text-red-700" role="alert">
        Couldn&apos;t check with Lulu: {lulu.error ?? "no answer"}
      </p>
    );
  }
  const s: AdminLuluSnapshot = lulu.snapshot;
  const c = s.costs;
  return (
    <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50/50 px-3 py-2">
      <p className="text-xs font-semibold text-sky-900">Live from Lulu · {fullDateTime(s.fetchedAt)}</p>
      <DefinitionList
        items={[
          { label: "Status", note: s.statusChangedAt ? `Since ${fullDateTime(s.statusChangedAt)}` : undefined, value: s.statusName ?? "—" },
          ...(s.statusMessage ? [{ label: "Message", value: <span className="font-normal">{s.statusMessage}</span> }] : []),
          { label: "Can still cancel", value: s.isCancellable == null ? "—" : s.isCancellable ? "Yes" : "No" },
          ...(s.productionDueAt ? [{ label: "Production starts", value: fullDateTime(s.productionDueAt) }] : []),
          ...(s.shippingLevel ? [{ label: "Shipping speed", value: shippingLevelLabel(s.shippingLevel) }] : []),
          { label: "Leaves printer", value: dayRange(s.dispatchMin, s.dispatchMax) ?? "—" },
          { label: "Arrives", value: dayRange(s.arrivalMin, s.arrivalMax) ?? "—" },
          ...s.lineItems.map((l, i) => ({
            label: `Item ${i + 1}${l.quantity && l.quantity > 1 ? ` ×${l.quantity}` : ""}`,
            note: l.title ?? undefined,
            value: (
              <span className="font-normal">
                {[l.statusName, l.carrier, l.trackingId].filter(Boolean).join(" · ") || "—"}
                {l.trackingUrls.map((url) => (
                  <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="ml-1 font-semibold text-v2-link underline">
                    Track
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ))}
              </span>
            ),
          })),
          ...(c
            ? [
                { label: "Lulu printing", value: money(c.printingCents) },
                { label: "Lulu shipping", value: money(c.shippingCents) },
                ...(c.fulfillmentCents ? [{ label: "Lulu fulfillment", value: money(c.fulfillmentCents) }] : []),
                { label: "Lulu tax", value: money(c.taxCents) },
                { label: "Lulu total", note: c.currency ?? undefined, value: money(c.totalCents) },
              ]
            : []),
        ]}
      />
    </div>
  );
}
