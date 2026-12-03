"use client";

import { Check, Copy, NotebookPen, Square } from "lucide-react";
import { BOOK_PACKAGES } from "@/content/marketing";
import { formatCredits } from "@/lib/credits/money";
import { cn } from "@/lib/cn";
import type { BookOrder, PageBacks } from "@/components/v2/studio/order/useBookOrder";

/**
 * What goes on the back of each page: blank, lined for journaling or notes, or another picture
 * (both sides printed, which costs less but lets markers bleed through). Nothing is picked for the
 * customer; the book can't be ordered until they choose.
 */
export function BlankBacksOption({ order, className, onChosen }: { order: BookOrder; className?: string; onChosen?: () => void }) {
  const picked: PageBacks | null = !order.backsChosen
    ? null
    : !order.blankBacksChoice
      ? "both"
      : order.linedBacks
        ? "lined"
        : "blank";
  const extra = order.blankBacksExtraCents;
  // A package is bought on the promise that each photo gets its own page with a blank back.
  const packageLocked = order.albumPurchaseCode?.source === "package" && !order.isDigital && order.bindingId === order.albumPurchaseCode.bundle.bindingId;
  const backsIncluded = packageLocked || order.purchaseCode?.bundle.backsIncluded === true;
  // Blank and lined backs print the same sheets; printing both sides uses half as many, so it costs less.
  const bothSidesPrice = backsIncluded || extra == null || extra <= 0 ? null : `Saves ${formatCredits(extra)}.`;
  // The other way may not suit the chosen format: halving or doubling the sheets can cross its limits.
  const formatNote =
    order.formatChosen && !order.isDigital && !order.otherBacksFits
      ? order.blankBacksChoice
        ? `Printed on both sides, your pages are too few for a ${order.binding.shortLabel.toLowerCase()}.`
        : `With blank or lined backs a ${order.binding.shortLabel.toLowerCase()} holds up to ${Math.floor(order.binding.maxPages / 2)} pages.`
      : null;

  const choices: { id: PageBacks; label: string; hint: string; price: string | null; Icon: typeof Square; disabled?: boolean; recommended?: boolean }[] = [
    {
      id: "blank",
      label: "Blank backs",
      hint: "Each picture prints on its own sheet, so markers can't bleed through onto the next one.",
      price: null,
      Icon: Square,
      recommended: true,
    },
    {
      id: "lined",
      label: "Lined backs",
      hint: "Each picture on its own sheet, with writing lines on the back for a journal or notes.",
      price: null,
      Icon: NotebookPen,
    },
    {
      id: "both",
      label: "Print on both sides",
      hint: packageLocked ? BOOK_PACKAGES.orderBlankBacksLocked : "Pictures print on both sides of the paper, so markers can bleed through.",
      price: bothSidesPrice,
      Icon: Copy,
      disabled: packageLocked,
    },
  ];

  return (
    <div className={className}>
      <p className="text-sm font-semibold text-v2-ink">What goes on the back of each page?</p>
      <p className="mb-2 text-xs text-v2-muted">
        {order.purchaseCode?.bundle.backsIncluded && !packageLocked ? "Blank or lined backs are included with your code." : "Choose one to continue."}
      </p>
      <div className="space-y-2" role="radiogroup" aria-label="Back of each page">
        {choices.map(({ id, label, hint, price, Icon, disabled, recommended }) => {
          const selected = picked === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => {
                order.chooseBacks(id);
                onChosen?.();
              }}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50",
                selected ? "border-v2-primary bg-v2-primary-light/60" : "border-gray-200 bg-white hover:border-v2-primary/40",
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
                <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-v2-navy">
                  <Icon className="h-4 w-4 shrink-0 text-v2-muted" aria-hidden />
                  {label}
                  {recommended ? (
                    <span className="rounded-full bg-v2-primary-light px-1.5 py-0.5 text-[10px] font-semibold text-v2-link">Recommended</span>
                  ) : null}
                </span>
                <span className="mt-0.5 block text-xs leading-snug text-v2-muted">
                  {hint}
                  {price ? <span className="font-semibold text-v2-navy"> {price}</span> : null}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {formatNote ? <p className="mt-2 text-xs leading-snug text-amber-800">{formatNote}</p> : null}
    </div>
  );
}
