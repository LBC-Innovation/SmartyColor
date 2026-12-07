"use client";

import { Download, ExternalLink, Info, Loader2, MapPin } from "lucide-react";
import { useState } from "react";
import { WALGREENS_COPY } from "@/content/marketing";
import { track } from "@/lib/track";
import { storeAddressLine, type WalgreensStore } from "@/lib/walgreens/types";

/**
 * What the customer buys from us, the store they picked, the exact steps on Walgreens' site and the
 * pickup caveat. Shown before paying our fee (the overview) and after (the hand-off screen).
 * Never a Walgreens price, never a promised pickup time.
 */
export function WalgreensInstructions({ store, onChangeStore }: { store: WalgreensStore | null; onChangeStore?: () => void }) {
  return (
    <div className="space-y-4 text-left text-sm text-v2-ink">
      <section className="rounded-xl border border-gray-200 p-3">
        <h3 className="font-semibold">{WALGREENS_COPY.buyingHeading}</h3>
        <p className="mt-1 text-v2-muted">{WALGREENS_COPY.buyingBody}</p>
        <p className="mt-2 text-v2-muted">{WALGREENS_COPY.printingBody}</p>
      </section>

      <section className="rounded-xl border border-gray-200 p-3">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-semibold">{WALGREENS_COPY.storeHeadingPicked}</h3>
          {onChangeStore ? (
            <button type="button" className="min-h-11 shrink-0 px-2 text-sm font-semibold text-v2-link" onClick={onChangeStore}>
              Edit
            </button>
          ) : null}
        </div>
        {store ? (
          <p className="mt-1 flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-v2-primary" aria-hidden />
            <span>
              <span className="font-semibold">{store.name}</span>
              <span className="block text-v2-muted">{storeAddressLine(store)}</span>
            </span>
          </p>
        ) : (
          <p className="mt-1 text-v2-muted">No store picked yet.</p>
        )}
        <p className="mt-2 text-xs text-v2-muted">{WALGREENS_COPY.storeRepickNote}</p>
      </section>

      <section>
        <h3 className="font-semibold">{WALGREENS_COPY.stepsHeading}</h3>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5">
          {WALGREENS_COPY.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>

      <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{WALGREENS_COPY.pickupNote}</span>
      </p>
    </div>
  );
}

/**
 * "Download and continue to Walgreens". The Walgreens tab is opened first, inside the click, so the
 * browser treats it as the customer's own action; waiting for the download first gets it blocked as
 * a pop-up. When it is blocked anyway, an "Open Walgreens" link takes its place.
 */
export function WalgreensHandoffButton({
  handoffUrl,
  onDownload,
}: {
  handoffUrl: string;
  /** Starts the PDF download; resolves when it has finished or failed. */
  onDownload: () => Promise<void>;
}) {
  const [downloading, setDownloading] = useState(false);
  const [blocked, setBlocked] = useState(false);

  function onClick() {
    const tab = openHandoffTab(handoffUrl);
    setBlocked(!tab);
    track("walgreens_handoff_clicked", { popup_blocked: tab ? 0 : 1 });
    setDownloading(true);
    void onDownload().finally(() => setDownloading(false));
  }

  return (
    <div className="w-full">
      <button type="button" className="v2-btn-primary min-h-12 w-full text-base" disabled={downloading} onClick={onClick}>
        {downloading ? <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden /> : <Download className="h-5 w-5" aria-hidden />}
        {WALGREENS_COPY.handoffButton}
      </button>
      {blocked ? (
        <p className="mt-2 text-center text-sm text-v2-ink" role="alert">
          {WALGREENS_COPY.popupBlocked}{" "}
          <a
            href={handoffUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1 font-semibold text-v2-link underline underline-offset-2"
          >
            {WALGREENS_COPY.openWalgreens}
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        </p>
      ) : null}
    </div>
  );
}

/** Opens Walgreens in a new tab. Null when the browser blocked it. Must run inside the click. */
export function openHandoffTab(url: string): Window | null {
  // "noopener" makes window.open return null even on success in some browsers, so the opener is
  // cut by hand instead, which still lets a blocked tab be told apart.
  const tab = window.open(url, "_blank");
  if (tab) {
    try {
      tab.opener = null;
    } catch {
      /* cross-origin already: nothing to cut */
    }
  }
  return tab;
}
