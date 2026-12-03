"use client";

import { useId, useState, type FormEvent } from "react";
import { LifeBuoy, Loader2, Send } from "lucide-react";
import { V2Modal, V2ModalActions, V2ModalBody } from "@/components/v2/ui/V2Modal";
import { useAuth } from "@/context/AuthContext";
import * as api from "@/lib/api/client";

const MAX_MESSAGE = 5000;

const FIELD =
  "mt-2 w-full rounded-2xl border-2 border-gray-200 px-4 py-3 text-base text-v2-ink transition focus:border-v2-primary focus:outline-none focus:ring-4 focus:ring-v2-primary/15 disabled:opacity-60";

/** Where the customer was and how their browser is set up, for whoever picks up the request. */
function clientContext() {
  const now = new Date();
  return {
    pageUrl: window.location.href,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    locale: navigator.language,
    localTime: now.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }),
    screen: `${window.screen.width}×${window.screen.height} (window ${window.innerWidth}×${window.innerHeight})`,
  };
}

/** The animated "sent" state: a check that pops in with its ring drawn round, then the thanks. */
function SentThanks({ email }: { email: string | null }) {
  return (
    <div className="flex flex-col items-center px-2 py-6 text-center" role="status" aria-live="polite">
      <span className="relative flex h-24 w-24 items-center justify-center">
        <span className="v2-help-sent-halo absolute inset-0 rounded-full bg-emerald-400" aria-hidden />
        <svg viewBox="0 0 96 96" className="v2-help-sent-pop relative h-24 w-24" aria-hidden>
          <circle cx="48" cy="48" r="44" fill="#ecfdf5" />
          <circle
            cx="48"
            cy="48"
            r="44"
            fill="none"
            stroke="#10b981"
            strokeWidth="5"
            strokeLinecap="round"
            pathLength={1}
            className="v2-help-sent-ring"
            transform="rotate(-90 48 48)"
          />
          <path
            d="M30 49 l12 12 l24 -26"
            fill="none"
            stroke="#059669"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            className="v2-help-sent-ring"
            style={{ animationDelay: "450ms" }}
          />
        </svg>
      </span>
      <h3 className="v2-help-sent-rise v2-brand-title mt-5 text-2xl tracking-tight text-v2-ink" style={{ animationDelay: "500ms" }}>
        Message sent
      </h3>
      <p
        className="v2-help-sent-rise mt-2 max-w-sm text-base leading-relaxed text-v2-ink"
        style={{ animationDelay: "650ms" }}
      >
        Thanks for submitting, we&apos;ll respond to your account email address ASAP.
      </p>
      {email ? (
        <p className="v2-help-sent-rise mt-2 text-sm text-v2-muted" style={{ animationDelay: "750ms" }}>
          We&apos;ll write to <span className="font-semibold break-words text-v2-ink">{email}</span>
        </p>
      ) : null}
    </div>
  );
}

/**
 * "Contact for help": the customer's name and a description of the problem, emailed to the support
 * inbox with their account details. Ends on an animated thank-you.
 */
export function V2ContactHelpModal({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const [name, setName] = useState(() => user?.displayName?.trim() ?? "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  const messageId = useId();
  const canSend = name.trim().length > 0 && message.trim().length > 0 && !busy;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSend) return;
    setBusy(true);
    setError(null);
    const res = await api.sendSupportRequest({ name: name.trim(), message: message.trim(), client: clientContext() });
    setBusy(false);
    if (api.isError(res)) {
      setError(res.error.message);
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <V2Modal onClose={onClose} maxWidthClass="max-w-md" tone="success" ariaLabel="Message sent">
        <V2ModalBody>
          <SentThanks email={user?.email ?? null} />
        </V2ModalBody>
        <V2ModalActions>
          <button type="button" onClick={onClose} className="v2-modal-btn v2-modal-btn--primary">
            Done
          </button>
        </V2ModalActions>
      </V2Modal>
    );
  }

  return (
    <V2Modal
      onClose={() => !busy && onClose()}
      maxWidthClass="max-w-lg"
      icon={<LifeBuoy />}
      title="Contact for help"
      description="Tell us what's going on and our support team will get back to you."
    >
      <form onSubmit={(e) => void submit(e)}>
        <V2ModalBody className="space-y-4">
          <div>
            <label htmlFor={nameId} className="text-base font-semibold text-v2-ink">
              Your name
            </label>
            <input
              id={nameId}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              autoComplete="name"
              disabled={busy}
              required
              className={FIELD}
            />
          </div>
          <div>
            <label htmlFor={messageId} className="text-base font-semibold text-v2-ink">
              How can we help?
            </label>
            <textarea
              id={messageId}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={MAX_MESSAGE}
              rows={6}
              disabled={busy}
              required
              autoFocus
              placeholder="Describe the issue: what you were trying to do, what happened, and the album or order it's about."
              className={`${FIELD} resize-y`}
            />
            <p className="mt-1.5 text-sm text-v2-muted">
              We include your account email and order details so we can look into it faster.
            </p>
          </div>
          {error ? (
            <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-base text-rose-800">
              {error}
            </p>
          ) : null}
        </V2ModalBody>
        <V2ModalActions>
          <button type="button" disabled={busy} onClick={onClose} className="v2-modal-btn v2-modal-btn--secondary">
            Cancel
          </button>
          <button type="submit" disabled={!canSend} className="v2-modal-btn v2-modal-btn--primary">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Send className="h-5 w-5" aria-hidden />}
            Send
          </button>
        </V2ModalActions>
      </form>
    </V2Modal>
  );
}
