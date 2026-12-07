import type { BookFulfillment, BookOrderStatus, BookPaymentMethod, ShippingAddress } from "@/lib/orders/types";

import type { WalgreensStore } from "@/lib/walgreens/types";

export type AdminUserOrderSummary = {
  id: string;
  projectTitle: string | null;
  productName: string;
  /** Printed sides (blank backs included). */
  pageCount: number;
  blankBacks: boolean;
  /** With `blankBacks`, the backs are ruled for writing. */
  linedBacks: boolean;
  status: BookOrderStatus;
  totalCents: number | null;
  createdAt: string;
  canceledAt: string | null;
  deletedAt: string | null;
  luluPrintJobId: number | null;
  luluStatusName: string | null;
  fulfillment: BookFulfillment;
  /** Null once the account that placed it is deleted. */
  userId: string | null;
  /** Present on the all-orders admin list. */
  userEmail?: string | null;
  contactEmail: string | null;
  cancelReason: string | null;
  refundedCents: number | null;
  luluProductionDueAt: string | null;
  /** The book before shipping and tax, as charged. */
  subtotalCents: number | null;
  /** The shipping speed it was ordered with. */
  shippingLevel?: string | null;
  shippingCents: number | null;
  taxCents: number | null;
  /** What Lulu charges us (printing, shipping and tax); null for print-at-home. */
  luluCostCents: number | null;
  /** Paid by the album's book package or purchase code (bought earlier, by card or wallet). */
  coveredCents?: number;
  /** Paid from the wallet when the order was placed. */
  creditsAppliedCents?: number | null;
  /** The catalog item it was charged as (`book.walgreens_local` for Same Day Print with Walgreens). */
  priceSku?: string | null;
  /** Same Day Print with Walgreens: the store the customer picked. */
  pickupStore?: WalgreensStore | null;
};

// --- Customer drawer: Orders tab ----------------------------------------------------------------
// Two calls, so the tab opens fast and each order costs one lookup when you open it:
//   GET /api/admin/users/:id/purchases            list + account money roll-up (no printer calls)
//   GET /api/admin/users/:id/purchases/:orderId   one order in full; ?live=1 also asks Lulu now

/** A prepaid book (book package or purchase code) the customer holds, and whether it was ordered. */
export type AdminPrepaidBook = {
  id: string;
  /** "package": bought by the customer; anything else: a code someone gave them. */
  source: string;
  code: string;
  status: string;
  bindingLabel: string;
  projectId: string | null;
  projectName: string | null;
  /** What the customer paid for the package; null for a gifted code. */
  priceCents: number | null;
  paidWith: "card" | "credit" | null;
  shippingPrepaidCents: number;
  includedPages: number;
  pagesUsed: number;
  /** The order it paid for, once placed. */
  bookOrderId: string | null;
  createdAt: string;
  redeemedAt: string | null;
  refundedAt: string | null;
  expiresAt: string | null;
};

/** The order row in the Orders tab list: the summary plus what a support glance needs. */
export type AdminOrderListItem = AdminUserOrderSummary & {
  projectId: string | null;
  paidAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  estimatedDeliveryMin: string | null;
  estimatedDeliveryMax: string | null;
  trackingNumber: string | null;
  /** "Springfield, IL, US", from the shipping address. */
  shipTo: string | null;
  isGift: boolean;
};

/** Where this customer's money went, from the wallet ledger, card charges and orders. Cents. */
export type AdminCustomerMoney = {
  /** Paid by card: top-ups and card-paid packages, less card refunds. */
  cardNetCents: number;
  /** Free credit added: sign-up gift, referrals, admin grants (less expired gift). */
  grantedCents: number;
  /** AI coloring pages, touch-ups and portraits paid from the wallet, less usage refunds. */
  pageFeesCents: number;
  pageFeeCount: number;
  /** Book packages bought, less canceled packages. */
  packagesCents: number;
  /** Book orders paid from the wallet (package-covered parts excluded), less order refunds. */
  bookOrdersCents: number;
  /** Totals of orders that are paid and not canceled, whoever paid (wallet, card or package). */
  paidOrdersCents: number;
  paidOrdersCount: number;
  /**
   * Wallet money paid for orders that were later canceled and not given back. Usually 0; anything
   * else is worth a look (an early cancel before refunds existed, or a refund that failed).
   */
  canceledNotRefundedCents: number;
  canceledNotRefundedCount: number;
  /** Across paid orders, as charged (whoever paid): book, shipping and tax. */
  bookCents: number;
  shippingCents: number;
  taxCents: number;
  /** What the printer charges us across paid orders. */
  luluCostCents: number;
  balanceCents: number;
};

export type AdminCustomerPurchases = {
  orders: AdminOrderListItem[];
  /** Prepaid books not used on an order yet, newest first (used ones show on their order). */
  prepaidBooks: AdminPrepaidBook[];
  money: AdminCustomerMoney;
};

/** Lulu's print job as it is right now (GET /print-jobs/:id), trimmed to what support needs. */
export type AdminLuluSnapshot = {
  fetchedAt: string;
  printJobId: number;
  statusName: string | null;
  statusMessage: string | null;
  statusChangedAt: string | null;
  isCancellable: boolean | null;
  productionDueAt: string | null;
  productionDelayMinutes: number | null;
  shippingLevel: string | null;
  dispatchMin: string | null;
  dispatchMax: string | null;
  arrivalMin: string | null;
  arrivalMax: string | null;
  /** Lulu's bill to us, in cents; null when the job carries no costs yet. */
  costs: {
    currency: string | null;
    printingCents: number | null;
    shippingCents: number | null;
    fulfillmentCents: number | null;
    taxCents: number | null;
    totalCents: number | null;
  } | null;
  lineItems: Array<{
    id: number | null;
    title: string | null;
    quantity: number | null;
    statusName: string | null;
    trackingId: string | null;
    trackingUrls: string[];
    carrier: string | null;
  }>;
  createdAt: string | null;
  modifiedAt: string | null;
};

export type AdminOrderDetail = {
  order: AdminOrderListItem & {
    paymentMethod: BookPaymentMethod | null;
    contactEmail: string | null;
    shippingAddress: ShippingAddress | null;
    billingAddress: ShippingAddress | null;
    giftNote: string | null;
    carrier: string | null;
    trackingUrls: string[];
    estimatedDispatchMin: string | null;
    estimatedDispatchMax: string | null;
    submittedToLuluAt: string | null;
    luluStatusMessage: string | null;
    luluStatusChangedAt: string | null;
    proofConfirmedAt: string | null;
    hasPrintFiles: boolean;
    hasStripeCharge: boolean;
    markupCents: number | null;
    priceSku: string | null;
    /** Where the customer came from when they ordered (UTM / channel), as stored. */
    attribution: Record<string, unknown> | null;
    updatedAt: string;
  };
  timeline: Array<{ id: string; label: string; state: "complete" | "current" | "upcoming" | "canceled"; occurredAt: string | null }>;
  events: Array<{ id: string; kind: string; title: string; detail: string | null; occurredAt: string }>;
  /** The package or code that paid for the book, if any. */
  prepaid: AdminPrepaidBook | null;
  /** Everything about the album behind the book: what its pages cost the customer and us. */
  album: {
    projectId: string;
    name: string | null;
    exists: boolean;
    photoCount: number;
    /** Wallet charges for pages still in the album (deleted pages can't be traced back). */
    pageFeesCents: number;
    pageFeeCount: number;
    /** Our AI cost for this album; calls are tagged with the album since 2026-11-29. */
    aiCostUsd: number;
    aiCalls: number;
    aiByOperation: Array<{ operation: string; calls: number; costUsd: number }>;
  } | null;
  money: {
    chargedCents: number | null;
    bookCents: number | null;
    shippingCents: number | null;
    taxCents: number | null;
    walletCents: number;
    coveredCents: number;
    /** Paid at checkout by card (Stripe), when the order took a card. */
    cardCents: number;
    refundedCents: number;
    /** Price of the package that covered it (paid earlier). */
    packagePriceCents: number | null;
    /** Order (less package cover) + package + album page fees − refunds. */
    customerTotalCents: number;
    luluCostCents: number | null;
    aiCostCents: number;
    /** Customer total − Lulu (its bill includes tax) − AI. Null when the Lulu cost isn't known. */
    marginCents: number | null;
  };
  /** Only with ?live=1. */
  lulu: { snapshot: AdminLuluSnapshot | null; error: string | null } | null;
};

