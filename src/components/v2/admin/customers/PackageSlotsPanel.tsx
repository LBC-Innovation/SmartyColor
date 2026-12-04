"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { ChevronRight, History, Loader2, SlidersHorizontal } from "lucide-react";
import * as api from "@/lib/api/client";
import {
  describeSlotEvent,
  previewSlotAction,
  type AdminAlbumPrepaid,
  type PackageSlotAction,
  type PackageSlotEvent,
} from "@/lib/admin/userAlbums";
import { count, fullDateTime, relativeTime } from "@/components/v2/admin/format";
import { cn } from "@/lib/cn";

const ACTIONS: Array<{ id: PackageSlotAction; label: string; help: string }> = [
  {
    id: "give_back",
    label: "Give back used slots",
    help: "Frees slots held by deleted pages, so the customer can make that many new pages. A later cancel refunds more.",
  },
  {
    id: "take_away",
    label: "Mark slots used",
    help: "Uses up unused slots, for example to undo a give-back. A later cancel refunds less.",
  },
  {
    id: "add_slots",
    label: "Add slots to the book",
    help: "Grows the book: the package then pays to print these pages too.",
  },
  {
    id: "remove_slots",
    label: "Remove unused slots",
    help: "Shrinks the book by slots nobody has used.",
  },
  {
    id: "recount",
    label: "Recount used slots",
    help: "Sets used slots to the pages in the book now, giving back every slot held by a deleted page.",
  },
];

function signed(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

/** Slots in the book, used and remaining, with the admin controls and the slot history. */
export function PackageSlotsPanel({
  prepaid,
  canEdit,
  onChanged,
}: {
  prepaid: AdminAlbumPrepaid;
  /** The admin may adjust slots, and the book is still open (active, not ordered). */
  canEdit: boolean;
  onChanged: () => Promise<void>;
}) {
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  // Bumped after an adjustment so an open history reloads.
  const [historyKey, setHistoryKey] = useState(0);

  async function changed() {
    setHistoryKey((k) => k + 1);
    await onChanged();
  }

  return (
    <div className="mt-3 border-t border-v2-primary-light pt-3">
      <dl className="grid grid-cols-3 gap-x-4 gap-y-1 sm:max-w-md">
        <div>
          <dt className="text-v2-muted">Slots in book</dt>
          <dd className="text-lg font-semibold text-v2-ink">{count(prepaid.includedPages)}</dd>
        </div>
        <div>
          <dt className="text-v2-muted">Used</dt>
          <dd className="text-lg font-semibold text-v2-ink">{count(prepaid.pagesUsed)}</dd>
        </div>
        <div>
          <dt className="text-v2-muted">Remaining</dt>
          <dd className={cn("text-lg font-semibold", prepaid.slotsRemaining === 0 ? "text-amber-800" : "text-v2-ink")}>
            {count(prepaid.slotsRemaining)}
          </dd>
        </div>
      </dl>
      <p className="mt-1 text-v2-muted">
        {count(prepaid.includedNow)} {prepaid.includedNow === 1 ? "page is" : "pages are"} in the book now
        {prepaid.heldByDeleted > 0 ? (
          <span className="text-amber-800">
            {" "}
            · {count(prepaid.heldByDeleted)} used {prepaid.heldByDeleted === 1 ? "slot is" : "slots are"} held by
            deleted pages
          </span>
        ) : null}
      </p>

      <div className="mt-2 flex flex-wrap gap-2">
        {canEdit ? (
          <button
            type="button"
            className="v2-btn-sm inline-flex items-center gap-1.5"
            aria-expanded={adjustOpen}
            onClick={() => setAdjustOpen((o) => !o)}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
            Adjust slots
          </button>
        ) : null}
        <button
          type="button"
          className="v2-btn-sm inline-flex items-center gap-1.5"
          aria-expanded={historyOpen}
          onClick={() => setHistoryOpen((o) => !o)}
        >
          <History className="h-3.5 w-3.5" aria-hidden />
          Slot history
          <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", historyOpen && "rotate-90")} aria-hidden />
        </button>
      </div>

      {canEdit && adjustOpen ? (
        <AdjustSlotsForm
          prepaid={prepaid}
          onDone={async () => {
            setAdjustOpen(false);
            setHistoryOpen(true);
            await changed();
          }}
        />
      ) : null}
      {historyOpen ? <SlotHistory key={historyKey} codeId={prepaid.codeId} /> : null}
    </div>
  );
}

function AdjustSlotsForm({ prepaid, onDone }: { prepaid: AdminAlbumPrepaid; onDone: () => Promise<void> }) {
  const formId = useId();
  const [action, setAction] = useState<PackageSlotAction>(prepaid.heldByDeleted > 0 ? "give_back" : "add_slots");
  const [amount, setAmount] = useState("1");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const n = Number.parseInt(amount, 10);
  const preview = previewSlotAction(prepaid, action, n);
  const meta = ACTIONS.find((a) => a.id === action)!;
  const canSubmit = !busy && preview !== null && reason.trim().length > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    const r = await api.adminAdjustPackageSlots(prepaid.codeId, {
      action,
      amount: action === "recount" ? null : n,
      reason: reason.trim(),
    });
    setBusy(false);
    if (api.isError(r)) {
      setError(r.error.message);
      return;
    }
    await onDone();
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-2 rounded-lg border border-gray-200 bg-white p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_6rem]">
        <label className="block" htmlFor={`${formId}-action`}>
          <span className="text-v2-muted">Change</span>
          <select
            id={`${formId}-action`}
            className="v2-input mt-0.5"
            value={action}
            onChange={(e) => setAction(e.target.value as PackageSlotAction)}
          >
            {ACTIONS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
        {action !== "recount" ? (
          <label className="block" htmlFor={`${formId}-amount`}>
            <span className="text-v2-muted">How many</span>
            <input
              id={`${formId}-amount`}
              className="v2-input mt-0.5"
              type="number"
              min={1}
              max={50}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
        ) : null}
      </div>
      <p className="text-v2-muted">{meta.help}</p>
      <label className="block" htmlFor={`${formId}-reason`}>
        <span className="text-v2-muted">Reason (saved in the slot history)</span>
        <textarea
          id={`${formId}-reason`}
          className="v2-input mt-0.5 min-h-16"
          maxLength={500}
          value={reason}
          placeholder="e.g. Customer deleted finished pages during the image service outage"
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <p className={preview ? "text-v2-ink" : "text-amber-800"} role="status">
        {preview
          ? `Remaining ${count(prepaid.slotsRemaining)} → ${count(preview.remaining)} · used ${count(prepaid.pagesUsed)} → ${count(preview.pagesUsed)} · slots in book ${count(prepaid.includedPages)} → ${count(preview.includedPages)}`
          : notAllowedReason(prepaid, action)}
      </p>
      {error ? (
        <p className="text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="v2-btn-sm v2-btn-sm-primary inline-flex items-center gap-1.5" disabled={!canSubmit}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
        Save change
      </button>
    </form>
  );
}

function notAllowedReason(p: AdminAlbumPrepaid, action: PackageSlotAction): string {
  switch (action) {
    case "give_back":
      return p.heldByDeleted > 0
        ? `At most ${count(p.heldByDeleted)} can be given back: that's how many used slots deleted pages hold.`
        : "No used slots are held by deleted pages, so there's nothing to give back.";
    case "take_away":
      return `Only ${count(p.slotsRemaining)} ${p.slotsRemaining === 1 ? "slot is" : "slots are"} unused.`;
    case "add_slots":
      return `This binding holds at most ${count(p.maxIncluded)} pages.`;
    case "remove_slots":
      return `Only ${count(Math.max(p.includedPages - Math.max(p.pagesUsed, p.includedNow, 1), 0))} unused slots can be removed.`;
    case "recount":
      return "Nothing to recount: used slots already match the pages in the book.";
  }
}

function SlotHistory({ codeId }: { codeId: string }) {
  const [events, setEvents] = useState<PackageSlotEvent[] | null>(null);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (before: string | null) => {
      setLoading(true);
      const r = await api.adminPackageSlotEvents(codeId, before);
      setLoading(false);
      if (api.isError(r)) {
        setError(r.error.message);
        return;
      }
      setError(null);
      setEvents((prev) => (before && prev ? [...prev, ...r.data.events] : r.data.events));
      setNextBefore(r.data.nextBefore);
    },
    [codeId],
  );

  useEffect(() => {
    // Loads the first page when the history opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(null);
  }, [load]);

  if (error) {
    return (
      <p className="mt-2 text-red-700" role="alert">
        Couldn&apos;t load the slot history: {error}
      </p>
    );
  }
  if (!events) {
    return (
      <p className="mt-2 flex items-center gap-2 text-v2-muted">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading slot history…
      </p>
    );
  }
  if (events.length === 0) return <p className="mt-2 text-v2-muted">No slot history yet.</p>;

  return (
    <div className="mt-2 overflow-x-auto rounded-lg border border-gray-200 bg-white">
      <table className="w-full min-w-[34rem] text-left">
        <thead className="text-v2-muted">
          <tr className="border-b border-gray-200">
            <th className="px-3 py-1.5 font-medium">When</th>
            <th className="px-3 py-1.5 font-medium">What happened</th>
            <th className="px-3 py-1.5 font-medium">Change</th>
            <th className="px-3 py-1.5 font-medium">Used after</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id} className="border-b border-gray-100 align-top last:border-0">
              <td className="whitespace-nowrap px-3 py-1.5 text-v2-muted" title={fullDateTime(e.occurredAt)}>
                {relativeTime(e.occurredAt)}
              </td>
              <td className="px-3 py-1.5 text-v2-ink">
                {describeSlotEvent(e)}
                {e.actorName ? <span className="text-v2-muted"> · {e.actorName}</span> : null}
                {e.reason ? <span className="block text-v2-muted">“{e.reason}”</span> : null}
                {e.backfill ? <span className="block text-v2-muted">From before the history began</span> : null}
              </td>
              <td className="whitespace-nowrap px-3 py-1.5 text-v2-ink">
                {e.usedDelta !== 0 ? `${signed(e.usedDelta)} used` : null}
                {e.usedDelta !== 0 && e.includedDelta !== 0 ? " · " : null}
                {e.includedDelta !== 0 ? `${signed(e.includedDelta)} in book` : null}
                {e.usedDelta === 0 && e.includedDelta === 0 ? <span className="text-v2-muted">none</span> : null}
              </td>
              <td className="whitespace-nowrap px-3 py-1.5 text-v2-ink">
                {e.usedAfter != null && e.includedAfter != null ? `${count(e.usedAfter)} of ${count(e.includedAfter)}` : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {nextBefore ? (
        <div className="border-t border-gray-100 px-3 py-1.5">
          <button type="button" className="v2-btn-sm" disabled={loading} onClick={() => void load(nextBefore)}>
            {loading ? "Loading…" : "Show older"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
