"use client";

import { bindingName } from "@/lib/purchaseCodes/types";
import { fasterShippingChoices, fasterShippingPrompt, scrollToShippingSpeeds, shippingLevelLabel } from "@/lib/orders/shippingLevels";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CreditPaymentLines } from "@/components/v2/studio/order/CreditPaymentLines";
import { AlertCircle, BookOpen, Check, ChevronDown, Gift, ImageOff, LayoutGrid, LifeBuoy, Loader2, Palette, Truck } from "lucide-react";
import { PackagePriceSummary } from "@/components/v2/book-packages/PackagePriceSummary";
import { SwitchBindingModal, packageSwitchNeedsAsking } from "@/components/v2/book-packages/SwitchBindingModal";
import { BOOK_PACKAGES, LOCAL_PRINT_COPY, WALGREENS_COPY } from "@/content/marketing";
import { trackFormat } from "@/lib/marketing/events";
import { track } from "@/lib/track";
import { BookBindingPicker } from "@/components/v2/book-order/BookBindingPicker";
import { BlankBacksOption } from "@/components/v2/studio/order/BlankBacksOption";
import { BookCoverCanvas } from "@/components/v2/book-order/BookCoverCanvas";
import { BookCoverDesigner } from "@/components/v2/book-order/BookCoverDesigner";
import { CoverCollageThumb } from "@/components/v2/book-order/CoverCollageThumb";
import { CoverTitleSwitch } from "@/components/v2/book-order/CoverTitleSwitch";
import { BookPageFitPicker } from "@/components/v2/book-order/BookPageFitPicker";
import { BookPrintQualityNotice } from "@/components/v2/book-order/BookPrintQualityNotice";
import { BookShippingAddressForm } from "@/components/v2/book-order/BookShippingAddressForm";
import { BookAddressSuggestion } from "@/components/v2/book-order/BookAddressSuggestion";
import { hasOriginalPhotos } from "@/components/v2/book-order/useCoverSources";
import { V2Modal } from "@/components/v2/ui/V2Modal";
import { V2ContactHelpModal } from "@/components/v2/home/V2ContactHelpModal";
import { isAutomaticAlbumName } from "@/components/v2/studio/albumNames";
import type { BookOrder } from "@/components/v2/studio/order/useBookOrder";
import { GIFT_NOTE_PLACEHOLDER, GUEST_GATES, PRICE_LINE } from "@/content/marketing";
import { withNextParam } from "@/lib/auth/nextPath";
import { cn } from "@/lib/cn";
import { formatCredits } from "@/lib/credits/money";
import { formatDeliveryRange } from "@/lib/orders/deliveryEstimate";
import { fillCopy, numberValues } from "@/lib/marketing/copy";
import { holidayOrderBy } from "@/lib/marketing/holiday";
import { mayMissChristmas } from "@/lib/marketing/christmas";
import { ChristmasLateWarning } from "@/components/v2/marketing/HolidayBanner";
import { requestMigrationAfterSignup } from "@/lib/marketing/savePrompt";
import { useMarketingNumbers } from "@/lib/marketing/useMarketingNumbers";
import { GIFT_NOTE_MAX_CHARS } from "@/lib/orders/giftNote";
import { withCoverPhoto } from "@/lib/print/bookCover";
import { isDigitalFormat, walgreensPageLimitMessage, type BookBindingId, type BookFormatId } from "@/lib/print/bookBindings";
import { LocalPrintPartnerModal, LocalPrintPartnerPicker } from "@/components/v2/studio/order/LocalPrintPartnerPicker";
import { bookFormatFit } from "@/lib/print/bookPagePlan";
import type { BookWizardPhotoPage } from "@/lib/print/bookWizardTypes";
import type { PageFit } from "@/lib/print/pageLayout";
import { STUDIO_PATH } from "@/lib/v2/guestSession";

export type OrderRow = "format" | "pages" | "back" | "cover" | "ship";

type Props = {
  order: BookOrder;
  /** Photos in the album with no page yet, or whose page failed. */
  withoutPage: number;
  leftOut: number;
  openRow: OrderRow | null;
  onOpenRow: (row: OrderRow | null) => void;
  /** Close the sheet (phones) and bring the gallery into view. */
  onShowGallery: () => void;
  /** The book was thrown away: close it. */
  onDiscarded?: () => void;
};

function StatusMark({ state }: { state: "done" | "warn" | "todo" }) {
  if (state === "done") {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
        <Check className="h-4 w-4" aria-hidden />
        <span className="sr-only">Done</span>
      </span>
    );
  }
  if (state === "warn") {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-800">
        <AlertCircle className="h-4 w-4" aria-hidden />
        <span className="sr-only">Needs a look</span>
      </span>
    );
  }
  return <span className="h-6 w-6 shrink-0 rounded-full border-2 border-gray-300" aria-hidden />;
}

function Row({
  id,
  number,
  label,
  summary,
  state,
  open,
  onToggle,
  disabled,
  children,
}: {
  id: string;
  number: number;
  label: string;
  summary: ReactNode;
  state: "done" | "warn" | "todo";
  open: boolean;
  onToggle: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const regionId = `${id}-region`;
  return (
    <section id={id} className="scroll-mt-3 border-b border-gray-100 last:border-b-0">
      <h3>
        <button
          type="button"
          className="flex min-h-14 w-full items-center gap-3 py-2 text-left disabled:opacity-50"
          aria-expanded={open}
          aria-controls={regionId}
          disabled={disabled}
          onClick={onToggle}
        >
          <span className="w-4 shrink-0 text-xs font-bold tabular-nums text-v2-muted">{number}</span>
          <span className="w-20 shrink-0 text-sm font-semibold text-v2-ink">{label}</span>
          <span className="min-w-0 flex-1 truncate text-sm text-v2-muted">{summary}</span>
          <StatusMark state={state} />
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-v2-muted transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      </h3>
      <div id={regionId} role="region" aria-label={label} hidden={!open} className="pb-4">
        {open ? children : null}
      </div>
    </section>
  );
}

function Money({ label, cents, loading }: { label: string; cents: number | null; loading: boolean }) {
  return (
    <div className="flex items-baseline justify-between">
      <dt className="text-v2-muted">{label}</dt>
      <dd className="font-semibold tabular-nums text-v2-ink">{loading ? "…" : cents != null ? formatCredits(cents) : "Pending"}</dd>
    </div>
  );
}

type StepState = "done" | "warn" | "todo";

/** "Paperback · 24 pages · blank backs": the pages the customer sees, and how they print. */
export function formatSummary(order: BookOrder): string {
  return `${order.binding.shortLabel} · ${order.plan.frontCount} ${order.plan.frontCount === 1 ? "page" : "pages"}${
    !order.backsChosen || order.isDigital ? "" : order.blankBacks ? (order.linedBacks ? " · lined backs" : " · blank backs") : " · both sides"
  }`;
}

/** The book's steps and how far each one is: the panel's progress bar and the gallery's book card. */
export function bookSteps(order: BookOrder): { row: OrderRow; label: string; state: StepState }[] {
  const fits = order.formatFits && !order.overCapacity;
  const shortBy = Math.max(0, order.binding.minPages - order.contentCount);
  const printed = !order.isDigital;
  const format: StepState = !order.formatChosen ? "todo" : order.contentCount > 0 && fits ? "done" : "warn";
  const pages: StepState = !order.formatChosen || !order.pageFitChosen
    ? "todo"
    : order.contentCount === 0 || order.overCapacity || order.pagesStillDrawing > 0 || (printed && shortBy > 0)
      ? "warn"
      : "done";
  const steps: { row: OrderRow; label: string; state: StepState }[] = [
    { row: "format", label: "Format", state: format },
    { row: "pages", label: "Page front", state: pages },
  ];
  if (printed) steps.push({ row: "back", label: "Page back", state: order.formatChosen && order.backsChosen ? "done" : "todo" });
  // A guest sees the page steps; the cover and address come after the free account.
  if (order.hasCover && order.signedIn) {
    const cover: StepState =
      !order.formatChosen || !order.coverReady ? "todo" : coverTitleNeedsLook(order) ? "warn" : "done";
    steps.push({ row: "cover", label: "Cover", state: cover });
  }
  if (printed && order.signedIn) {
    const ship: StepState = order.formatChosen && order.addressesReady && order.shippingChosen ? "done" : "todo";
    steps.push({ row: "ship", label: "Ship to", state: ship });
  }
  if (order.isWalgreens && order.signedIn) {
    // The Walgreens book's "Ship to" is the store the customer will pick it up from.
    steps.push({ row: "ship", label: LOCAL_PRINT_COPY.rowLabel, state: order.formatChosen && order.pickupStore ? "done" : "todo" });
  }
  return steps;
}

/** The cover still shows the album's automatic name as its title. */
function coverTitleNeedsLook(order: BookOrder): boolean {
  return order.coverDesign.showTitle !== false && isAutomaticAlbumName(order.coverDesign.text ?? "");
}

/** Why "Review and order" can't be pressed yet, or null when it can. */
export function confirmBlocker(order: BookOrder): string | null {
  if (!order.signedIn) return "Create a free account to finish your book.";
  if (order.contentCount === 0) return "Make at least one coloring page first.";
  if (!order.formatChosen) return "Choose a book format.";
  if (!order.pageFitChosen) return "Choose how pictures sit on the page.";
  if (!order.isDigital && !order.backsChosen) return "Choose what goes on the back of each page.";
  if (order.hasCover && !order.coverReady)
    return order.coverChoices.title ? "Choose a picture for your cover." : "Choose a title and picture for your cover.";
  if (order.pagesStillDrawing > 0)
    return `${order.pagesStillDrawing} ${order.pagesStillDrawing === 1 ? "page is" : "pages are"} still being made.`;
  if (order.overCapacity)
    return order.isWalgreens
      ? (walgreensPageLimitMessage(order.contentCount) ?? `${order.binding.shortLabel} holds up to ${order.binding.maxPages} pages.`)
      : `${order.binding.shortLabel} holds up to ${order.binding.maxPages} pages.`;
  if (order.isWalgreens && !order.pickupStore) return LOCAL_PRINT_COPY.choosePartner;
  if (!order.isDigital && !order.addressesReady) return "Add a shipping address.";
  if (!order.isDigital && !order.shippingChosen && !order.quoteLoading) return "Choose a shipping speed.";
  if (order.quoteLoading) return "Getting the price…";
  if (order.quoteCents == null) return order.quoteError ?? "Waiting for the price.";
  return null;
}

/**
 * "Your book": format, pages, cover and address as rows that open one at a time, with the total
 * and "Review and order" under them. The same rows in the desktop column and the phone sheet.
 */
export function BookOrderPanel({ order, withoutPage, leftOut, openRow, onOpenRow, onShowGallery, onDiscarded }: Props) {
  const idBase = useId();
  const numbers = useMarketingNumbers(!order.signedIn);
  const [designerOpen, setDesignerOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const holiday = holidayOrderBy();
  const examplePrice = !order.signedIn && numbers ? fillCopy(PRICE_LINE, numberValues(numbers)) : null;
  const printed = !order.isDigital;
  const fit = { fits: order.formatFits, tooMany: order.overCapacity };
  const shortBy = Math.max(0, order.binding.minPages - order.contentCount);

  function toggle(row: OrderRow) {
    onOpenRow(openRow === row ? null : row);
  }

  /** The format just clicked was Walgreens (the order's own flag updates a render later). */
  const walgreensPicked = useRef(false);
  // Once per panel: the Walgreens card was on offer in the format list.
  const walgreensOffered = order.walgreensCents != null && order.contentCount > 0;
  const walgreensViewedRef = useRef(false);
  useEffect(() => {
    if (!walgreensOffered || walgreensViewedRef.current) return;
    walgreensViewedRef.current = true;
    track("walgreens_option_viewed", { where: "format_picker" });
  }, [walgreensOffered]);

  /** The step bar, pinned to the top of the card or sheet while the rows scroll under it. */
  const stepsRef = useRef<HTMLOListElement>(null);

  /** Bring a part of the panel into view once React has drawn the row that just opened. */
  function scrollToAnchor(anchorId: string) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const target = document.getElementById(anchorId);
        if (!target) return;
        // Scroll only the card or sheet the panel sits in, never the page behind it.
        let box = target.parentElement;
        while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
        if (!box) return;
        // Land just under the pinned step bar, not behind it.
        const pinned = stepsRef.current?.offsetHeight ?? 0;
        const top = target.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - pinned - 12;
        box.scrollTo({ top, behavior: reduce ? "auto" : "smooth" });
      }),
    );
  }

  /**
   * A format was picked (by click or Enter, not by arrowing through the group): open the next
   * step that needs the customer and scroll to it. Pages only when they need a look for this
   * format; otherwise straight on to the cover (printed), or the total (PDF, or a guest's
   * account card).
   */
  // A package pays what printing its own binding costs, toward whichever printed binding the book
  // is in. Moving to one that costs more (or to a download, which it pays nothing toward) asks first.
  const pkgCode = order.albumPurchaseCode?.source === "package" ? order.albumPurchaseCode : null;
  const packagePrintCents = pkgCode ? (order.formatPrices[pkgCode.bundle.bindingId]?.bookCents ?? null) : null;
  function otherPrintCents(id: BookFormatId): number | null {
    return id === "digital" ? order.digitalCents : id === "walgreens" ? order.walgreensCents : (order.formatPrices[id]?.bookCents ?? null);
  }
  const [switchTo, setSwitchTo] = useState<{ id: BookFormatId; via: "click" | "arrow" } | null>(null);
  /** "Print locally" was clicked: the partner and store are chosen in a dialog first. */
  const [localPrintOpen, setLocalPrintOpen] = useState(false);
  function requestFormat(id: BookFormatId, via: "click" | "arrow") {
    if (id === "walgreens" && via === "click") {
      setLocalPrintOpen(true);
      return;
    }
    proceedFormat(id, via);
  }
  function proceedFormat(id: BookFormatId, via: "click" | "arrow") {
    if (
      pkgCode &&
      order.formatChosen &&
      id !== order.bindingId &&
      id !== pkgCode.bundle.bindingId &&
      packageSwitchNeedsAsking(id, otherPrintCents(id), packagePrintCents)
    ) {
      setSwitchTo({ id, via });
      return;
    }
    pickFormat(id, via);
  }

  function pickFormat(id: BookFormatId, via: "click" | "arrow") {
    order.chooseFormat(id);
    // The order state catches up on the next render; the steps below need to know now.
    walgreensPicked.current = id === "walgreens";
    if (via !== "click") return;
    const spec = order.formatSpec(id);
    const digital = isDigitalFormat(id);
    const fitsNext = bookFormatFit(order.contentCount, spec).fits;
    const pagesNeedLook =
      !order.pageFitChosen ||
      !fitsNext ||
      order.contentCount > spec.maxPages ||
      order.pagesStillDrawing > 0 ||
      (!digital && order.contentCount < spec.minPages);
    if (pagesNeedLook) {
      onOpenRow("pages");
      scrollToAnchor(`${idBase}-pages`);
    } else {
      advancePastPages(digital);
    }
  }

  /** After the Page front step: the Page back for a printed book until it's chosen, then on past it. */
  function advancePastPages(digital: boolean) {
    if (!digital && !order.backsChosen) {
      onOpenRow("back");
      scrollToAnchor(`${idBase}-back`);
    } else {
      advancePastBacks(digital);
    }
  }

  /** After the Page back step: the cover for a printed book or the Walgreens file (signed in), otherwise the total. */
  function advancePastBacks(digital: boolean) {
    if ((!digital || order.isWalgreens || walgreensPicked.current) && order.signedIn) {
      onOpenRow("cover");
      scrollToAnchor(`${idBase}-cover`);
    } else {
      onOpenRow(null);
      scrollToAnchor(`${idBase}-next`);
    }
  }

  /** Framed or edge to edge was picked: on to the next step, like the format. */
  function pickPageFit(fit: PageFit) {
    order.choosePageFit(fit);
    advancePastPages(order.isDigital);
  }

  if (order.contentCount === 0 && order.pagesStillDrawing === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center">
        <BookOpen className="h-8 w-8 text-v2-primary" aria-hidden />
        <p className="text-sm font-semibold text-v2-ink">Your book appears here.</p>
        <p className="text-sm text-v2-muted">
          {leftOut > 0
            ? `${leftOut === 1 ? "Your page is" : `All ${leftOut} pages are`} left out. Check a page in your album to put it back.`
            : "Add photos to start."}
        </p>
      </div>
    );
  }

  const coverTitleIsAutomatic = coverTitleNeedsLook(order);
  const showTitle = order.coverDesign.showTitle !== false;
  const pictureChosen = order.coverChoices.layout;
  const pictureIndex =
    order.coverDesign.layout === "photo"
      ? Math.max(1, order.coverPictures.findIndex((p) => p.pageId === order.coverDesign.coverPageId) + 1)
      : null;
  const coverSummary = !order.coverReady
    ? !order.coverChoices.title
      ? "Choose a title"
      : "Choose a picture"
    : `${showTitle ? `“${order.coverTitle}”` : "No title"} · ${
        order.coverDesign.layout === "none" ? "no picture" : pictureIndex ? `picture ${pictureIndex}` : "all pictures"
      }`;
  const shipSummary = order.addressComplete
    ? [order.shippingAddress.name, order.shippingAddress.street1, order.shippingAddress.city].filter(Boolean).join(", ")
    : "Add an address";
  const steps = bookSteps(order).map((step) => ({ ...step, anchor: `${idBase}-${step.row}` }));
  const stateOf = (row: OrderRow): StepState => steps.find((step) => step.row === row)?.state ?? "todo";

  const coverChoices = order.coverPictures.slice(0, 6);
  const fasterCount = fasterShippingChoices(order.shippingChoices, order.shippingLevel).length;
  /** One of their own pages, shown both ways in the fit picker. */
  const fitSample = order.plan.allPages.find((p): p is BookWizardPhotoPage => p.kind === "photo") ?? null;

  return (
    <div>
      {order.error ? (
        <p className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          {order.error}
          {order.seekStuck ? (
            <button
              type="button"
              className="mt-2 block font-semibold text-red-900 underline underline-offset-2"
              onClick={() => void order.reloadBook()}
            >
              Reload my book
            </button>
          ) : null}
        </p>
      ) : null}

      {!order.signedIn ? (
        <div className="mb-3 rounded-2xl border border-v2-primary/25 bg-v2-primary-light/60 p-4 text-center">
          <p className="text-sm font-semibold text-v2-ink">Create a free account to order your book. Your pages come with you.</p>
          <Link
            href={withNextParam("/sign-up", `${STUDIO_PATH}?book=open`)}
            onClick={requestMigrationAfterSignup}
            className="v2-btn-primary mt-3 min-h-11 w-full text-sm"
          >
            {GUEST_GATES.book.primary}
          </Link>
          <Link
            href={withNextParam("/sign-in", `${STUDIO_PATH}?book=open`)}
            onClick={requestMigrationAfterSignup}
            className="mt-1 inline-flex min-h-11 items-center justify-center px-3 text-sm font-semibold text-v2-link underline-offset-2 hover:underline"
          >
            {GUEST_GATES.book.secondary}
          </Link>
        </div>
      ) : null}

      {/* Pinned to the top of the card or sheet as the rows scroll. A white shadow covers the scroll
          box's padding above and beside it, so no row shows past its edges. */}
      <ol
        ref={stepsRef}
        className="sticky top-0 z-10 mb-1 grid gap-1.5 border-b border-gray-100 bg-white pb-1 pt-2 [box-shadow:0_-1.25rem_0_1.25rem_white]"
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
        aria-label="Steps"
      >
        {steps.map((step, i) => {
          const active = openRow === step.row;
          const locked = step.row !== "format" && !order.formatChosen;
          return (
            <li key={step.row}>
              <button
                type="button"
                disabled={locked}
                aria-current={active ? "step" : undefined}
                className="group flex w-full flex-col gap-1.5 pb-1 pt-0.5 text-left disabled:cursor-default"
                onClick={() => {
                  onOpenRow(step.row);
                  scrollToAnchor(step.anchor);
                }}
              >
                <span
                  className={cn(
                    "h-1.5 w-full rounded-full transition-colors",
                    step.state === "done" ? "bg-emerald-500" : step.state === "warn" ? "bg-amber-400" : active ? "bg-v2-primary" : "bg-gray-200",
                  )}
                  aria-hidden
                />
                <span
                  className={cn(
                    "truncate text-[11px] font-semibold",
                    active ? "text-v2-ink" : locked ? "text-gray-400" : "text-v2-muted group-hover:text-v2-ink",
                  )}
                >
                  <span className="sr-only">Step {i + 1}: </span>
                  {step.label}
                  <span className="sr-only">{step.state === "done" ? ", done" : step.state === "warn" ? ", needs a look" : ""}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <Row
        id={`${idBase}-format`}
        number={1}
        label="Format"
        summary={order.formatChosen ? formatSummary(order) : "Choose a format"}
        state={stateOf("format")}
        open={openRow === "format"}
        onToggle={() => toggle("format")}
      >
        <BookBindingPicker
          layout="list"
          value={order.formatChosen ? order.bindingId : null}
          prices={order.formatPrices}
          contentPageCount={order.contentCount}
          recommendedId={order.recommendedFormat}
          digitalPriceCents={order.digitalCents}
          walgreensPriceCents={order.walgreensCents}
          onChange={requestFormat}
          blankBacks={order.blankBacksChoice}
          includedId={codeBindingId(order)}
          includedNote={pkgCode ? BOOK_PACKAGES.orderIncludedNote : undefined}
          packageIncluded={pkgCode != null}
        />
        {examplePrice ? <p className="mt-3 text-xs text-v2-muted">{examplePrice}</p> : null}
      </Row>

      <Row
        id={`${idBase}-pages`}
        number={2}
        label="Page front"
        summary={`${order.contentCount} ${order.contentCount === 1 ? "page" : "pages"} · ${
          !order.pageFitChosen ? "choose a fit" : order.pageFit === "full" ? "edge to edge" : "framed"
        }`}
        state={stateOf("pages")}
        open={order.formatChosen && openRow === "pages"}
        onToggle={() => toggle("pages")}
        disabled={!order.formatChosen}
      >
        <div className="space-y-2 text-sm text-v2-ink">
          {fitSample ? (
            <div className="mb-3">
              <BookPageFitPicker
                value={order.pageFitChosen ? order.pageFit : null}
                onChange={pickPageFit}
                sample={fitSample}
                binding={order.binding}
              />
            </div>
          ) : null}
          <p>
            {order.contentCount} coloring {order.contentCount === 1 ? "page" : "pages"} in the same order as your album
            {order.giftNotePage ? ", plus your gift note on page 1" : ""}.
            {order.backsChosen && order.blankBacks ? ` Each one prints on its own sheet with a ${order.linedBacks ? "lined" : "blank"} back.` : ""}
          </p>
          {fit.tooMany && order.isWalgreens ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900" role="alert">
              {walgreensPageLimitMessage(order.contentCount)}
            </p>
          ) : fit.tooMany ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900" role="alert">
              {order.binding.shortLabel} holds {order.binding.maxPages} pages, you have {order.contentCount}: leave{" "}
              {order.contentCount - order.binding.maxPages} out or choose another format.
            </p>
          ) : shortBy > 0 && printed ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
              Add {shortBy} more {shortBy === 1 ? "page" : "pages"} for {order.binding.shortLabel}, or{" "}
              {order.plan.paddingCount} {order.plan.paddingCount === 1 ? "page stays" : "pages stay"} blank.
            </p>
          ) : order.plan.paddingCount > 0 && printed ? (
            <p className="text-amber-800">
              Add {order.plan.paddingCount} more {order.plan.paddingCount === 1 ? "photo" : "photos"} to fill your book, or{" "}
              {order.plan.paddingCount} {order.plan.paddingCount === 1 ? "page stays" : "pages stay"} blank.
            </p>
          ) : null}
          {order.pagesStillDrawing > 0 ? (
            <p className="flex items-center gap-2 text-v2-muted">
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
              {order.pagesStillDrawing} {order.pagesStillDrawing === 1 ? "page is" : "pages are"} still being made: they&apos;ll be
              added when ready.
            </p>
          ) : null}
          {withoutPage > 0 ? (
            <p className="text-v2-muted">
              {withoutPage} {withoutPage === 1 ? "photo has" : "photos have"} no page yet and {withoutPage === 1 ? "isn't" : "aren't"} in the book.
            </p>
          ) : null}
          {leftOut > 0 ? (
            <p className="text-v2-muted">
              {leftOut} {leftOut === 1 ? "page is" : "pages are"} left out of the book.
            </p>
          ) : null}
          <BookPrintQualityNotice pageNumbers={order.softPrintPages} fit="framed" />
          <button type="button" className="min-h-11 font-semibold text-v2-link underline-offset-2 hover:underline" onClick={onShowGallery}>
            Change the order in your album
          </button>
        </div>
      </Row>

      {printed ? (
        <Row
          id={`${idBase}-back`}
          number={3}
          label="Page back"
          summary={!order.backsChosen ? "Choose the backs" : order.blankBacksChoice ? (order.linedBacks ? "Lined backs" : "Blank backs") : "Printed on both sides"}
          state={stateOf("back")}
          open={order.formatChosen && openRow === "back"}
          onToggle={() => toggle("back")}
          disabled={!order.formatChosen}
        >
          <BlankBacksOption order={order} onChosen={() => advancePastBacks(false)} />
        </Row>
      ) : null}

      {order.hasCover && order.signedIn ? (
          <Row
            id={`${idBase}-cover`}
            number={printed ? 4 : 3}
            label="Cover"
            summary={order.coverReady && coverTitleIsAutomatic ? "Check your cover title" : coverSummary}
            state={stateOf("cover")}
            open={order.formatChosen && openRow === "cover"}
            onToggle={() => toggle("cover")}
            disabled={!order.formatChosen}
          >
            <div className="space-y-3">
              <CoverTitleSwitch
                id={`${idBase}-show-title`}
                on={showTitle}
                onChange={(on) => order.chooseCover({ ...order.coverDesign, showTitle: on }, { title: !on || order.coverChoices.title })}
              />
              {showTitle ? (
                <input
                  id={`${idBase}-title`}
                  aria-labelledby={`${idBase}-show-title-label`}
                  className="v2-input w-full"
                  value={order.coverChoices.title ? order.coverDesign.text : ""}
                  placeholder="Type a title for the front"
                  maxLength={120}
                  onChange={(e) => order.chooseCover({ ...order.coverDesign, text: e.target.value }, { title: true })}
                />
              ) : (
                <p className="text-sm text-v2-muted">No words on the front, just your pictures.</p>
              )}
              {showTitle && !order.coverChoices.title && order.coverDesign.text.trim() ? (
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center rounded-full border border-v2-primary/30 bg-v2-primary-light/60 px-3 text-sm font-semibold text-v2-navy hover:border-v2-primary"
                  onClick={() => order.chooseCover(order.coverDesign, { title: true })}
                >
                  Use “{order.coverDesign.text}”
                </button>
              ) : null}
              {showTitle && order.coverChoices.title && coverTitleIsAutomatic ? (
                <p className="text-xs text-amber-800">Check your cover title. It still has the album&apos;s automatic name.</p>
              ) : null}
              <div className="flex items-baseline justify-between gap-2">
                <p id={`${idBase}-picture-label`} className="text-sm font-semibold text-v2-ink">
                  Picture
                </p>
                {pictureChosen ? null : (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">Tap one to choose</span>
                )}
              </div>
              {pictureChosen ? null : (
                <p className="-mt-2 text-xs text-v2-muted">
                  The preview shows a suggestion. Tap a picture below, even the one shown, to use it.
                </p>
              )}
              <div className="flex gap-3">
                <div className="relative w-28 shrink-0">
                  <BookCoverCanvas
                    design={order.coverDesign}
                    sources={order.coverSources}
                    bindingId={order.coverBindingId}
                    loading={order.coverPicturesLoading}
                    className={cn("w-full rounded-sm", pictureChosen ? null : "opacity-60")}
                  />
                  {pictureChosen ? null : (
                    <span className="pointer-events-none absolute inset-x-1 bottom-1 rounded bg-white/90 px-1 py-0.5 text-center text-[10px] font-semibold uppercase tracking-wide text-v2-navy shadow-sm">
                      Suggestion
                    </span>
                  )}
                </div>
                <div
                  className={cn(
                    "grid min-w-0 flex-1 grid-cols-4 gap-1.5 self-start rounded-xl",
                    pictureChosen ? null : "p-1.5 outline-dashed outline-2 outline-amber-400",
                  )}
                  role="radiogroup"
                  aria-labelledby={`${idBase}-picture-label`}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={order.coverChoices.layout && order.coverDesign.layout === "grid"}
                    aria-label="All pictures"
                    className={cn(
                      "relative flex aspect-square items-center justify-center overflow-hidden rounded-lg border-2 bg-white text-v2-muted",
                      order.coverChoices.layout && order.coverDesign.layout === "grid" ? "border-v2-primary" : "border-gray-200",
                    )}
                    onClick={() => order.chooseCover({ ...order.coverDesign, layout: "grid" }, { layout: true })}
                  >
                    {order.coverPictures.length > 0 ? (
                      <CoverCollageThumb pictures={order.coverPictures} />
                    ) : (
                      <LayoutGrid className="h-5 w-5" aria-hidden />
                    )}
                    {pictureChosen || order.coverDesign.layout !== "grid" ? null : (
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-v2-navy/75 py-px text-center text-[9px] font-semibold text-white">
                        Shown
                      </span>
                    )}
                  </button>
                  {coverChoices.map((picture, i) => {
                    const on = order.coverChoices.layout && order.coverDesign.layout === "photo" && (order.coverDesign.coverPageId ?? coverChoices[0]?.pageId) === picture.pageId;
                    return (
                      <button
                        key={picture.pageId}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        aria-label={`Picture ${i + 1}`}
                        className={cn("relative aspect-square overflow-hidden rounded-lg border-2", on ? "border-v2-primary" : "border-gray-200")}
                        onClick={() => order.chooseCover(withCoverPhoto(order.coverDesign, picture.pageId), { layout: true })}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={picture.src} alt="" className="h-full w-full object-cover" />
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={order.coverChoices.layout && order.coverDesign.layout === "none"}
                    aria-label="No picture"
                    className={cn(
                      "flex aspect-square items-center justify-center rounded-lg border-2 bg-white text-v2-muted",
                      order.coverChoices.layout && order.coverDesign.layout === "none" ? "border-v2-primary" : "border-gray-200",
                    )}
                    onClick={() => order.chooseCover({ ...order.coverDesign, layout: "none" }, { layout: true })}
                  >
                    <ImageOff className="h-5 w-5" aria-hidden />
                  </button>
                </div>
              </div>
              <button type="button" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-v2-link" onClick={() => setDesignerOpen(true)}>
                <Palette className="h-4 w-4" aria-hidden />
                More cover options
              </button>
              {order.isWalgreens ? (
                <p className="text-xs text-v2-muted">
                  Your cover and back cover print in color. The pages inside stay black and white for coloring.
                </p>
              ) : null}
            </div>
          </Row>
      ) : null}

      {order.isWalgreens && order.signedIn ? (
        <Row
          id={`${idBase}-ship`}
          number={4}
          label={LOCAL_PRINT_COPY.rowLabel}
          summary={order.pickupStore ? `Walgreens, ${order.pickupStore.name}` : LOCAL_PRINT_COPY.findPartner}
          state={stateOf("ship")}
          open={order.formatChosen && openRow === "ship"}
          onToggle={() => toggle("ship")}
          disabled={!order.formatChosen}
        >
          <LocalPrintPartnerPicker
            value={order.pickupStore}
            onChange={(store) => {
              order.choosePickupStore(store);
              onOpenRow(null);
              scrollToAnchor(`${idBase}-next`);
            }}
          />
        </Row>
      ) : null}

      {printed && order.signedIn ? (
        <>
          <Row
            id={`${idBase}-ship`}
            number={5}
            label="Ship to"
            summary={shipSummary}
            state={stateOf("ship")}
            open={order.formatChosen && openRow === "ship"}
            onToggle={() => toggle("ship")}
            disabled={!order.formatChosen}
          >
            <div className="space-y-4">
              <div className="rounded-xl border border-gray-200 bg-v2-bg-subtle/60 p-3">
                <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-v2-navy">
                  <input type="checkbox" className="h-5 w-5" checked={order.isGift} onChange={(e) => order.setGift(e.target.checked)} />
                  <Gift className="h-4 w-4 text-v2-primary" aria-hidden />
                  This is a gift
                </label>
                {order.isGift ? (
                  <div className="mt-2">
                    <label htmlFor={`${idBase}-gift`} className="text-sm font-semibold text-v2-ink">
                      Gift note <span className="font-normal text-v2-muted">(optional)</span>
                    </label>
                    <textarea
                      id={`${idBase}-gift`}
                      className="v2-input mt-1 min-h-24 w-full resize-y"
                      maxLength={GIFT_NOTE_MAX_CHARS}
                      value={order.giftNote}
                      disabled={!order.giftNoteFits && !order.giftNote}
                      onChange={(e) => order.setGiftNote(e.target.value)}
                      placeholder={holiday ? GIFT_NOTE_PLACEHOLDER.christmas : GIFT_NOTE_PLACEHOLDER.neutral}
                    />
                    <p className="mt-1 text-xs text-v2-muted">
                      {order.giftNoteFits
                        ? "Your note prints on the book's first page, so it adds a page to the book and its price."
                        : `This book is already at its ${order.binding.maxPages}-page limit, so there's no room for a note page.`}
                    </p>
                  </div>
                ) : null}
              </div>

              <div>
                <h4 className="text-sm font-semibold text-v2-ink">{order.shipDifferent ? "Billing address" : "Your address"}</h4>
                <p className="text-xs text-v2-muted">
                  {order.shipDifferent ? "The address for your account and receipt." : "Your billing address, and where the printer mails your book."}
                </p>
                <BookShippingAddressForm
                  className="mt-3"
                  value={order.address}
                  onChange={order.updateAddress}
                  errors={order.addressErrors}
                  section={order.shipDifferent ? "billing" : "shipping"}
                  hideContact={order.shipDifferent}
                />
                {order.visibleSuggestion && !order.shipDifferent ? (
                  <BookAddressSuggestion
                    className="mt-3"
                    entered={order.address}
                    suggestion={order.visibleSuggestion}
                    onUse={() => order.answerSuggestion(true)}
                    onKeep={() => order.answerSuggestion(false)}
                  />
                ) : null}
                <label className="mt-3 flex min-h-11 items-center gap-2 text-sm font-semibold text-v2-navy">
                  <input type="checkbox" className="h-5 w-5" checked={order.rememberAddress} onChange={(e) => order.setRememberAddress(e.target.checked)} />
                  Save this address for future orders
                </label>
                <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-v2-navy">
                  <input type="checkbox" className="h-5 w-5" checked={order.shipDifferent} onChange={(e) => order.setShipElsewhere(e.target.checked)} />
                  Ship to a different address
                </label>
              </div>

              {order.shipDifferent ? (
                <div>
                  <h4 className="text-sm font-semibold text-v2-ink">Ship to</h4>
                  <p className="text-xs text-v2-muted">Where the printer should mail your book.</p>
                  <BookShippingAddressForm
                    className="mt-3"
                    idPrefix="ship-to"
                    value={order.shipTo}
                    onChange={order.updateShipTo}
                    errors={order.shipToErrors}
                  />
                  {order.visibleSuggestion ? (
                    <BookAddressSuggestion
                      className="mt-3"
                      entered={order.shipTo}
                      suggestion={order.visibleSuggestion}
                      onUse={() => order.answerSuggestion(true)}
                      onKeep={() => order.answerSuggestion(false)}
                    />
                  ) : null}
                </div>
              ) : null}
              <ShippingSpeedPicker order={order} />
            </div>
          </Row>
        </>
      ) : null}

      {!printed && !order.isWalgreens && order.signedIn ? (
        <p className="border-b border-gray-100 py-3 text-sm text-v2-muted">Delivered as a download in My orders.</p>
      ) : null}

      <div id={`${idBase}-next`} className="scroll-mt-3" aria-hidden />
      {order.signedIn ? (
        <div className="mt-4 rounded-2xl bg-v2-bg-subtle/70 p-4">
          {order.formatChosen && pkgCode && !order.isDigital ? (
            <PackagePriceSummary order={order} onSwitchBack={() => pickFormat(pkgCode.bundle.bindingId, "click")} />
          ) : order.formatChosen && order.purchaseCode ? (
            <CodePriceSummary order={order} />
          ) : order.formatChosen ? (
            <dl className="space-y-1.5 text-sm">
              {order.isWalgreens ? (
                <Money label="Book file for Walgreens" cents={order.quoteCents} loading={order.quoteLoading} />
              ) : order.isDigital ? (
                <Money label="Print-at-home PDF" cents={order.quoteCents} loading={order.quoteLoading} />
              ) : (
                <>
                  <Money label="Book" cents={order.printCents} loading={order.quoteLoading} />
                  {order.shippingChosen ? (
                    <Money label={`Shipping · ${shippingLevelLabel(order.shippingLevel)}`} cents={order.shippingCents} loading={order.quoteLoading} />
                  ) : (
                    <div className="flex items-baseline justify-between">
                      <dt className="text-v2-muted">Shipping</dt>
                      <dd className="text-v2-muted">Choose a speed</dd>
                    </div>
                  )}
                  <Money label="Sales tax" cents={order.taxCents} loading={order.quoteLoading} />
                </>
              )}
              <div className="flex items-baseline justify-between border-t border-gray-200 pt-2">
                <dt className="font-semibold text-v2-ink">Total</dt>
                <dd className="text-lg font-bold tabular-nums text-v2-ink">
                  {order.quoteLoading
                    ? "…"
                    : !order.isDigital && !order.shippingChosen
                      ? "After shipping"
                      : order.quoteCents != null
                        ? formatCredits(order.quoteCents)
                        : "Pending"}
                </dd>
              </div>
              {!order.quoteLoading && (order.isDigital || order.shippingChosen) ? (
                <CreditPaymentLines dueCents={order.dueCents} balanceCents={order.balanceCents} className="pt-1" />
              ) : null}
              {order.isWalgreens ? (
                <p className="pt-1 text-xs text-v2-muted">{WALGREENS_COPY.twoPayments}</p>
              ) : null}
            </dl>
          ) : (
            <p className="text-sm text-v2-muted">Choose a format to see your price.</p>
          )}
          {/* Christmas 2026: the chosen speed's latest date is Dec 24 or later (off from Dec 25). */}
          {!order.isDigital &&
          order.shippingChosen &&
          !order.quoteLoading &&
          mayMissChristmas(order.deliveryEstimate?.max ?? order.deliveryEstimate?.min) ? (
            <ChristmasLateWarning className="mt-3" />
          ) : null}
          {!order.isDigital && order.shippingChosen && order.deliveryEstimate && formatDeliveryRange(order.deliveryEstimate) ? (
            <p className="mt-2 flex items-center gap-1.5 text-sm text-v2-ink">
              <Truck className="h-4 w-4 shrink-0 text-v2-primary" aria-hidden />
              <span>
                <span className="font-semibold">Estimated delivery:</span> {formatDeliveryRange(order.deliveryEstimate)}
                {fasterCount > 0 ? (
                  <>
                    {" "}
                    (
                    <button
                      type="button"
                      className="font-semibold text-v2-link underline underline-offset-2 hover:no-underline"
                      onClick={() => {
                                            onOpenRow("ship");
                        scrollToShippingSpeeds();
                      }}
                    >
                      {fasterShippingPrompt(fasterCount)}
                    </button>
                    )
                  </>
                ) : null}
              </span>
            </p>
          ) : null}
          {!order.isDigital && !order.addressComplete ? (
            <p className="mt-1 text-xs text-v2-muted">
              Shipping, tax and delivery dates are estimated until the address is complete.
            </p>
          ) : !order.isDigital && order.deliveryEstimate ? (
            <p className="mt-1 text-xs text-v2-muted">Delivery dates are the printer&apos;s estimate, not a guarantee.</p>
          ) : null}
          {order.quoteError ? <p className="mt-1 text-xs text-amber-800">{order.quoteError}</p> : null}

        </div>
      ) : null}

      {order.cartId ? (
        <div className="mt-4 text-center text-xs text-v2-muted">
          {confirmDiscard ? (
            <p className="flex flex-wrap items-center justify-center gap-x-2">
              <span>Discard this book? Your pages stay in the album.</span>
              <button
                type="button"
                className="min-h-11 font-semibold text-red-700 underline-offset-2 hover:underline disabled:opacity-50"
                disabled={discarding}
                onClick={() => {
                  setDiscarding(true);
                  void order.discard().finally(() => {
                    setDiscarding(false);
                    setConfirmDiscard(false);
                    onDiscarded?.();
                  });
                }}
              >
                {discarding ? "Discarding…" : "Discard"}
              </button>
              <button type="button" className="min-h-11 font-semibold text-v2-link" onClick={() => setConfirmDiscard(false)}>
                Keep it
              </button>
            </p>
          ) : (
            <>
              Saved to your cart as you go.{" "}
              <button
                type="button"
                className="min-h-11 font-semibold text-v2-muted underline underline-offset-2 hover:text-v2-ink"
                onClick={() => setConfirmDiscard(true)}
              >
                Discard this book
              </button>
            </>
          )}
        </div>
      ) : null}

      {localPrintOpen ? (
        <LocalPrintPartnerModal
          value={order.pickupStore}
          onClose={() => setLocalPrintOpen(false)}
          onDone={(store) => {
            setLocalPrintOpen(false);
            order.choosePickupStore(store);
            proceedFormat("walgreens", "click");
          }}
        />
      ) : null}
      {designerOpen ? (
        <V2Modal icon={<Palette />} title="Cover" onClose={() => setDesignerOpen(false)} maxWidthClass="max-w-3xl">
          <div className="px-4 pb-6 pt-1 sm:px-7">
            <BookCoverDesigner
              design={order.coverDesign}
              onChange={(next) =>
                order.chooseCover(next, {
                  layout: true,
                  title: next.text !== order.coverDesign.text || next.showTitle !== order.coverDesign.showTitle || order.coverChoices.title,
                })
              }
              binding={order.binding}
              pictures={order.coverPictures}
              picturesLoading={order.coverPicturesLoading}
              canUseOriginals={hasOriginalPhotos(order.plan.allPages)}
            />
          </div>
        </V2Modal>
      ) : null}
      {switchTo && pkgCode ? (
        <SwitchBindingModal
          packageBindingId={pkgCode.bundle.bindingId}
          includedPhotos={pkgCode.bundle.includedPages}
          editsPerPhoto={pkgCode.bundle.editsPerPage}
          to={switchTo.id}
          otherPrintCents={otherPrintCents(switchTo.id)}
          packagePrintCents={packagePrintCents}
          onKeep={() => setSwitchTo(null)}
          onSwitch={() => {
            track("package_binding_switched", {
              from: trackFormat(pkgCode.bundle.bindingId),
              to: trackFormat(switchTo.id),
            });
            const pending = switchTo;
            setSwitchTo(null);
            pickFormat(pending.id, pending.via);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Lulu's shipping speeds for this book and address, cheapest first: Standard is chosen until the
 * customer upgrades. Each shows how much more it costs than the current choice and when it should
 * arrive (printing time included). The exact total comes back with the next quote.
 */
function ShippingSpeedPicker({ order }: { order: BookOrder }) {
  const choices = order.shippingChoices;
  if (choices.length < 2) return null;
  // Until the customer picks, nothing is selected and each speed shows its own price.
  const picked = order.shippingChosen;
  const current = picked ? (choices.find((c) => c.level === order.shippingLevel) ?? null) : null;
  // With a purchase code, standard shipping is included and every other speed is priced as extra.
  // A package doesn't include shipping (every speed shows its plain price) unless the customer
  // paid its standard shipping with it.
  const includedLevel =
    order.purchaseCode && (order.purchaseCode.shippingIncluded || order.purchaseCode.shippingPrepaidCents > 0)
      ? order.purchaseCode.bundle.shippingLevel
      : null;
  const included = includedLevel ? (choices.find((c) => c.level === includedLevel) ?? null) : null;
  return (
    <fieldset data-shipping-speed className="scroll-mt-3">
      <legend className="text-sm font-semibold text-v2-ink">Shipping speed</legend>
      <p className="mt-0.5 text-xs text-v2-muted">
        Dates include printing time and are the printer&apos;s estimate{order.addressComplete ? "" : " until your address is complete"}.
      </p>
      <div className="mt-2 grid gap-2" role="radiogroup" aria-label="Shipping speed">
        {choices.map((choice) => {
          const selected = picked && choice.level === order.shippingLevel;
          const diff =
            current && choice.costCents != null && current.costCents != null ? choice.costCents - current.costCents : null;
          const range = formatDeliveryRange({ min: choice.deliveryMin, max: choice.deliveryMax });
          return (
            <button
              key={choice.level}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={order.quoteLoading}
              onClick={() => {
                            order.chooseShippingLevel(choice.level);
              }}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl border-2 px-3 py-2 text-left transition disabled:opacity-60",
                selected ? "border-v2-primary bg-white shadow-[0_0_0_3px_rgb(86_79_208/0.12)]" : "border-gray-200 bg-white hover:border-v2-primary/40",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
                  selected ? "border-v2-primary bg-v2-primary text-white" : "border-gray-300",
                )}
                aria-hidden
              >
                {selected ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-bold text-v2-ink">
                    {choice.label}
                    {choice.service ? <span className="font-normal text-v2-muted"> · {choice.service}</span> : null}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-sm font-semibold tabular-nums",
                      included && choice.level === includedLevel ? "text-v2-success-text" : "text-v2-ink",
                    )}
                  >
                    {included
                      ? choice.level === includedLevel
                        ? "Included"
                        : choice.costCents != null && included.costCents != null
                          ? `+${formatCredits(Math.max(0, choice.costCents - included.costCents))} extra`
                          : "Extra cost"
                      : selected
                      ? "Selected"
                      : !current
                        ? choice.costCents != null
                          ? formatCredits(choice.costCents)
                          : ""
                        : diff == null
                          ? ""
                          : diff > 0 ? `+${formatCredits(diff)}` : diff < 0 ? `−${formatCredits(-diff)}` : "Same price"}
                  </span>
                </span>
                {range ? <span className="mt-0.5 block text-xs text-v2-muted">Arrives {range}</span> : null}
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function ConfirmButton({
  order,
  blocker,
  onConfirm,
  className,
}: {
  order: BookOrder;
  blocker: string | null;
  onConfirm: () => void;
  className?: string;
}) {
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <div className={className}>
      <button type="button" className="v2-btn-primary min-h-12 w-full text-base" disabled={blocker != null} onClick={onConfirm}>
        Review and order
      </button>
      {/* What's still missing is read out, but the steps above already show it on screen. */}
      {blocker ? (
        <p className="sr-only" role="status">
          {blocker}
        </p>
      ) : order.shortfallCents > 0 && (order.balanceCents ?? 0) > 0 ? (
        <p className="mt-1.5 text-center text-xs text-v2-muted">You&apos;ll pay the remaining {formatCredits(order.shortfallCents)} at checkout.</p>
      ) : null}
      <button
        type="button"
        className="mx-auto mt-1 flex min-h-11 items-center gap-1.5 px-3 text-sm font-semibold text-v2-link underline-offset-2 hover:underline"
        onClick={() => setHelpOpen(true)}
      >
        <LifeBuoy className="h-4 w-4" aria-hidden />
        Reach out for support
      </button>
      {helpOpen ? <V2ContactHelpModal onClose={() => setHelpOpen(false)} /> : null}
    </div>
  );
}

/** The included binding while the PDF is picked (purchaseCode is null for the PDF). */
function codeBindingId(order: BookOrder): BookBindingId | null {
  return order.albumPurchaseCode?.bundle.bindingId ?? null;
}

/**
 * The price box for an album with a purchase code. It leads with what the customer pays (nothing,
 * when they keep to what the code includes) and shows the book's own price only as the amount
 * the code covers. Anything extra says why: another binding, more pages, or faster shipping.
 */
function CodePriceSummary({ order }: { order: BookOrder }) {
  const code = order.purchaseCode;
  if (!code) {
    // The PDF isn't part of a code: it is priced and paid like any other purchase.
    return (
      <div className="space-y-2 text-sm">
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-amber-950">
          Your code includes a printed {bindingName(order.albumPurchaseCode!.bundle.bindingId).toLowerCase()}, not the
          print-at-home PDF. The PDF is an extra cost.
        </p>
        <dl>
          <Money label="Print-at-home PDF (extra)" cents={order.quoteCents} loading={order.quoteLoading} />
        </dl>
      </div>
    );
  }
  const included = code.bundle;
  const reasons: string[] = [];
  if (order.bindingId !== included.bindingId) reasons.push(`another binding (a ${bindingName(included.bindingId).toLowerCase()} is included)`);
  if (order.contentCount > included.includedPages) {
    const more = order.contentCount - included.includedPages;
    reasons.push(`${more} more ${more === 1 ? "page" : "pages"} than the ${included.includedPages} included`);
  }
  if (order.shippingLevel !== included.shippingLevel) reasons.push("faster shipping (standard is included)");
  const ready = !order.quoteLoading && order.quoteCents != null && order.dueCents != null;
  const due = order.dueCents ?? 0;
  // The headline is what goes on a card: nothing when credit covers the extra (the rows below show it).
  const onCard = order.balanceCents != null ? order.shortfallCents : due;

  return (
    <div className="space-y-3 text-sm">
      <div
        className={cn(
          "rounded-xl px-3 py-3",
          ready && onCard === 0 ? "bg-emerald-50 text-emerald-950" : "bg-white text-v2-ink",
        )}
        role="status"
      >
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-semibold">You pay</p>
          <p className="text-2xl font-bold tabular-nums">{ready ? formatCredits(onCard) : "…"}</p>
        </div>
        <p className="mt-1 text-xs leading-relaxed opacity-80">
          {!ready
            ? "Checking what your code covers…"
            : due === 0
              ? `Your code ${code.code} pays for this book: printing, standard shipping and tax. You won't be charged.`
              : `Your code ${code.code} pays ${formatCredits(order.coveredCents)} of it. The rest is an extra cost${
                  reasons.length ? ` for ${reasons.join(", ")}` : ""
                }, paid from your account credit. Choose the included options to pay nothing.`}
        </p>
      </div>
      {ready ? (
        <dl className="space-y-1 text-xs text-v2-muted">
          <div className="flex items-baseline justify-between">
            <dt>
              Book, {shippingLevelLabel(order.shippingLevel).toLowerCase()} shipping and tax
            </dt>
            <dd className="tabular-nums">{formatCredits(order.quoteCents!)}</dd>
          </div>
          <div className="flex items-baseline justify-between text-v2-success-text">
            <dt>Paid by code {code.code}</dt>
            <dd className="tabular-nums">−{formatCredits(order.coveredCents)}</dd>
          </div>
          {due > 0 ? (
            <>
              <div className="flex items-baseline justify-between border-t border-gray-200 pt-1 text-v2-ink">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatCredits(due)}</dd>
              </div>
              <CreditPaymentLines dueCents={due} balanceCents={order.balanceCents} />
            </>
          ) : null}
        </dl>
      ) : null}
    </div>
  );
}
