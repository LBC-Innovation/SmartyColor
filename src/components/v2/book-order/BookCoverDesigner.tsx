"use client";

import { useEffect, useRef, useState } from "react";
import { AlignCenter, AlignLeft, AlignRight, Move, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { BookCoverCanvas } from "@/components/v2/book-order/BookCoverCanvas";
import { coverSourcesFor, type CoverPicture } from "@/components/v2/book-order/useCoverSources";
import type { BookBindingSpec, BookBindingId } from "@/lib/print/bookBindings";
import {
  COVER_FONTS,
  COVER_FRONT_HEIGHT_IN,
  COVER_FRONT_WIDTH_IN,
  COVER_MIN_PPI,
  COVER_PHOTO_ZOOM_MAX,
  COVER_TEXT_MAX_LENGTH,
  COVER_TEXT_SIZE_MAX_PT,
  COVER_TEXT_SIZE_MIN_PT,
  DEFAULT_PHOTO_CROP,
  coverGridCells,
  coverPhotoSlack,
  withCoverPhoto,
  type BookCoverDesign,
  type CoverLayout,
} from "@/lib/print/bookCover";
import { cn } from "@/lib/cn";
import { CoverTitleSwitch } from "@/components/v2/book-order/CoverTitleSwitch";
import { CoverGridAlignPicker } from "@/components/v2/book-order/CoverGridAlignPicker";

type Props = {
  design: BookCoverDesign;
  onChange: (next: BookCoverDesign) => void;
  binding: BookBindingSpec;
  pictures: CoverPicture[];
  picturesLoading: boolean;
  /** Offer the original color photos as well as the coloring pages. */
  canUseOriginals: boolean;
};

const LAYOUTS: { id: CoverLayout; label: string; hint: string }[] = [
  { id: "grid", label: "Photo grid", hint: "Every picture, in book order" },
  { id: "photo", label: "One photo", hint: "Pick your cover picture" },
  { id: "none", label: "No photo", hint: "Just color and words" },
];

const ALIGN_ICONS = { left: AlignLeft, center: AlignCenter, right: AlignRight } as const;

function Choice({
  selected,
  onClick,
  children,
  className,
  label,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "rounded-xl border px-3 py-2 text-sm font-semibold transition",
        selected
          ? "border-v2-primary bg-v2-primary-light text-v2-link"
          : "border-gray-200 bg-white text-v2-navy hover:border-v2-primary/40",
        className,
      )}
    >
      {children}
    </button>
  );
}

function ColorField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className="v2-label">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-14 cursor-pointer rounded-lg border border-gray-200 bg-white p-1"
        />
        <span className="font-mono text-xs uppercase text-v2-muted">{value}</span>
      </div>
    </div>
  );
}

type PhotoCrop = Pick<BookCoverDesign, "photoZoom" | "photoX" | "photoY">;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const cropOf = (d: BookCoverDesign): PhotoCrop => ({ photoZoom: d.photoZoom, photoX: d.photoX, photoY: d.photoY });

/**
 * Move a crop by a drag of (dx, dy), as shares of the cover's width and height,
 * and scale its zoom. Dragging right shows more of the photo's left side.
 */
function moveCrop(crop: PhotoCrop, photoAspect: number, dx: number, dy: number, zoomBy = 1): PhotoCrop {
  const photoZoom = clamp(crop.photoZoom * zoomBy, 1, COVER_PHOTO_ZOOM_MAX);
  const slack = coverPhotoSlack(photoAspect, photoZoom);
  return {
    photoZoom,
    photoX: slack.x > 1e-6 ? clamp(crop.photoX - dx / slack.x, 0, 1) : crop.photoX,
    photoY: slack.y > 1e-6 ? clamp(crop.photoY - dy / slack.y, 0, 1) : crop.photoY,
  };
}

/**
 * The cover preview, with the single photo draggable (one finger or the mouse),
 * pinch- or wheel-zoomable, and movable with the arrow keys.
 */
function PhotoAdjuster({
  enabled,
  photoAspect,
  crop,
  onLive,
  onCommit,
  children,
}: {
  enabled: boolean;
  photoAspect: number | null;
  crop: PhotoCrop;
  /** While a drag or pinch is under way: shown, not yet saved. */
  onLive: (crop: PhotoCrop | null) => void;
  onCommit: (crop: PhotoCrop) => void;
  children: React.ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const live = useRef<PhotoCrop | null>(null);
  const latest = useRef({ enabled, photoAspect, crop, onCommit });
  useEffect(() => {
    latest.current = { enabled, photoAspect, crop, onCommit };
  });
  const active = enabled && photoAspect != null;

  // React's wheel listener is passive, so the page would scroll too; attach our own.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const onWheel = (e: WheelEvent) => {
      const { enabled: on, photoAspect: aspect, crop: c, onCommit: commit } = latest.current;
      if (!on || aspect == null) return;
      e.preventDefault();
      commit(moveCrop(c, aspect, 0, 0, Math.exp(-e.deltaY * 0.002)));
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  }, []);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!active) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!live.current) live.current = crop;
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const before = pointers.current.get(e.pointerId);
    const box = boxRef.current;
    if (!before || !box || !live.current || photoAspect == null) return;
    const others = [...pointers.current.entries()].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
    const after = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, after);
    const { width, height } = box.getBoundingClientRect();
    let zoomBy = 1;
    let dx = after.x - before.x;
    let dy = after.y - before.y;
    if (others.length === 1) {
      // Pinch: zoom by the change in finger spread, pan by half the moving finger's travel.
      const other = others[0];
      const spread = (p: { x: number; y: number }) => Math.hypot(p.x - other.x, p.y - other.y);
      if (spread(before) > 0) zoomBy = spread(after) / spread(before);
      dx /= 2;
      dy /= 2;
    }
    live.current = moveCrop(live.current, photoAspect, dx / width, dy / height, zoomBy);
    onLive(live.current);
  }

  function onPointerEnd(e: React.PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(e.pointerId) || pointers.current.size > 0) return;
    const done = live.current;
    live.current = null;
    if (done) onCommit(done);
    onLive(null);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!active) return;
    const step = 0.04;
    const moves: Record<string, [number, number, number]> = {
      ArrowLeft: [step, 0, 1],
      ArrowRight: [-step, 0, 1],
      ArrowUp: [0, step, 1],
      ArrowDown: [0, -step, 1],
      "+": [0, 0, 1.1],
      "=": [0, 0, 1.1],
      "-": [0, 0, 1 / 1.1],
    };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    onCommit(moveCrop(crop, photoAspect!, m[0], m[1], m[2]));
  }

  return (
    <div
      ref={boxRef}
      className={cn(
        "relative rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-v2-primary focus-visible:ring-offset-2",
        active && "cursor-grab touch-none select-none active:cursor-grabbing",
      )}
      tabIndex={active ? 0 : undefined}
      role={active ? "group" : undefined}
      aria-label={active ? "Cover photo. Drag to move it, or use the arrow keys; plus and minus zoom." : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}

/** Step 3 of the book wizard: build the front cover and see it exactly as it will print. */
export function BookCoverDesigner({ design, onChange, binding, pictures, picturesLoading, canUseOriginals }: Props) {
  const [showGuides, setShowGuides] = useState(true);
  const [lowestPpi, setLowestPpi] = useState<number | null>(null);
  const [photoAspect, setPhotoAspect] = useState<number | null>(null);
  const [liveCrop, setLiveCrop] = useState<PhotoCrop | null>(null);
  const set = (patch: Partial<BookCoverDesign>) => onChange({ ...design, ...patch });
  const hasPictures = design.layout !== "none";
  const sources = coverSourcesFor(design, pictures);
  const shown = liveCrop ? { ...design, ...liveCrop } : design;
  const single = design.layout === "photo" && sources.length > 0;
  const cropped =
    design.photoZoom !== DEFAULT_PHOTO_CROP.photoZoom ||
    design.photoX !== DEFAULT_PHOTO_CROP.photoX ||
    design.photoY !== DEFAULT_PHOTO_CROP.photoY;
  const chosenId = pictures.find((p) => p.pageId === design.coverPageId)?.pageId ?? pictures[0]?.pageId;
  // Pin the photo the crop belongs to, so it isn't reset when that photo is picked again.
  const setCrop = (crop: PhotoCrop) => set({ ...crop, coverPageId: chosenId ?? design.coverPageId });
  const soft = hasPictures && !picturesLoading && lowestPpi != null && lowestPpi < COVER_MIN_PPI;
  const grid = design.layout === "grid" && sources.length > 0;
  const [alignId, setAlignId] = useState<string | null>(null);
  const alignPageId = sources.some((s) => s.pageId === alignId) ? alignId : (sources[0]?.pageId ?? null);
  const gridCells = grid ? coverGridCells(sources.length, COVER_FRONT_WIDTH_IN, COVER_FRONT_HEIGHT_IN) : [];

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_1fr]">
      <div className="lg:sticky lg:top-0 lg:self-start">
        <div className="mx-auto w-full max-w-xs lg:max-w-none">
          <PhotoAdjuster
            enabled={single}
            photoAspect={photoAspect}
            crop={cropOf(design)}
            onLive={setLiveCrop}
            onCommit={setCrop}
          >
            <BookCoverCanvas
              design={shown}
              sources={sources}
              bindingId={binding.id as BookBindingId}
              showGuides={showGuides}
              loading={picturesLoading && hasPictures}
              onRendered={(r) => {
                setLowestPpi(r.lowestPpi);
                setPhotoAspect(r.photoAspect);
              }}
              className="w-full rounded-sm"
            />
            {grid ? (
              // Tap a tile on the cover to pick that photo for alignment.
              <div className="absolute inset-0" aria-hidden>
                {gridCells.map((cell, i) => {
                  const on = sources[i].pageId === alignPageId;
                  return (
                    <button
                      key={sources[i].pageId}
                      type="button"
                      tabIndex={-1}
                      onClick={() => setAlignId(sources[i].pageId)}
                      className={cn(
                        "absolute transition",
                        on ? "z-10 ring-2 ring-inset ring-white outline outline-2 -outline-offset-2 outline-v2-primary" : "hover:bg-white/15",
                      )}
                      style={{
                        left: `${(cell.x / COVER_FRONT_WIDTH_IN) * 100}%`,
                        top: `${(cell.y / COVER_FRONT_HEIGHT_IN) * 100}%`,
                        width: `${(cell.width / COVER_FRONT_WIDTH_IN) * 100}%`,
                        height: `${(cell.height / COVER_FRONT_HEIGHT_IN) * 100}%`,
                      }}
                    />
                  );
                })}
              </div>
            ) : null}
          </PhotoAdjuster>
        </div>
        {single ? (
          <div className="mx-auto mt-3 max-w-xs space-y-1 lg:max-w-none">
            <p className="flex items-center justify-center gap-1.5 text-xs text-v2-muted">
              <Move className="h-3.5 w-3.5" aria-hidden />
              Drag the photo to choose what shows on the cover.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-v2-navy hover:bg-v2-primary-light disabled:opacity-40"
                aria-label="Zoom out"
                disabled={design.photoZoom <= 1}
                onClick={() => photoAspect != null && setCrop(moveCrop(cropOf(design), photoAspect, 0, 0, 1 / 1.25))}
              >
                <ZoomOut className="h-5 w-5" aria-hidden />
              </button>
              <label htmlFor="cover-photo-zoom" className="sr-only">
                Photo zoom
              </label>
              <input
                id="cover-photo-zoom"
                type="range"
                className="min-w-0 flex-1 accent-[var(--color-v2-primary)]"
                min={1}
                max={COVER_PHOTO_ZOOM_MAX}
                step={0.05}
                value={shown.photoZoom}
                disabled={photoAspect == null}
                onChange={(e) =>
                  photoAspect != null &&
                  setCrop(moveCrop(cropOf(design), photoAspect, 0, 0, Number(e.target.value) / design.photoZoom))
                }
              />
              <button
                type="button"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-v2-navy hover:bg-v2-primary-light disabled:opacity-40"
                aria-label="Zoom in"
                disabled={design.photoZoom >= COVER_PHOTO_ZOOM_MAX}
                onClick={() => photoAspect != null && setCrop(moveCrop(cropOf(design), photoAspect, 0, 0, 1.25))}
              >
                <ZoomIn className="h-5 w-5" aria-hidden />
              </button>
              <button
                type="button"
                className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-semibold text-v2-link disabled:opacity-40"
                disabled={!cropped}
                onClick={() => setCrop(DEFAULT_PHOTO_CROP)}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                Reset
              </button>
            </div>
          </div>
        ) : null}
        <label className="mt-3 flex items-center justify-center gap-2 text-xs text-v2-muted">
          <input type="checkbox" checked={showGuides} onChange={(e) => setShowGuides(e.target.checked)} />
          Show print guides
        </label>
        {showGuides ? (
          <p className="mt-1 text-center text-[11px] leading-snug text-v2-muted">
            <span className="font-semibold text-red-600">Red dashes</span>: the printer trims here, so the edge
            outside is cut off. <span className="font-semibold text-sky-600">Blue dots</span>: your words stay
            inside this box.
          </p>
        ) : null}
        {soft ? (
          <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-900" role="status">
            {design.layout === "photo" ? "This photo is" : "Some of these photos are"} small for a full-size
            cover and may print a little soft.{" "}
            {design.layout === "photo"
              ? design.photoZoom > 1
                ? "Zooming out, a larger photo or the photo grid"
                : "A larger photo or the photo grid"
              : "A color overlay"}{" "}
            can help.
          </p>
        ) : null}
      </div>

      <div className="space-y-5">
        <fieldset>
          <legend className="v2-label">Cover style</legend>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Cover style">
            {LAYOUTS.map((l) => (
              <Choice key={l.id} selected={design.layout === l.id} onClick={() => set({ layout: l.id })} className="text-left">
                {l.label}
                <span className="mt-0.5 block text-xs font-normal text-v2-muted">{l.hint}</span>
              </Choice>
            ))}
          </div>
        </fieldset>

        {hasPictures && canUseOriginals ? (
          <fieldset>
            <legend className="v2-label">Pictures</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Pictures">
              <Choice selected={design.imageSource === "photos"} onClick={() => set({ imageSource: "photos" })}>
                Original photos
              </Choice>
              <Choice selected={design.imageSource === "sheets"} onClick={() => set({ imageSource: "sheets" })}>
                Coloring pages
              </Choice>
            </div>
          </fieldset>
        ) : null}

        {grid ? (
          <CoverGridAlignPicker
            design={design}
            onChange={onChange}
            pictures={pictures}
            selectedId={alignPageId}
            onSelect={setAlignId}
          />
        ) : null}

        {design.layout === "photo" ? (
          <fieldset>
            <legend className="v2-label">Cover picture</legend>
            <div className="flex max-h-44 flex-wrap gap-2 overflow-y-auto p-0.5" role="radiogroup" aria-label="Cover picture">
              {pictures.map((p, i) => (
                <button
                  key={p.pageId}
                  type="button"
                  role="radio"
                  aria-checked={p.pageId === chosenId}
                  aria-label={p.title || `Picture ${i + 1}`}
                  onClick={() => onChange(withCoverPhoto(design, p.pageId))}
                  className={cn(
                    "h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 bg-white",
                    p.pageId === chosenId ? "border-v2-primary" : "border-transparent hover:border-v2-primary/40",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.src} alt="" className="h-full w-full object-cover" loading="lazy" />
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}

        <CoverTitleSwitch id="cover-show-title" on={design.showTitle !== false} onChange={(on) => set({ showTitle: on })} />

        {design.showTitle === false ? null : (
          <>
          <div>
            <label htmlFor="cover-text" className="v2-label">
              Words on the cover
            </label>
            <textarea
              id="cover-text"
              className="v2-input min-h-24 resize-y"
              maxLength={COVER_TEXT_MAX_LENGTH}
              placeholder="Our Summer at the Lake"
              value={design.text}
              onChange={(e) => set({ text: e.target.value })}
            />
            <p className="mt-1 text-xs text-v2-muted">
              Type anything you like. Press Enter for a new line; long text shrinks to fit.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="cover-font" className="v2-label">
                Lettering
              </label>
              <select
                id="cover-font"
                className="v2-input"
                value={design.fontId}
                onChange={(e) => set({ fontId: e.target.value as BookCoverDesign["fontId"] })}
              >
                {COVER_FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cover-size" className="v2-label">
                Size
              </label>
              <input
                id="cover-size"
                type="range"
                className="w-full accent-[var(--color-v2-primary)]"
                min={COVER_TEXT_SIZE_MIN_PT}
                max={COVER_TEXT_SIZE_MAX_PT}
                step={2}
                value={design.textSizePt}
                onChange={(e) => set({ textSizePt: Number(e.target.value) })}
              />
            </div>
            <fieldset>
              <legend className="v2-label">Where the words go</legend>
              <div className="flex flex-wrap gap-2">
                <div className="flex gap-1" role="radiogroup" aria-label="Vertical position">
                  {(["top", "middle", "bottom"] as const).map((pos) => (
                    <Choice key={pos} selected={design.textPosition === pos} onClick={() => set({ textPosition: pos })} className="capitalize">
                      {pos}
                    </Choice>
                  ))}
                </div>
                <div className="flex gap-1" role="radiogroup" aria-label="Alignment">
                  {(["left", "center", "right"] as const).map((align) => {
                    const Icon = ALIGN_ICONS[align];
                    return (
                      <Choice key={align} selected={design.textAlign === align} onClick={() => set({ textAlign: align })} label={`Align ${align}`}>
                        <Icon className="h-4 w-4" aria-hidden />
                      </Choice>
                    );
                  })}
                </div>
              </div>
            </fieldset>
            <ColorField id="cover-text-color" label="Text color" value={design.textColor} onChange={(v) => set({ textColor: v })} />
          </div>
          </>
        )}

        {hasPictures ? (
          <div className="rounded-xl border border-gray-200 p-4">
            <label className="flex items-center gap-2 text-sm font-semibold text-v2-navy">
              <input
                type="checkbox"
                checked={design.overlayEnabled}
                onChange={(e) => set({ overlayEnabled: e.target.checked })}
              />
              Color overlay between the photos and the words
            </label>
            {design.overlayEnabled ? (
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <ColorField id="cover-overlay-color" label="Overlay color" value={design.overlayColor} onChange={(v) => set({ overlayColor: v })} />
                <div>
                  <label htmlFor="cover-overlay-opacity" className="v2-label">
                    Transparency · {Math.round((1 - design.overlayOpacity) * 100)}% see-through
                  </label>
                  <input
                    id="cover-overlay-opacity"
                    type="range"
                    className="w-full accent-[var(--color-v2-primary)]"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round((1 - design.overlayOpacity) * 100)}
                    onChange={(e) => set({ overlayOpacity: 1 - Number(e.target.value) / 100 })}
                  />
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <div>
          <ColorField
            id="cover-background"
            label={hasPictures ? "Back cover color" : "Cover color"}
            value={design.backgroundColor}
            onChange={(v) => set({ backgroundColor: v })}
          />
          <p className="mt-1 text-xs text-v2-muted">
            {binding.id === "perfect_bound"
              ? "The back cover and spine print in this solid color."
              : "The back cover prints in this solid color."}{" "}
            The middle of the back has a QR code that opens the photos this book was made from, and &ldquo;Made with ♥ By
            ColorfulMemories.Net&rdquo; sits at the bottom.
          </p>
        </div>
      </div>
    </div>
  );
}
