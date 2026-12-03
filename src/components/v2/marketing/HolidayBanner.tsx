"use client";

import { useSyncExternalStore } from "react";
import { Gift, X } from "lucide-react";
import { CHRISTMAS_SHIPPING } from "@/content/marketing";

/** Remembered on this device once closed, so it stays closed on every page and later visits. */
const DISMISSED_KEY = "cm-christmas-banner-dismissed-2026";
const DISMISSED_EVENT = "cm-christmas-banner-dismissed";

function subscribe(onChange: () => void) {
  window.addEventListener(DISMISSED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(DISMISSED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function dismiss() {
  try {
    localStorage.setItem(DISMISSED_KEY, "1");
  } catch {
    // Private mode: it still closes for this page.
  }
  window.dispatchEvent(new Event(DISMISSED_EVENT));
}

/**
 * "Ordering for Christmas? Check the arrival dates" bar, with a light sweep (v2-theme.css) and a
 * close button. Callers render it only while christmasNoticesActive() is true (through Dec 24).
 * The server HTML always includes it; a visitor who closed it before sees it drop after hydration.
 */
export function HolidayBanner() {
  const dismissed = useSyncExternalStore(subscribe, readDismissed, () => false);
  if (dismissed) return null;
  return (
    <div className="v2-christmas-banner flex shrink-0 items-center justify-center bg-v2-navy px-4 py-2.5 text-white sm:py-3">
      <p className="flex items-center gap-2 text-center text-xs font-semibold sm:text-sm">
        <Gift className="v2-christmas-banner__icon h-4 w-4 shrink-0" aria-hidden />
        {CHRISTMAS_SHIPPING.banner}
        <button
          type="button"
          onClick={dismiss}
          aria-label={CHRISTMAS_SHIPPING.dismiss}
          className="-my-1.5 ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </p>
    </div>
  );
}

/** Above "Estimated delivery" on the price card, when the chosen speed's latest delivery date is Dec 24 or later. */
export function ChristmasLateWarning({ className = "" }: { className?: string }) {
  return (
    <p
      role="status"
      className={`flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 ${className}`}
    >
      <Gift className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
      {CHRISTMAS_SHIPPING.lateWarning}
    </p>
  );
}
