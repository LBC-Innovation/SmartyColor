import { cn } from "@/lib/cn";
import { formatCredits } from "@/lib/credits/money";
import { shippingLevelLabel } from "@/lib/orders/shippingLevels";

/** What a paid order charged, and where each part came from. */
export type CancelLedger = {
  /** The book (printing); null when not split out (print-at-home, older orders). */
  printCents: number | null;
  shippingCents: number | null;
  taxCents: number | null;
  /** Print orders: the speed it ships at, for the shipping row's label. */
  shippingLevel?: string | null;
  totalCents: number;
  /** Paid by a book package or purchase code. Not money back: the code is freed to pay again. */
  coveredCents: number;
  /** Paid from the wallet; this is what goes back to it. */
  walletCents: number;
};

/** The ledger for a paid order, or null when nothing was paid yet. */
export function cancelLedgerFor(order: {
  totalCents: number | null;
  coveredCents?: number | null;
  printCents?: number | null;
  shippingCents?: number | null;
  taxCents?: number | null;
  shippingLevel?: string | null;
  walletPaidCents?: number | null;
}): CancelLedger | null {
  if (order.totalCents == null || order.totalCents <= 0) return null;
  const coveredCents = Math.max(0, order.coveredCents ?? 0);
  return {
    printCents: order.printCents ?? null,
    shippingCents: order.shippingCents ?? null,
    taxCents: order.taxCents ?? null,
    shippingLevel: order.shippingLevel ?? null,
    totalCents: order.totalCents,
    coveredCents,
    walletCents: order.walletPaidCents ?? Math.max(0, order.totalCents - coveredCents),
  };
}

/** Where a paid order's money goes when it's canceled or reopened, laid out like checkout's "Your payment". */
export function RefundLedger({ ledger, admin }: { ledger: CancelLedger; admin: boolean }) {
  const split = ledger.printCents != null || ledger.shippingCents != null;
  return (
    <section aria-labelledby="cancel-ledger-heading">
      <h3 id="cancel-ledger-heading" className="text-sm font-semibold text-v2-ink">
        Where the money goes
      </h3>
      <dl className="mt-2 space-y-1.5 rounded-xl bg-v2-bg-subtle px-4 py-3 text-sm text-v2-ink">
        {split ? (
          <>
            {ledger.printCents != null ? <Line label="Book" cents={ledger.printCents} /> : null}
            {ledger.shippingCents != null ? (
              <Line label={`${shippingLevelLabel(ledger.shippingLevel)} shipping`} cents={ledger.shippingCents} />
            ) : null}
            {ledger.taxCents ? <Line label="Tax" cents={ledger.taxCents} /> : null}
          </>
        ) : null}
        <Line
          label="Total paid"
          cents={ledger.totalCents}
          className={split ? "border-t border-gray-200 pt-2 font-semibold" : "font-semibold"}
        />
        {ledger.coveredCents > 0 ? (
          <Line
            label="Paid by book package or code"
            note={`Not refunded as money: freed to pay for the book when ${admin ? "they order" : "you order"} it again`}
            cents={ledger.coveredCents}
            negative
          />
        ) : null}
        <Line
          label={admin ? "Back to the customer's wallet" : "Back to your wallet"}
          note={ledger.walletCents > 0 ? "Right away, as wallet balance" : "Nothing was paid from the wallet"}
          cents={ledger.walletCents}
          className="border-t-2 border-gray-300 pt-2 text-base font-bold text-v2-success-text"
        />
      </dl>
    </section>
  );
}

function Line({
  label,
  note,
  cents,
  negative,
  className,
}: {
  label: string;
  note?: string;
  cents: number;
  negative?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3", className)}>
      <dt>
        {label}
        {note ? <span className="block text-xs font-normal text-v2-muted">{note}</span> : null}
      </dt>
      <dd className="shrink-0 tabular-nums">{`${negative ? "−" : ""}${formatCredits(cents)}`}</dd>
    </div>
  );
}
