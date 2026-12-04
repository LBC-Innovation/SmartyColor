"use client";

import { useRef, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  closestCenter,
  type DragEndEvent,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ChevronLeft,
  ChevronRight,
  FlipHorizontal2,
  GripVertical,
  LayoutGrid,
  Loader2,
  Plus,
  RectangleVertical,
  Trash2,
} from "lucide-react";
import type { BookBindingSpec } from "@/lib/print/bookBindings";
import type {
  BookWizardBlankPage,
  BookWizardNotePage,
  BookWizardSeekPage,
  BookWizardWordKeyPage,
  BookWizardPage,
  BookWizardPhotoPage,
} from "@/lib/print/bookWizardTypes";
import { BookLinedPageArt } from "@/components/v2/book-order/BookLinedPageArt";
import { BookNotePageArt } from "@/components/v2/book-order/BookNotePageArt";
import { BookSeekPageArt } from "@/components/v2/book-order/BookSeekPageArt";
import { BookPageImageFill } from "@/components/v2/book-order/BookPageImageFill";
import { effectiveOrientation, isBlankBack } from "@/lib/print/bookPagePlan";
import { cn } from "@/lib/cn";
import { ArrangeSheet, type ArrangeSession } from "@/components/v2/arrange/ArrangeSheet";
import { useArrangeLift, type ArrangeLiftInfo } from "@/components/v2/arrange/useArrangeLift";

type Props = {
  binding: BookBindingSpec;
  /** Every printed page in order, including blank and lined ones (and a gift note first, if there is one). */
  pages: BookWizardPage[];
  /** The new order of every page except the gift note, which always stays first. */
  onReorder: (pages: BookWizardPage[]) => void;
  onMirrorPhoto: (pageId: string) => void;
  onRemovePage: (pageId: string) => void;
  onInsertBlank: () => void;
  onInsertLined: () => void;
  /** Redraw a landscape page as a portrait page. Omit to hide the button. */
  onMakePortrait?: (pageId: string) => void;
  /** Pages with an AI job running on them, and what it is doing. */
  busy?: Record<string, string>;
  /** Shown on the portrait button, e.g. what it costs. */
  portraitHint?: string;
};

const ICON_BTN =
  "inline-flex h-9 w-9 items-center justify-center rounded-lg transition disabled:opacity-30 disabled:cursor-not-allowed";

type TileProps = {
  index: number;
  count: number;
  /** Index of the first page that can move (1 when a gift note holds page 1). */
  firstIndex?: number;
  onRemove?: () => void;
  onMove: (delta: -1 | 1) => void;
  onLift: (info: ArrangeLiftInfo) => void;
};

/** Pointer lifts from the whole tile or from its grip; the grip also keeps dnd-kit's keyboard reordering. */
function useTileLift(id: string, onLift: (info: ArrangeLiftInfo) => void) {
  const rootEl = useRef<HTMLElement | null>(null);
  const tile = useArrangeLift({ id, onLift });
  const handle = useArrangeLift({ id, onLift, fromHandle: true, getOriginEl: () => rootEl.current });
  const setRootEl = (el: HTMLElement | null) => {
    rootEl.current = el;
  };
  return { setRootEl, tile, handle };
}

const TILE_LIFT = "select-none [-webkit-touch-callout:none]";

function DragHandle({ index, listeners, attributes, lift }: {
  index: number;
  listeners: ReturnType<typeof useSortable>["listeners"];
  attributes: ReturnType<typeof useSortable>["attributes"];
  lift: ReturnType<typeof useArrangeLift>;
}) {
  return (
    <button
      type="button"
      className="absolute right-1 top-1 inline-flex h-9 w-9 cursor-grab touch-none items-center justify-center rounded-lg bg-white/85 text-v2-muted shadow-sm backdrop-blur active:cursor-grabbing"
      {...attributes}
      {...listeners}
      onPointerDown={(e) => {
        // The grip starts the lift itself; keep the tile's own handler out of it.
        e.stopPropagation();
        lift.onPointerDown(e);
      }}
      aria-label={`Drag page ${index + 1}`}
    >
      <GripVertical className="h-4 w-4" aria-hidden />
    </button>
  );
}

function PageNumber({ index }: { index: number }) {
  return (
    <span className="absolute left-1.5 top-1.5 rounded-md bg-slate-900/70 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-white">
      {index + 1}
    </span>
  );
}

function TileFooter({
  index,
  count,
  firstIndex = 0,
  onMove,
  onRemove,
  middle,
}: Omit<TileProps, "onLift"> & { middle?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between border-t border-gray-100 px-1 py-0.5">
      <button
        type="button"
        className={cn(ICON_BTN, "text-v2-navy hover:bg-v2-bg-subtle")}
        disabled={index <= firstIndex}
        onClick={() => onMove(-1)}
        aria-label={`Move page ${index + 1} earlier`}
      >
        <ChevronLeft className="h-4 w-4" aria-hidden />
      </button>
      {middle}
      {onRemove ? (
        <button
          type="button"
          className={cn(ICON_BTN, "text-red-600 hover:bg-red-50")}
          onClick={onRemove}
          aria-label={`Remove page ${index + 1} from book`}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
      <button
        type="button"
        className={cn(ICON_BTN, "text-v2-navy hover:bg-v2-bg-subtle")}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
        aria-label={`Move page ${index + 1} later`}
      >
        <ChevronRight className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

function SortablePhotoTile({
  page,
  binding,
  onMirror,
  onMakePortrait,
  portraitHint,
  busyLabel,
  ...tile
}: TileProps & {
  page: BookWizardPhotoPage;
  binding: BookBindingSpec;
  onMirror: () => void;
  onMakePortrait?: () => void;
  portraitHint?: string;
  busyLabel?: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: page.id,
  });
  const { onLift, ...footer } = tile;
  const lift = useTileLift(page.id, onLift);
  // Landscape sheets are turned to portrait automatically; only those can be flipped.
  const landscape = effectiveOrientation(page) !== binding.requiredOrientation;

  return (
    <div
      ref={(el) => {
        setNodeRef(el);
        lift.setRootEl(el);
      }}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "relative flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm",
        TILE_LIFT,
        isDragging && "opacity-40",
      )}
      onContextMenu={(e) => e.preventDefault()}
      {...lift.tile}
    >
      <div className="relative aspect-[8.5/11] w-full bg-v2-bg-subtle">
        <BookPageImageFill page={page} binding={binding} />
        <PageNumber index={tile.index} />
        <DragHandle index={tile.index} listeners={listeners} attributes={attributes} lift={lift.handle} />
        {landscape && onMakePortrait && !busyLabel ? (
          <button
            type="button"
            className="absolute inset-x-1.5 bottom-1.5 flex flex-col items-center rounded-md bg-amber-500/95 px-1.5 py-1 text-center text-[10px] font-semibold leading-tight text-white shadow-sm transition hover:bg-amber-600"
            onClick={onMakePortrait}
            title={portraitHint}
            aria-label={`Make page ${tile.index + 1} a portrait page`}
          >
            <span className="opacity-90">Landscape: rotated to fit</span>
            <span className="inline-flex items-center gap-1 underline underline-offset-2">
              <RectangleVertical className="h-3 w-3" aria-hidden />
              Make it portrait
            </span>
          </button>
        ) : landscape ? (
          <span className="absolute inset-x-1.5 bottom-1.5 rounded-md bg-amber-500/90 px-1.5 py-0.5 text-center text-[10px] font-semibold text-white">
            Landscape: rotated to portrait
          </span>
        ) : null}
        {busyLabel ? <BusyOverlay label={busyLabel} /> : null}
      </div>
      <TileFooter
        {...footer}
        onRemove={tile.onRemove}
        middle={
          landscape ? (
            <button
              type="button"
              className={cn(
                ICON_BTN,
                page.mirrored
                  ? "bg-v2-primary-light text-v2-link"
                  : "text-v2-link hover:bg-v2-primary-light",
              )}
              onClick={onMirror}
              aria-pressed={Boolean(page.mirrored)}
              aria-label={`Flip page ${tile.index + 1} horizontally`}
              title="Flip horizontally"
            >
              <FlipHorizontal2 className="h-4 w-4" aria-hidden />
            </button>
          ) : null
        }
      />
    </div>
  );
}

export function BusyOverlay({ label }: { label: string }) {
  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/80 px-3 text-center backdrop-blur-[1px]"
      role="status"
    >
      <Loader2 className="h-6 w-6 animate-spin text-v2-primary" aria-hidden />
      <span className="text-xs font-semibold text-v2-navy">{label}</span>
    </div>
  );
}

function BlankArt({ page }: { page: BookWizardBlankPage }) {
  if (page.variant === "lined") return <BookLinedPageArt />;
  return (
    <div className="flex h-full w-full items-center justify-center border border-dashed border-gray-300 bg-white">
      <span className="text-xs font-medium text-v2-muted">Blank</span>
    </div>
  );
}

/** The gift note: always page 1, changed only on the review step. */
function NoteTile({ page }: { page: BookWizardNotePage }) {
  return (
    <div className="relative flex flex-col overflow-hidden rounded-xl border border-v2-primary/40 bg-white shadow-sm">
      <div className="relative aspect-[8.5/11] w-full bg-white">
        <BookNotePageArt text={page.text} />
        <PageNumber index={0} />
        <span className="absolute inset-x-1.5 bottom-1.5 rounded-md bg-slate-700/80 px-1.5 py-0.5 text-center text-[10px] font-semibold text-white">
          Gift note
        </span>
      </div>
      <p className="flex h-10 items-center justify-center border-t border-gray-100 px-2 text-center text-[11px] text-v2-muted">
        Edit it on the review step
      </p>
    </div>
  );
}

/** A Seek & Find front page: fixed at the front, drawn by the server from the items hidden in the book. */
function SeekTile({ page, index }: { page: BookWizardSeekPage | BookWizardWordKeyPage; index: number }) {
  const key = page.kind === "wordKey";
  return (
    <div className="relative flex flex-col overflow-hidden rounded-xl border border-v2-primary/40 bg-white shadow-sm">
      <div className="relative aspect-[8.5/11] w-full bg-white">
        <BookSeekPageArt previewUrl={page.previewUrl} />
        <PageNumber index={index} />
        <span className="absolute inset-x-1.5 bottom-1.5 rounded-md bg-slate-700/80 px-1.5 py-0.5 text-center text-[10px] font-semibold text-white">
          {key ? "Answer key" : "Seek & Find"}
        </span>
      </div>
      <p className="flex h-10 items-center justify-center border-t border-gray-100 px-2 text-center text-[11px] text-v2-muted">
        {key ? "Answers to the word searches in your pages" : "Lists the items found in your pages"}
      </p>
    </div>
  );
}

function SortableBlankTile({ page, ...tile }: TileProps & { page: BookWizardBlankPage }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: page.id,
  });
  const { onLift, ...footer } = tile;
  const lift = useTileLift(page.id, onLift);
  const lined = page.variant === "lined";
  const caption = lined ? "Lined page" : page.auto ? "Blank (added to fill the book)" : "Blank page";

  return (
    <div
      ref={(el) => {
        setNodeRef(el);
        lift.setRootEl(el);
      }}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "relative flex flex-col overflow-hidden rounded-xl border bg-white shadow-sm",
        TILE_LIFT,
        page.auto ? "border-dashed border-gray-300" : "border-gray-200",
        isDragging && "opacity-40",
      )}
      onContextMenu={(e) => e.preventDefault()}
      {...lift.tile}
    >
      <div className="relative aspect-[8.5/11] w-full bg-white">
        <BlankArt page={page} />
        <PageNumber index={tile.index} />
        <DragHandle index={tile.index} listeners={listeners} attributes={attributes} lift={lift.handle} />
        {lined || page.auto ? (
          <span className="absolute inset-x-1.5 bottom-1.5 rounded-md bg-slate-700/80 px-1.5 py-0.5 text-center text-[10px] font-semibold text-white">
            {caption}
          </span>
        ) : null}
      </div>
      <TileFooter {...footer} />
    </div>
  );
}

export function BookPageThumbnailGrid({
  binding,
  pages,
  onReorder,
  onMirrorPhoto,
  onRemovePage,
  onInsertBlank,
  onInsertLined,
  onMakePortrait,
  busy,
  portraitHint,
}: Props) {
  const [session, setSession] = useState<ArrangeSession | null>(null);
  // A gift note and the Seek & Find front pages are fixed at the front; everything after them can be reordered.
  // With one-sided printing each of them is followed by its blank back, which stays put with it.
  const fixedCount = pages.findIndex((p) => p.kind !== "note" && p.kind !== "seek" && !isBlankBack(p));
  const offset = fixedCount < 0 ? pages.length : fixedCount;
  const fixed = pages.slice(0, offset);
  const movable = pages.slice(offset);
  const sortableIds = movable.map((p) => p.id);

  // Pointer reordering lives in the Arrange sheet; here only the grip's keyboard drags.
  const sensors = useSensors(useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  function onLift(info: ArrangeLiftInfo) {
    setSession({
      mode: "drag",
      activeId: info.id,
      pointerId: info.pointerId,
      pointerType: info.pointerType,
      x: info.x,
      y: info.y,
      originRect: info.originRect,
    });
  }

  function movePage(id: string, delta: -1 | 1) {
    const from = movable.findIndex((p) => p.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= movable.length) return;
    onReorder(arrayMove(movable, from, to));
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = movable.findIndex((p) => p.id === active.id);
    const newIndex = movable.findIndex((p) => p.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(arrayMove(movable, oldIndex, newIndex));
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="v2-btn-outline h-10 px-3" onClick={onInsertBlank}>
          <Plus className="h-4 w-4" aria-hidden />
          Insert blank page
        </button>
        <button type="button" className="v2-btn-outline h-10 px-3" onClick={onInsertLined}>
          <Plus className="h-4 w-4" aria-hidden />
          Insert lined page
        </button>
        {movable.length >= 2 ? (
          <button type="button" className="v2-btn-outline h-10 px-3" onClick={() => setSession({ mode: "browse" })}>
            <LayoutGrid className="h-4 w-4" aria-hidden />
            Arrange pages
          </button>
        ) : null}
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={sortableIds} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {fixed.map((page, i) =>
              page.kind === "note" ? (
                <NoteTile key={page.id} page={page} />
              ) : page.kind === "seek" ? (
                <SeekTile key={page.id} page={page} index={i} />
              ) : null, // a blank back of a fixed page is not shown
            )}
            {movable.map((page, i) => {
              const tile = {
                index: i + offset,
                count: pages.length,
                firstIndex: offset,
                onMove: (delta: -1 | 1) => movePage(page.id, delta),
                onLift,
              };
              if (page.kind === "note" || page.kind === "seek") return null;
              if (page.kind === "wordKey") return <SeekTile key={page.id} page={page} index={i + offset} />;
              if (page.kind === "photo") {
                return (
                  <SortablePhotoTile
                    key={page.id}
                    {...tile}
                    page={page}
                    binding={binding}
                    onMirror={() => onMirrorPhoto(page.id)}
                    onMakePortrait={onMakePortrait ? () => onMakePortrait(page.id) : undefined}
                    portraitHint={portraitHint}
                    busyLabel={busy?.[page.id]}
                    onRemove={() => onRemovePage(page.id)}
                  />
                );
              }
              return (
                <SortableBlankTile
                  key={page.id}
                  {...tile}
                  page={page}
                  // Padding is required by the binding; only pages the user added can go.
                  onRemove={page.auto ? undefined : () => onRemovePage(page.id)}
                />
              );
            })}
          </div>
        </SortableContext>
      </DndContext>
      <ArrangeSheet
        items={pages}
        getId={(p) => p.id}
        renderThumb={(p) => (
          <div className="relative h-full w-full bg-white">
            {p.kind === "photo" ? (
              <BookPageImageFill page={p} binding={binding} />
            ) : p.kind === "blank" ? (
              <BlankArt page={p} />
            ) : p.kind === "seek" || p.kind === "wordKey" ? (
              <BookSeekPageArt previewUrl={p.previewUrl} />
            ) : (
              <BookNotePageArt text={p.text} />
            )}
          </div>
        )}
        aspect={8.5 / 11}
        lockedLeading={offset}
        noun="page"
        session={session}
        // The note and front pages never move, so only the pages after them go back to the caller.
        onCommit={(next) => onReorder(next.filter((p) => !fixed.some((f) => f.id === p.id)))}
        onClose={() => setSession(null)}
      />
    </div>
  );
}
