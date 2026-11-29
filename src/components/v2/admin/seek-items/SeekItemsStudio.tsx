"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCheck, Loader2, Plus, Puzzle, Wand2 } from "lucide-react";
import { isError } from "@/lib/api/client";
import { EmptyState, ErrorPanel, PageHeader, PageLoading, RefreshButton, SearchInput, SegmentedControl } from "@/components/v2/admin/ui";
import {
  addSeedSeekItems,
  approveSeekItems,
  drawSeekItem,
  listSeekItems,
  patchSeekItem,
} from "@/components/v2/admin/seek-items/api";
import { SeekItemCard } from "@/components/v2/admin/seek-items/SeekItemCard";
import type { AdminSeekItem, SeekItemPatch } from "@/components/v2/admin/seek-items/types";

type Filter = "all" | "draft" | "needs-image" | "approved" | "retired";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "needs-image", label: "Needs a drawing" },
  { id: "draft", label: "To review" },
  { id: "approved", label: "Approved" },
  { id: "retired", label: "Retired" },
];

/** Drawn and not approved yet: the items "Approve selected" can take. */
function canApprove(item: AdminSeekItem): boolean {
  return item.hasImage && item.status !== "approved";
}

function matches(item: AdminSeekItem, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "needs-image") return item.status === "draft" && !item.hasImage;
  if (filter === "draft") return item.status === "draft" && item.hasImage;
  return item.status === filter;
}

export function SeekItemsStudio() {
  const [items, setItems] = useState<AdminSeekItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);
  /** Item ids with a request in flight (drawing or saving). */
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [batch, setBatch] = useState<{ done: number; total: number; failed: number } | null>(null);
  const stopBatch = useRef(false);
  /** Ticked items for "Approve selected". */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [approving, setApproving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await listSeekItems();
    setLoading(false);
    if (isError(result)) setError(result.error.message);
    else {
      setError(null);
      setItems(result.data);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
  }, [load]);

  const replace = useCallback((next: AdminSeekItem) => {
    setItems((current) => current?.map((item) => (item.id === next.id ? next : item)) ?? current);
  }, []);

  const mark = useCallback((id: string, on: boolean) => {
    setBusy((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  /** Draws one item. Returns whether it worked. */
  const draw = useCallback(
    async (id: string): Promise<boolean> => {
      mark(id, true);
      const result = await drawSeekItem(id);
      mark(id, false);
      if (isError(result)) {
        setNotice(`Could not draw that item: ${result.error.message}`);
        return false;
      }
      replace(result.data);
      return true;
    },
    [mark, replace],
  );

  const save = useCallback(
    async (id: string, patch: SeekItemPatch) => {
      mark(id, true);
      const result = await patchSeekItem(id, patch);
      mark(id, false);
      if (isError(result)) {
        setNotice(result.error.message);
        return false;
      }
      replace(result.data);
      return true;
    },
    [mark, replace],
  );

  const addSeeds = async () => {
    setSeeding(true);
    const result = await addSeedSeekItems();
    setSeeding(false);
    if (isError(result)) {
      setNotice(result.error.message);
      return;
    }
    setNotice(
      result.data.added > 0
        ? `Added ${result.data.added} new items as drafts.`
        : "Every starting item is already in the library.",
    );
    await load();
  };

  const missing = useMemo(() => (items ?? []).filter((item) => item.status === "draft" && !item.hasImage), [items]);

  const drawAll = async () => {
    const queue = missing.map((item) => item.id);
    if (queue.length === 0) return;
    stopBatch.current = false;
    setBatch({ done: 0, total: queue.length, failed: 0 });
    let done = 0;
    let failed = 0;
    for (const id of queue) {
      if (stopBatch.current) break;
      const ok = await draw(id);
      done += 1;
      if (!ok) failed += 1;
      setBatch({ done, total: queue.length, failed });
    }
    setNotice(
      stopBatch.current
        ? `Stopped after ${done} of ${queue.length}.`
        : failed > 0
          ? `Drew ${done - failed} of ${queue.length}. ${failed} failed; use Draw on those to try again.`
          : `Drew all ${queue.length}.`,
    );
    setBatch(null);
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? []).filter(
      (item) =>
        matches(item, filter) &&
        (!q || item.name.toLowerCase().includes(q) || item.tags.some((tag) => tag.includes(q))),
    );
  }, [items, filter, query]);

  // Ticks only count while the item can still be approved and is on screen.
  const approvableShown = useMemo(() => shown.filter(canApprove), [shown]);
  const selectedIds = useMemo(
    () => approvableShown.filter((item) => selected.has(item.id)).map((item) => item.id),
    [approvableShown, selected],
  );
  const allShownSelected = approvableShown.length > 0 && selectedIds.length === approvableShown.length;

  const select = useCallback((id: string, on: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const toggleAllShown = () => {
    setSelected(allShownSelected ? new Set() : new Set(approvableShown.map((item) => item.id)));
  };

  const approveSelected = async () => {
    const ids = selectedIds;
    if (ids.length === 0) return;
    setApproving(true);
    ids.forEach((id) => mark(id, true));
    const result = await approveSeekItems(ids);
    ids.forEach((id) => mark(id, false));
    setApproving(false);
    if (isError(result)) {
      setNotice(`Could not approve the items: ${result.error.message}`);
      return;
    }
    const { approved, skipped } = result.data;
    setSelected(new Set());
    setNotice(
      `Approved ${approved.length} item${approved.length === 1 ? "" : "s"}.` +
        (skipped > 0 ? ` ${skipped} skipped (no drawing yet or already approved).` : ""),
    );
    await load();
  };

  const counts = useMemo(() => {
    const list = items ?? [];
    return {
      approved: list.filter((i) => i.status === "approved").length,
      review: list.filter((i) => i.status === "draft" && i.hasImage).length,
      missing: missing.length,
    };
  }, [items, missing]);

  if (items == null && !error) return <PageLoading label="Loading items" />;

  return (
    <div>
      <PageHeader
        title="Seek & Find items"
        description="The shared library of small objects hidden in Seek & Find coloring pages. Each item has one reference drawing; only approved items are used in books."
        actions={
          <>
            <RefreshButton onClick={() => void load()} loading={loading} />
            <button type="button" className="v2-btn-sm" onClick={() => void addSeeds()} disabled={seeding}>
              {seeding ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
              Add seed items
            </button>
            {batch ? (
              <button type="button" className="v2-btn-sm" onClick={() => (stopBatch.current = true)}>
                Stop
              </button>
            ) : (
              <button type="button" className="v2-btn-sm v2-btn-sm-primary" onClick={() => void drawAll()} disabled={missing.length === 0}>
                <Wand2 className="h-4 w-4" aria-hidden />
                Draw all missing ({missing.length})
              </button>
            )}
          </>
        }
      />

      {error ? <ErrorPanel>{error}</ErrorPanel> : null}

      {batch ? (
        <div className="mb-4 rounded-xl border border-v2-border bg-white p-4" role="status">
          <p className="text-sm font-semibold text-v2-ink">
            Drawing {Math.min(batch.done + 1, batch.total)} of {batch.total}
            {batch.failed > 0 ? ` (${batch.failed} failed)` : ""}
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-v2-bg-subtle">
            <div className="h-full bg-v2-primary transition-all" style={{ width: `${(batch.done / batch.total) * 100}%` }} />
          </div>
          <p className="mt-2 text-xs text-v2-muted">Each drawing takes about half a minute. Keep this page open.</p>
        </div>
      ) : null}

      {notice ? (
        <p className="mb-4 rounded-lg bg-v2-bg-subtle px-3 py-2 text-sm text-v2-ink" role="status">
          {notice}
        </p>
      ) : null}

      <p className="mb-4 text-sm text-v2-muted">
        {counts.approved} approved · {counts.review} drawn and waiting for review · {counts.missing} still need a drawing
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SegmentedControl ariaLabel="Show items" options={FILTERS} value={filter} onChange={setFilter} />
        <SearchInput label="Search items" value={query} onChange={setQuery} placeholder="Search name or tag" />
      </div>

      {approvableShown.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-v2-border bg-white px-3 py-2">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-v2-ink">
            <input
              type="checkbox"
              className="h-5 w-5 cursor-pointer rounded border-v2-border accent-v2-primary"
              checked={allShownSelected}
              onChange={toggleAllShown}
              disabled={approving || batch !== null}
            />
            Select all drawn ({approvableShown.length})
          </label>
          <span className="text-sm text-v2-muted">{selectedIds.length} selected</span>
          <button
            type="button"
            className="v2-btn-sm v2-btn-sm-primary ml-auto"
            onClick={() => void approveSelected()}
            disabled={selectedIds.length === 0 || approving || batch !== null}
          >
            {approving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CheckCheck className="h-4 w-4" aria-hidden />}
            Approve selected{selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
          </button>
        </div>
      ) : null}

      {shown.length === 0 ? (
        <EmptyState icon={Puzzle} title={items?.length ? "No items match" : "No items yet"}>
          {items?.length ? "Try another filter." : "Use Add seed items to start the library with the standard list."}
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {shown.map((item) => (
            <SeekItemCard
              key={item.id}
              item={item}
              busy={busy.has(item.id)}
              onDraw={draw}
              onSave={save}
              selected={selected.has(item.id)}
              onSelect={canApprove(item) ? select : undefined}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
