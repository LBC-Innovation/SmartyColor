"use client";

import { useState } from "react";
import { Check, Loader2, Pencil, RotateCcw, Wand2, X } from "lucide-react";
import { StatusPill } from "@/components/v2/admin/ui";
import type { Tone } from "@/components/v2/admin/format";
import type { AdminSeekItem, SeekItemPatch } from "@/components/v2/admin/seek-items/types";
import type { SeekItemStatus } from "@/lib/seek/types";

const STATUS_LABEL: Record<SeekItemStatus, string> = {
  draft: "Draft",
  approved: "Approved",
  retired: "Retired",
};

const STATUS_TONE: Record<SeekItemStatus, Tone> = {
  draft: "info",
  approved: "good",
  retired: "neutral",
};

function parseTags(text: string): string[] {
  return text
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

export function SeekItemCard({
  item,
  busy,
  onDraw,
  onSave,
  selected = false,
  onSelect,
}: {
  item: AdminSeekItem;
  busy: boolean;
  /** Ticked for "Approve selected". */
  selected?: boolean;
  /** Given only for items that can be approved (drawn, not approved yet). */
  onSelect?: (id: string, on: boolean) => void;
  onDraw: (id: string) => Promise<boolean>;
  onSave: (id: string, patch: SeekItemPatch) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [tags, setTags] = useState(item.tags.join(", "));

  const startEdit = () => {
    setName(item.name);
    setTags(item.tags.join(", "));
    setEditing(true);
  };

  const saveEdit = async () => {
    if (await onSave(item.id, { name, tags: parseTags(tags) })) setEditing(false);
  };

  return (
    <li
      className={`flex min-w-0 flex-col overflow-hidden rounded-xl border bg-white ${
        selected ? "border-v2-primary ring-2 ring-v2-primary/40" : "border-v2-border"
      }`}
    >
      <div className="relative aspect-square bg-white">
        {onSelect ? (
          <label className="absolute left-1 top-1 z-10 flex h-11 w-11 cursor-pointer items-center justify-center">
            <span className="sr-only">Select {item.name}</span>
            <input
              type="checkbox"
              className="h-5 w-5 cursor-pointer rounded border-v2-border accent-v2-primary"
              checked={selected}
              disabled={busy}
              onChange={(e) => onSelect(item.id, e.target.checked)}
            />
          </label>
        ) : null}
        {item.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
          <img src={item.imageUrl} alt={item.name} className="h-full w-full object-contain" loading="lazy" />
        ) : (
          <div className="flex h-full items-center justify-center px-3 text-center text-sm text-v2-muted">No drawing yet</div>
        )}
        {busy ? (
          <div className="absolute inset-0 flex items-center justify-center bg-white/70" role="status" aria-label="Working">
            <Loader2 className="h-6 w-6 animate-spin text-v2-primary" aria-hidden />
          </div>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2 border-t border-v2-border p-3">
        {editing ? (
          <div className="flex flex-col gap-2">
            <label className="sr-only" htmlFor={`name-${item.id}`}>
              Name
            </label>
            <input id={`name-${item.id}`} className="v2-input h-9 py-0 text-sm" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            <label className="sr-only" htmlFor={`tags-${item.id}`}>
              Tags, separated by commas
            </label>
            <input
              id={`tags-${item.id}`}
              className="v2-input h-9 py-0 text-sm"
              value={tags}
              placeholder="animals, ocean"
              onChange={(e) => setTags(e.target.value)}
            />
            <div className="flex gap-2">
              <button type="button" className="v2-btn-sm v2-btn-sm-primary" onClick={() => void saveEdit()} disabled={busy || name.trim().length < 2}>
                Save
              </button>
              <button type="button" className="v2-btn-sm" onClick={() => setEditing(false)} disabled={busy}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-semibold text-v2-ink" title={item.name}>
                {item.name}
              </p>
              <StatusPill tone={STATUS_TONE[item.status]}>{STATUS_LABEL[item.status]}</StatusPill>
            </div>
            <p className="min-h-4 truncate text-xs text-v2-muted" title={item.tags.join(", ")}>
              {item.tags.length ? item.tags.join(", ") : "No tags"}
            </p>
            <div className="mt-auto flex flex-wrap gap-1.5">
              <button type="button" className="v2-btn-sm" onClick={() => void onDraw(item.id)} disabled={busy}>
                {item.hasImage ? <RotateCcw className="h-3.5 w-3.5" aria-hidden /> : <Wand2 className="h-3.5 w-3.5" aria-hidden />}
                {item.hasImage ? "Redraw" : "Draw"}
              </button>
              {item.status !== "approved" && item.hasImage ? (
                <button type="button" className="v2-btn-sm v2-btn-sm-primary" onClick={() => void onSave(item.id, { status: "approved" })} disabled={busy}>
                  <Check className="h-3.5 w-3.5" aria-hidden />
                  Approve
                </button>
              ) : null}
              {item.status === "approved" ? (
                <button type="button" className="v2-btn-sm" onClick={() => void onSave(item.id, { status: "retired" })} disabled={busy}>
                  <X className="h-3.5 w-3.5" aria-hidden />
                  Retire
                </button>
              ) : null}
              {item.status === "retired" ? (
                <button type="button" className="v2-btn-sm" onClick={() => void onSave(item.id, { status: "draft" })} disabled={busy}>
                  Back to draft
                </button>
              ) : null}
              <button type="button" className="v2-btn-sm" onClick={startEdit} disabled={busy} aria-label={`Edit ${item.name}`}>
                <Pencil className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          </>
        )}
      </div>
    </li>
  );
}
