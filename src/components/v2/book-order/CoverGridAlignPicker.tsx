"use client";

import { useMemo, useState } from "react";
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  CopyCheck,
  RotateCcw,
} from "lucide-react";
import type { CoverPicture } from "@/components/v2/book-order/useCoverSources";
import {
  COVER_FRONT_HEIGHT_IN,
  COVER_FRONT_WIDTH_IN,
  DEFAULT_GRID_ALIGN,
  coverGridAlignOf,
  coverGridCells,
  withGridAlign,
  type BookCoverDesign,
  type CoverGridAlign,
  type CoverGridAlignStop,
} from "@/lib/print/bookCover";
import { cn } from "@/lib/cn";

type Props = {
  design: BookCoverDesign;
  onChange: (next: BookCoverDesign) => void;
  /** The grid's pictures, in the order they tile the cover. */
  pictures: CoverPicture[];
  selectedId: string | null;
  onSelect: (pageId: string) => void;
};

type Option = { stop: CoverGridAlignStop; label: string; Icon: typeof AlignVerticalJustifyStart };

const VERTICAL: Option[] = [
  { stop: 0, label: "Top", Icon: AlignVerticalJustifyStart },
  { stop: 0.5, label: "Middle", Icon: AlignVerticalJustifyCenter },
  { stop: 1, label: "Bottom", Icon: AlignVerticalJustifyEnd },
];
const HORIZONTAL: Option[] = [
  { stop: 0, label: "Left", Icon: AlignHorizontalJustifyStart },
  { stop: 0.5, label: "Center", Icon: AlignHorizontalJustifyCenter },
  { stop: 1, label: "Right", Icon: AlignHorizontalJustifyEnd },
];

/** A photo and its tile differ in shape by less than this share, so nothing is cropped worth moving. */
const FITS_TOLERANCE = 0.02;

const objectPosition = (a: CoverGridAlign) => `${a.x * 100}% ${a.y * 100}%`;
const isCentred = (a: CoverGridAlign) => a.x === DEFAULT_GRID_ALIGN.x && a.y === DEFAULT_GRID_ALIGN.y;

/** A photo cropped to its tile's shape, shown exactly as the alignment places it. */
function TileImage({ src, align, onAspect }: { src: string; align: CoverGridAlign; onAspect?: (aspect: number) => void }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      className="h-full w-full object-cover transition-[object-position] duration-300 ease-out"
      style={{ objectPosition: objectPosition(align) }}
      onLoad={(e) => onAspect?.(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
    />
  );
}

function AxisGroup({
  label,
  options,
  value,
  disabledNote,
  onPick,
}: {
  label: string;
  options: Option[];
  value: CoverGridAlignStop;
  /** Set when this photo already fits its tile on this axis, so moving it changes nothing. */
  disabledNote: string | null;
  onPick: (stop: CoverGridAlignStop) => void;
}) {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-v2-ink">{label}</p>
      <div
        className={cn("grid grid-cols-3 gap-1 rounded-xl bg-v2-bg-subtle p-1", disabledNote && "opacity-50")}
        role="radiogroup"
        aria-label={label}
      >
        {options.map(({ stop, label: optionLabel, Icon }) => {
          const on = value === stop;
          return (
            <button
              key={optionLabel}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabledNote != null}
              onClick={() => onPick(stop)}
              className={cn(
                "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-semibold transition",
                on ? "bg-white text-v2-link shadow-sm ring-1 ring-v2-primary" : "text-v2-navy hover:bg-white/70",
                "disabled:cursor-not-allowed",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {optionLabel}
            </button>
          );
        })}
      </div>
      {disabledNote ? <p className="mt-1 text-[11px] text-v2-muted">{disabledNote}</p> : null}
    </div>
  );
}

/**
 * Photo grid alignment: pick a photo, then pick which edge (or the middle) of it
 * stays in view, once up and down and once side to side.
 */
export function CoverGridAlignPicker({ design, onChange, pictures, selectedId, onSelect }: Props) {
  const [aspects, setAspects] = useState<Record<string, number>>({});
  const cells = useMemo(() => coverGridCells(pictures.length, COVER_FRONT_WIDTH_IN, COVER_FRONT_HEIGHT_IN), [pictures.length]);
  const index = Math.max(0, pictures.findIndex((p) => p.pageId === selectedId));
  const selected = pictures[index];
  if (!selected) return null;

  const cell = cells[index];
  const cellAspect = cell.width / cell.height;
  const align = coverGridAlignOf(design, selected.pageId);
  const photoAspect = aspects[selected.pageId];
  // Which way the photo spills past its tile: only that axis has anything to move.
  const spill = photoAspect == null ? null : photoAspect / cellAspect - 1;
  const fitsSideways = spill != null && spill < FITS_TOLERANCE;
  const fitsUpDown = spill != null && spill > -FITS_TOLERANCE;
  const anyCustom = pictures.some((p) => !isCentred(coverGridAlignOf(design, p.pageId)));
  const allMatch = pictures.every((p) => {
    const a = coverGridAlignOf(design, p.pageId);
    return a.x === align.x && a.y === align.y;
  });

  const setAlign = (next: CoverGridAlign) => onChange(withGridAlign(design, [selected.pageId], next));
  const noteAspect = (pageId: string) => (aspect: number) =>
    setAspects((prev) => (prev[pageId] === aspect ? prev : { ...prev, [pageId]: aspect }));

  return (
    <fieldset className="rounded-xl border border-gray-200 p-4">
      <legend className="px-1 text-sm font-semibold text-v2-navy">Photo grid alignment</legend>
      <p className="-mt-1 text-xs text-v2-muted">
        Each photo is trimmed to fit its square in the grid. Choose a photo, then choose which part of it stays in view.
      </p>

      <div
        className="mt-3 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto p-0.5"
        role="radiogroup"
        aria-label="Photo to align"
      >
        {pictures.map((p, i) => {
          const a = coverGridAlignOf(design, p.pageId);
          const on = p.pageId === selected.pageId;
          const c = cells[i];
          return (
            <button
              key={p.pageId}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={`${p.title || `Photo ${i + 1}`}${isCentred(a) ? "" : ", moved"}`}
              onClick={() => onSelect(p.pageId)}
              className={cn(
                "relative h-14 shrink-0 overflow-hidden rounded-md border-2 bg-white transition",
                on ? "border-v2-primary ring-2 ring-v2-primary/25" : "border-transparent hover:border-v2-primary/40",
              )}
              // The thumbnail takes its tile's shape, so the crop shown is the crop printed.
              style={{ aspectRatio: `${c.width} / ${c.height}`, maxWidth: "7rem" }}
            >
              <TileImage src={p.src} align={a} onAspect={noteAspect(p.pageId)} />
              {isCentred(a) ? null : (
                <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-v2-primary ring-2 ring-white" aria-hidden />
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-[8rem_1fr] sm:items-start">
        <div className="mx-auto w-32 sm:mx-0">
          <div
            className="relative w-full overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm"
            style={{ aspectRatio: `${cell.width} / ${cell.height}` }}
          >
            <TileImage src={selected.src} align={align} onAspect={noteAspect(selected.pageId)} />
          </div>
          <p className="mt-1 truncate text-center text-[11px] text-v2-muted">
            {selected.title || `Photo ${index + 1}`} · {index + 1} of {pictures.length}
          </p>
        </div>
        <div className="space-y-3">
          <AxisGroup
            label="Up and down"
            options={VERTICAL}
            value={align.y}
            disabledNote={fitsUpDown ? "This photo already fits top to bottom." : null}
            onPick={(y) => setAlign({ ...align, y })}
          />
          <AxisGroup
            label="Side to side"
            options={HORIZONTAL}
            value={align.x}
            disabledNote={fitsSideways ? "This photo already fits side to side." : null}
            onPick={(x) => setAlign({ ...align, x })}
          />
          <div className="flex flex-wrap gap-x-4">
            <button
              type="button"
              className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-v2-link disabled:opacity-40"
              disabled={allMatch}
              onClick={() => onChange(withGridAlign(design, pictures.map((p) => p.pageId), align))}
            >
              <CopyCheck className="h-3.5 w-3.5" aria-hidden />
              Use for every photo
            </button>
            <button
              type="button"
              className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-v2-link disabled:opacity-40"
              disabled={!anyCustom}
              onClick={() => onChange({ ...design, gridAlign: {} })}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              Center all
            </button>
          </div>
        </div>
      </div>
    </fieldset>
  );
}
