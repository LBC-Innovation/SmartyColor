"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import * as api from "@/lib/api/client";

type KeyState = { url: string; revoked: boolean };

/** On an order's page: the book's answer link, with copy and an off switch. Renders nothing if the order has no answer key. */
export function AnswerKeyLinkControl({ orderId }: { orderId: string }) {
  const [state, setState] = useState<KeyState | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void api.request<KeyState>(`/orders/${orderId}/seek-answer-key`).then((result) => {
      if (live && !api.isError(result)) setState(result.data);
    });
    return () => {
      live = false;
    };
  }, [orderId]);

  const setRevoked = useCallback(
    async (revoked: boolean) => {
      setBusy(true);
      setError(null);
      const result = await api.request<KeyState>(`/orders/${orderId}/seek-answer-key`, {
        method: "POST",
        body: JSON.stringify({ revoked }),
      });
      setBusy(false);
      if (api.isError(result)) setError(result.error.message);
      else setState(result.data);
    },
    [orderId],
  );

  async function copy() {
    if (!state) return;
    try {
      await navigator.clipboard.writeText(state.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy. Select the link and copy it by hand.");
    }
  }

  if (!state) return null;

  return (
    <section className="v2-panel mb-4 p-4 sm:p-5" aria-label="Answer link">
      <h2 className="text-base font-semibold">Answer link</h2>
      <p className="mt-1 text-sm text-v2-muted">
        The QR code on your book&apos;s front page opens this. Anyone with the link can see where everything is hiding.
      </p>
      {state.revoked ? (
        <p className="mt-3 text-sm">The answer link is off. The QR code shows a note instead of the answers.</p>
      ) : (
        <div className="mt-3 flex items-center gap-2">
          <input
            readOnly
            value={state.url}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="Answer link"
            className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          />
          <button type="button" onClick={() => void copy()} className="v2-btn-outline v2-btn-sm inline-flex items-center gap-1.5">
            {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void setRevoked(!state.revoked)}
        className="v2-btn-outline v2-btn-sm mt-3"
      >
        {state.revoked ? "Turn answer link back on" : "Turn off answer link"}
      </button>
      {error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null}
    </section>
  );
}
