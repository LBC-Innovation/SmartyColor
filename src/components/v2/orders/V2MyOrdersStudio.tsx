"use client";

import { isLocalPrintProduct } from "@/lib/print/bookBindings";
import { orderPagesLabel } from "@/lib/orders/blankBacks";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useV2Toast } from "@/components/v2/V2Toast";
import { ArrowLeft, Download, FolderOpen, Loader2, Package, RefreshCw, Truck } from "lucide-react";
import { V2GuestGate } from "@/components/v2/auth/V2GuestGate";
import { GUEST_GATES } from "@/content/marketing";
import { withNextParam } from "@/lib/auth/nextPath";
import { STUDIO_PATH } from "@/lib/v2/guestSession";
import { V2StudioFrame } from "@/components/v2/V2Chrome";
import { V2OrderStatusBadge } from "@/components/v2/orders/V2OrderStatusBadge";
import { V2OrderThumb } from "@/components/v2/orders/V2OrderThumb";
import { CancelOrderModal, cancelLedgerFor } from "@/components/v2/orders/CancelOrderModal";
import { useAuth } from "@/context/AuthContext";
import * as api from "@/lib/api/client";
import { formatDeliveryExpectation } from "@/lib/orders/fulfillmentTimeline";
import type { BookOrderSummary } from "@/lib/orders/types";
import { CancelOrderButton, formatCancelDeadline } from "@/components/v2/orders/CancelCountdown";

function formatMoney(cents: number | null): string {
  if (cents == null) return "—";
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

/** Orders the customer started but has not paid for yet. */
export function isUnpaid(order: BookOrderSummary): boolean {
  return order.status === "draft" || order.status === "awaiting_payment";
}

export function orderTitle(order: BookOrderSummary): string {
  return order.projectTitle?.trim() || order.productName;
}

/** Orders that count as "ordered" on an album tile: paid for and not canceled or refunded. */
export function isPlacedOrder(order: BookOrderSummary): boolean {
  return !isUnpaid(order) && order.status !== "canceled" && order.status !== "refunded";
}

/** The newest book title for an album's orders: the album's name when it was ordered. */
function albumTitleFrom(orders: BookOrderSummary[]): string | null {
  const titled = orders.find((o) => o.projectTitle?.trim());
  return titled?.projectTitle?.trim() ?? null;
}

/**
 * The customer's orders. With `albumId`, only the books made from that album (reached from an
 * "Ordered" album tile on the home page), with a way back to the album and to every order.
 */
export function V2MyOrdersStudio({ albumId = null }: { albumId?: string | null } = {}) {
  const { user, loading: authLoading, refreshUser } = useAuth();
  const [allOrders, setOrders] = useState<BookOrderSummary[]>([]);
  const orders = albumId ? allOrders.filter((o) => o.projectId === albumId) : allOrders;
  const albumTitle = albumId ? albumTitleFrom(orders) : null;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<BookOrderSummary | null>(null);
  const toast = useV2Toast();

  async function downloadPdf(order: BookOrderSummary) {
    setDownloadingId(order.id);
    const result = await api.downloadOrderPdf(order.id, orderTitle(order));
    setDownloadingId(null);
    if (api.isError(result)) toast.error(result.error.message);
  }

  const load = useCallback(async () => {
    if (!api.hasSessionToken()) {
      setLoading(false);
      return;
    }
    setError(null);
    setLoading(true);
    const result = await api.listOrders();
    if (api.isError(result)) {
      setError(result.error.message);
      setOrders([]);
    } else {
      setOrders(result.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, user?.id]);

  return (
    <V2StudioFrame>
      <main className="flex-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-y-contain pb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:pb-6">
        <div className="mx-auto w-full max-w-3xl px-5 py-6 sm:px-8 sm:py-8">
          {albumId ? (
            <Link
              href="/home"
              className="-mt-2 mb-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-v2-link hover:underline"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
              Home
            </Link>
          ) : null}
          <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              {albumId ? (
                <p className="text-xs font-semibold uppercase tracking-wide text-v2-muted">Album orders</p>
              ) : null}
              <h1 className="v2-brand-title truncate text-2xl tracking-tight text-v2-ink sm:text-3xl">
                {albumId ? albumTitle || "This album" : "My orders"}
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-v2-muted sm:text-base">
                {albumId
                  ? "Every book you've ordered from this album, with delivery dates and tracking."
                  : "Track your printed books and download your print-at-home PDFs again."}
              </p>
              {albumId ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href={`${STUDIO_PATH}?album=${encodeURIComponent(albumId)}`} className="v2-btn-outline min-h-11 text-sm">
                    <FolderOpen className="h-4 w-4" aria-hidden />
                    Open album
                  </Link>
                  <Link href="/orders" className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-v2-link hover:underline">
                    See all orders
                  </Link>
                </div>
              ) : null}
            </div>
            {user ? (
              <button
                type="button"
                onClick={() => void load()}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-v2-ink transition hover:bg-v2-bg-subtle disabled:opacity-50"
              >
                <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden />
                Refresh
              </button>
            ) : null}
          </header>

          {authLoading ? (
            <p className="text-sm text-v2-muted">Loading account…</p>
          ) : !user ? (
            <V2GuestGate
              icon={Package}
              title={GUEST_GATES.orders.title}
              body={GUEST_GATES.orders.body}
              primary={{ label: GUEST_GATES.orders.primary, href: withNextParam("/sign-in", "/orders") }}
              secondary={{ label: GUEST_GATES.orders.secondary, href: STUDIO_PATH }}
            />
          ) : loading && orders.length === 0 ? (
            <div className="flex items-center gap-2 text-sm text-v2-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Loading orders…
            </div>
          ) : error ? (
            <div className="v2-panel border-red-200 bg-red-50/80 p-4 text-sm text-red-800">
              {error}
            </div>
          ) : orders.length === 0 ? (
            <div className="v2-panel flex flex-col items-center gap-3 p-8 text-center">
              <Package className="h-10 w-10 text-v2-muted" aria-hidden />
              <p className="text-sm font-semibold text-v2-ink">{albumId ? "No orders from this album" : "No orders yet"}</p>
              <p className="max-w-sm text-sm text-v2-muted">
                Books you order show up here with delivery dates and tracking.
              </p>
              <Link
                href="/studio"
                className="mt-2 inline-flex min-h-11 items-center rounded-full bg-v2-primary px-5 py-2.5 text-sm font-semibold text-white"
              >
                Back to my albums
              </Link>
            </div>
          ) : (
            <ul className="space-y-3">
              {orders.map((order) => (
                <li key={order.id} className="v2-panel relative transition hover:ring-2 hover:ring-v2-primary/20">
                  {/* The link's hit area covers the whole card, footers included; their buttons sit above it. */}
                  <Link
                    href={`/orders/${order.id}`}
                    className="block p-4 outline-none after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-v2-primary sm:p-5"
                  >
                    <div className="flex items-start gap-3 sm:gap-4">
                    <V2OrderThumb order={order} className="w-14 sm:w-16" />
                    <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-base font-semibold text-v2-ink">
                          {orderTitle(order)}
                        </p>
                        <p className="mt-0.5 text-xs text-v2-muted">
                          {order.fulfillment === "digital"
                            ? isLocalPrintProduct(order.productId)
                              ? "Print locally · "
                              : "Print at home · "
                            : ""}
                          {orderPagesLabel(order.pageCount, order.blankBacks, { lined: order.linedBacks })} · {formatMoney(order.totalCents)} ·{" "}
                          {new Date(order.createdAt).toLocaleDateString(undefined, {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </p>
                      </div>
                      <V2OrderStatusBadge status={order.status} fulfillment={order.fulfillment} />
                    </div>
                    {isUnpaid(order) ? (
                      <p className="mt-3 text-sm text-v2-muted">
                        You haven&apos;t paid for this order yet, so it hasn&apos;t been sent to print.
                      </p>
                    ) : order.fulfillment !== "digital" &&
                    formatDeliveryExpectation(
                      order.estimatedDeliveryMin,
                      order.estimatedDeliveryMax,
                      order.status,
                    ) ? (
                      <p className="mt-3 text-sm text-v2-muted">
                        {formatDeliveryExpectation(
                          order.estimatedDeliveryMin,
                          order.estimatedDeliveryMax,
                          order.status,
                        )}
                      </p>
                    ) : null}
                    </div>
                    </div>
                  </Link>
                  {isUnpaid(order) ? (
                    <div className="border-t border-gray-100 px-4 py-3 sm:px-5">
                      <span className="v2-btn-primary min-h-11 text-sm" aria-hidden>
                        Finish and pay
                      </span>
                    </div>
                  ) : null}
                  {order.canCancel ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-3 sm:px-5">
                      <p className="text-xs text-v2-muted">
                        Can be canceled for a full refund until production starts
                        {order.cancelDeadline ? `, around ${formatCancelDeadline(order.cancelDeadline)}` : ""}
                        .
                      </p>
                      <CancelOrderButton
                        deadline={order.cancelDeadline}
                        onClick={() => setCancelling(order)}
                        className="relative z-10 h-10"
                      />
                    </div>
                  ) : null}
                  {order.status === "shipped" && order.trackingUrls[0] ? (
                    <div className="border-t border-gray-100 px-4 py-3 sm:px-5">
                      <a
                        href={order.trackingUrls[0]}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="v2-btn-outline relative z-10 min-h-11 text-sm"
                      >
                        <Truck className="h-4 w-4" aria-hidden />
                        Track package
                      </a>
                    </div>
                  ) : null}
                  {order.fulfillment === "digital" && order.status === "paid" ? (
                    <div className="border-t border-gray-100 px-4 py-3 sm:px-5">
                      <button
                        type="button"
                        onClick={() => void downloadPdf(order)}
                        disabled={downloadingId === order.id}
                        className="v2-btn-outline relative z-10 h-10 text-sm"
                      >
                        {downloadingId === order.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        ) : (
                          <Download className="h-4 w-4" aria-hidden />
                        )}
                        Download PDF
                      </button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
      {cancelling ? (
        <CancelOrderModal
          orderId={cancelling.id}
          title={cancelling.projectTitle}
          ledger={cancelLedgerFor(cancelling)}
          deadline={cancelling.cancelDeadline}
          onClose={() => setCancelling(null)}
          onCanceled={(result) => {
            setCancelling(null);
            toast.success({
              title: "Order canceled",
              message:
                result.refundedCents > 0
                  ? `${formatMoney(result.refundedCents)} is back in your wallet balance. We've emailed you a confirmation.`
                  : "We've emailed you a confirmation.",
            });
            void refreshUser();
            void load();
          }}
        />
      ) : null}
    </V2StudioFrame>
  );
}
