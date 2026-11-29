"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { captureAttribution } from "@/lib/marketing/attribution";
import {
  TRACKING_IDS,
  anyTrackerConfigured,
  bootTrackers,
  hasOptedOut,
  trackPageView,
  urlHasSecrets,
} from "@/lib/track";

/**
 * Loads GA4, Google Ads, Meta Pixel, the TikTok pixel and the Pinterest tag (each only when its
 * id is set), sends a page view on every route change, and records where the visit came from. Nothing loads for visitors who
 * opted out or send Global Privacy Control, or while the URL holds a sign-in secret.
 */
export function Analytics() {
  const pathname = usePathname();
  const [enabled, setEnabled] = useState(false);
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    captureAttribution();
    if (!anyTrackerConfigured() || hasOptedOut() || urlHasSecrets()) return;
    bootTrackers();
    if (lastPath.current !== pathname) {
      lastPath.current = pathname;
      if (!pathname.startsWith("/answers/")) trackPageView();
    }
    // The vendor scripts mount once tracking is allowed on this visit.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEnabled(true);
  }, [pathname]);

  if (!enabled) return null;
  const { ga4, googleAds } = TRACKING_IDS;
  // Answer key addresses are secret: the pixels that read the page address by themselves stay off there.
  const pixelsAllowed = !pathname.startsWith("/answers/");
  const meta = pixelsAllowed ? TRACKING_IDS.meta : null;
  const pinterest = pixelsAllowed ? TRACKING_IDS.pinterest : null;
  // One gtag.js serves GA4 and Google Ads; the TikTok pixel loads its own script from bootTrackers.
  const gtagId = ga4 ?? googleAds;

  return (
    <>
      {gtagId ? <Script src={`https://www.googletagmanager.com/gtag/js?id=${gtagId}`} strategy="afterInteractive" /> : null}
      {meta ? <Script src="https://connect.facebook.net/en_US/fbevents.js" strategy="afterInteractive" /> : null}
      {pinterest ? <Script src="https://s.pinimg.com/ct/core.js" strategy="afterInteractive" /> : null}
    </>
  );
}
