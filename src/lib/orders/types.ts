import type { WalgreensStore } from "@/lib/walgreens/types";
export const BOOK_ORDER_STATUSES = [
  "draft",
  "quoted",
  "awaiting_payment",
  "paid",
  "submitting_to_lulu",
  "submitted_to_lulu",
  "in_production",
  "shipped",
  "delivered",
  "failed",
  "canceled",
  "refunded",
] as const;

export type BookOrderStatus = (typeof BOOK_ORDER_STATUSES)[number];

/** print = shipped by the printer; digital = print-at-home PDF. */
export type BookFulfillment = "print" | "digital";

/** One page of a book (print-at-home or printed), in order. Rotation is the final on-page rotation. */
export type DigitalBookPage =
  | {
      kind: "photo";
      revisionId: string;
      rotation: 0 | 90 | 180 | 270;
      mirrored?: boolean;
      /** "full" fills the page edge to edge; otherwise the sheet is framed inside the margin. */
      fit?: "framed" | "full";
    }
  /** `back` marks the back of the page before it (empty, or lined), when each page prints on its own sheet. */
  | { kind: "blank"; variant: "plain" | "lined"; back?: true }
  /** A gift note, printed as plain text on its own page (always the first page). */
  | { kind: "note"; text: string }
  /**
   * A Seek & Find front page (the game's item list and answer-key QR), 1-based within the seek
   * section. Pages hold no content: the server builds each one from the pages after it, so a
   * client can never print a list that doesn't match the book. They follow the gift note and lead
   * the photos.
   */
  | { kind: "seek"; index: number }
  /**
   * A Word Search answer-key page, 1-based within the key section. Like a Seek & Find front page it
   * carries no content: the server builds it from the puzzles on the book's printed versions.
   */
  | { kind: "wordKey"; index: number };

export type BookPaymentMethod = "stripe" | "credits" | "mixed";

export type ShippingAddress = {
  name: string;
  street1: string;
  street2?: string;
  city: string;
  state_code?: string;
  postcode: string;
  country_code: string;
  phone_number: string;
  email?: string;
};

/** Lulu's "did you mean" for an entered address; it only warns and never blocks an order. */
export type AddressSuggestion = {
  warnings: { code: string; message: string }[];
  suggested: Partial<ShippingAddress>;
};

export type BookOrderSummary = {
  id: string;
  projectTitle: string | null;
  /** The album the book was made from, when it still exists. */
  projectId: string | null;
  productId: string;
  productName: string;
  /** Printed sides, as the printer counts them (blank backs included). */
  pageCount: number;
  /** Each page printed on its own sheet with a blank back, so `pageCount` is twice the pages the customer made. */
  blankBacks: boolean;
  /** With `blankBacks`, the backs are ruled for writing. */
  linedBacks: boolean;
  /**
   * Small picture of the book: its front cover, or for a print-at-home PDF its first picture page.
   * Only filled in by the order list; null until the thumbnail has been made.
   */
  thumbUrl: string | null;
  status: BookOrderStatus;
  fulfillment: BookFulfillment;
  luluStatusName: string | null;
  shippingLevel: string;
  totalCents: number | null;
  /**
   * Part of `totalCents` the album's purchase code pays; the customer's wallet pays the rest.
   * 0 when no code is involved.
   */
  coveredCents: number;
  /** The total's parts as charged: the book (printing), shipping and tax. Null before pricing. */
  printCents: number | null;
  shippingCents: number | null;
  taxCents: number | null;
  /** What the wallet paid when the order was placed; null until paid. */
  walletPaidCents: number | null;
  paymentMethod: BookPaymentMethod | null;
  estimatedDeliveryMin: string | null;
  estimatedDeliveryMax: string | null;
  trackingNumber: string | null;
  trackingUrls: string[];
  createdAt: string;
  updatedAt: string;
  /** Lulu's production delay ends here; after that the book can't be canceled. */
  luluProductionDueAt: string | null;
  /**
   * When the full-refund cancel window closes: Lulu's production time, or an estimate from the
   * payment time until Lulu reports one. Null when no clock is running.
   */
  cancelDeadline: string | null;
  /** The customer may cancel (a hint; the server re-checks with Lulu). */
  canCancel: boolean;
  /** Credits returned to the wallet when the order was canceled. */
  refundedCents: number | null;
};

export type BookOrderEvent = {
  id: string;
  kind: string;
  title: string;
  detail: string | null;
  occurredAt: string;
};

export type FulfillmentStep = {
  id: string;
  label: string;
  description: string;
  /** "canceled": the order stopped here (canceled, refunded or failed); later steps stay upcoming. */
  state: "complete" | "current" | "upcoming" | "canceled";
  occurredAt: string | null;
};

export type BookOrderDetail = BookOrderSummary & {
  contactEmail: string;
  shippingAddress: ShippingAddress;
  /** Null when the customer bills and ships to the same address. */
  billingAddress: ShippingAddress | null;
  /** Sent to someone else; the note, if any, prints as the first page. */
  isGift: boolean;
  giftNote: string | null;
  /** Print orders: the interior and cover PDFs have been built. */
  hasPrintFiles: boolean;
  carrier: string | null;
  estimatedDispatchMin: string | null;
  estimatedDispatchMax: string | null;
  paidAt: string | null;
  submittedToLuluAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  luluStatusMessage: string | null;
  luluPrintJobId: number | null;
  canceledAt: string | null;
  cancelReason: string | null;
  /** Canceled by an admin so the customer can change the book and order it again. */
  reopenedForEdits: boolean;
  timeline: FulfillmentStep[];
  events: BookOrderEvent[];
  deliveryExpectation: string | null;
  /** Print-locally (Walgreens) orders: the store the customer picked and the link to Walgreens. */
  localPrint: { store: WalgreensStore | null; handoffUrl: string } | null;
};
