"use client";

import { BookOpen } from "lucide-react";
import { V2Modal } from "@/components/v2/ui/V2Modal";
import { BOOK_PACKAGES } from "@/content/marketing";
import { fillPackageCopy, packageTokens } from "@/lib/bookPackages/copy";
import { formatCredits } from "@/lib/credits/money";
import { BOOK_BINDINGS, getBookFormat, isDigitalFormat, type BookBindingId, type BookFormatId } from "@/lib/print/bookBindings";

/**
 * Asked before a package book is moved somewhere that costs more. Another printed binding still
 * gets what printing the package's own binding costs, so only the difference comes from the
 * wallet; a download or Walgreens file gets nothing toward it. A cheaper or same-priced printed
 * binding is covered in full and needs no question (see packageSwitchNeedsAsking).
 */
export function SwitchBindingModal({
  packageBindingId,
  includedPhotos,
  editsPerPhoto,
  to,
  otherPrintCents,
  packagePrintCents,
  onKeep,
  onSwitch,
}: {
  packageBindingId: BookBindingId;
  includedPhotos: number;
  editsPerPhoto: number;
  to: BookFormatId;
  /** The other format's printing price, when it is known. */
  otherPrintCents: number | null;
  /** What printing the package's own binding costs for this book, when it is known. */
  packagePrintCents: number | null;
  onKeep: () => void;
  onSwitch: () => void;
}) {
  const tokens = packageTokens({ bindingId: packageBindingId, includedPhotos, editsPerPhoto });
  const otherName = isDigitalFormat(to) ? getBookFormat(to).shortLabel : BOOK_BINDINGS[to].shortLabel;
  const values = { ...tokens, otherBindingName: otherName, otherBindingNameLower: bindingNoun(otherName) };
  const body = isDigitalFormat(to)
    ? ((otherPrintCents != null
        ? fillPackageCopy(BOOK_PACKAGES.switchBody, { ...values, otherPrintPrice: formatCredits(otherPrintCents) })
        : null) ?? fillPackageCopy(BOOK_PACKAGES.switchBodyNoPrice, values))
    : ((otherPrintCents != null && packagePrintCents != null
        ? fillPackageCopy(BOOK_PACKAGES.switchBodyUpgrade, {
            ...values,
            otherPrintPrice: formatCredits(otherPrintCents),
            packagePrintPrice: formatCredits(packagePrintCents),
            difference: formatCredits(Math.max(0, otherPrintCents - packagePrintCents)),
          })
        : null) ?? fillPackageCopy(BOOK_PACKAGES.switchBodyUpgradeNoPrice, values));
  return (
    <V2Modal
      onClose={onKeep}
      maxWidthClass="max-w-md"
      icon={<BookOpen />}
      title={fillPackageCopy(BOOK_PACKAGES.switchTitle, values) ?? "Switch binding?"}
      description={body ?? undefined}
    >
      <div className="space-y-4 px-5 pb-6 pt-1 sm:px-7">
        <p className="text-sm text-v2-muted">{BOOK_PACKAGES.switchBody2}</p>
        <div className="flex flex-col gap-2">
          <button type="button" onClick={onKeep} className="v2-btn-primary min-h-11 w-full">
            {fillPackageCopy(BOOK_PACKAGES.switchKeep, values)}
          </button>
          <button type="button" onClick={onSwitch} className="v2-btn-outline min-h-11 w-full">
            {fillPackageCopy(BOOK_PACKAGES.switchConfirm, values)}
          </button>
        </div>
      </div>
    </V2Modal>
  );
}

/** "Spiral bound" → "spiral bound book"; "Paperback" → "paperback". */
export function bindingNoun(shortLabel: string): string {
  return /bound$/i.test(shortLabel) ? `${shortLabel.toLowerCase()} book` : shortLabel.toLowerCase();
}

/**
 * Whether moving a package book to `to` needs the customer's OK: a download or Walgreens file
 * (the package pays nothing toward it), or a printed binding that costs more to print than the
 * package's own (or whose price isn't known yet). A cheaper or same-priced binding is covered.
 */
export function packageSwitchNeedsAsking(
  to: BookFormatId,
  otherPrintCents: number | null,
  packagePrintCents: number | null,
): boolean {
  if (isDigitalFormat(to)) return true;
  if (otherPrintCents == null || packagePrintCents == null) return true;
  return otherPrintCents > packagePrintCents;
}
