"use client";

import { useState } from "react";
import { History, Loader2, Mail, Pencil, Printer, ShoppingCart } from "lucide-react";
import { RefundLedger, type CancelLedger } from "@/components/v2/orders/RefundLedger";
import { V2Modal, V2ModalActions, V2ModalBody } from "@/components/v2/ui/V2Modal";
import * as api from "@/lib/api/client";

/**
 * Admin confirm for "Reopen for edits": stops the Lulu job, refunds the wallet part, releases any
 * package or code, puts the book back in the customer's cart, emails them, and logs it.
 */
export function ReopenOrderModal({
  orderId,
  title,
  ledger,
  customerLabel,
  onClose,
  onReopened,
}: {
  orderId: string;
  title: string | null;
  /** What was paid and where it goes back. */
  ledger: CancelLedger | null;
  customerLabel: string | null;
  onClose: () => void;
  onReopened: (result: api.CancelOrderData) => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bookName = title?.trim() || "this book";
  const noteId = `reopen-note-${orderId}`;

  async function confirm(): Promise<void> {
    setBusy(true);
    setError(null);
    const result = await api.adminReopenOrderForEdits(orderId, note);
    setBusy(false);
    if (api.isError(result)) {
      setError(result.error.message);
      return;
    }
    onReopened(result.data);
  }

  return (
    <V2Modal
      onClose={() => !busy && onClose()}
      maxWidthClass="max-w-lg"
      tone="brand"
      icon={<Pencil />}
      title={`Reopen “${bookName}” for edits?`}
      description={customerLabel ? `Customer: ${customerLabel}` : "Here’s what happens:"}
    >
      <V2ModalBody className="space-y-4">
        {customerLabel ? <p className="font-medium text-v2-ink">Here&apos;s what happens:</p> : null}
        <ul className="space-y-2.5 text-base leading-relaxed text-v2-ink">
          <li className="flex gap-3">
            <Printer className="mt-1 h-5 w-5 shrink-0 text-v2-primary" aria-hidden />
            <span>We cancel the Lulu print job, so this copy won&apos;t be printed or shipped.</span>
          </li>
          <li className="flex gap-3">
            <ShoppingCart className="mt-1 h-5 w-5 shrink-0 text-v2-primary" aria-hidden />
            <span>
              The book goes back in their cart with its format, cover, gift note and shipping choices, so they pick up
              where they left off, make changes and check out again.
            </span>
          </li>
          <li className="flex gap-3">
            <Mail className="mt-1 h-5 w-5 shrink-0 text-v2-primary" aria-hidden />
            <span>
              The customer gets an email explaining what happened, where their money went, and how to edit and reorder
              the book.
            </span>
          </li>
          <li className="flex gap-3">
            <History className="mt-1 h-5 w-5 shrink-0 text-v2-primary" aria-hidden />
            <span>It&apos;s recorded on the order&apos;s history and the customer&apos;s account history.</span>
          </li>
        </ul>

        {ledger ? <RefundLedger ledger={ledger} admin /> : null}

        <div>
          <label htmlFor={noteId} className="text-base font-semibold text-v2-ink">
            Note (optional, shown to the customer and in the email)
          </label>
          <textarea
            id={noteId}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={900}
            rows={2}
            disabled={busy}
            placeholder="e.g. As you asked, so you can swap two pages"
            className="mt-2 w-full rounded-2xl border-2 border-gray-200 px-4 py-3 text-base text-v2-ink transition focus:border-v2-primary focus:outline-none focus:ring-4 focus:ring-v2-primary/15 disabled:opacity-60"
          />
        </div>

        {error ? (
          <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-base text-rose-800">
            {error}
          </p>
        ) : null}
      </V2ModalBody>

      <V2ModalActions>
        <button type="button" disabled={busy} onClick={onClose} className="v2-modal-btn v2-modal-btn--secondary">
          Keep order
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void confirm()}
          className="v2-modal-btn v2-modal-btn--primary"
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}
          Reopen for edits
        </button>
      </V2ModalActions>
    </V2Modal>
  );
}
