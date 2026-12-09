"use client";

import { useEffect, useState, type RefObject } from "react";
import { funnel, funnelOnce } from "@/lib/funnel/funnel";
import { SCROLL_DEPTHS } from "@/lib/funnel/steps";

/** How far down the page the bottom of the screen is, in percent. */
function depthOf(box: HTMLElement | null): number {
  // On desktop the landing page scrolls inside its own box; on phones the window scrolls.
  const el = box && box.scrollHeight > box.clientHeight + 1 ? box : document.documentElement;
  const seen = el === document.documentElement ? window.scrollY + window.innerHeight : el.scrollTop + el.clientHeight;
  return el.scrollHeight > 0 ? Math.min(100, (seen / el.scrollHeight) * 100) : 0;
}

/**
 * Guest funnel steps for a landing page: landing_viewed once per page per session, landing_scrolled
 * at each quarter of the page, and landing_left with the seconds spent and the deepest quarter
 * reached when the page is hidden, closed or left for another screen. Returns the deepest quarter
 * reached so far (0, 25, 50, 75 or 100).
 */
export function useLandingEngagement(scrollBoxRef: RefObject<HTMLElement | null>): number {
  const [maxDepth, setMaxDepth] = useState(0);
  useEffect(() => {
    const path = window.location.pathname;
    funnelOnce("landing_viewed", null, `landing_viewed:${path}`);

    const started = Date.now();
    let visibleMs = 0;
    let visibleSince: number | null = document.visibilityState === "visible" ? started : null;
    let deepest = 0;
    let left = false;

    const onScroll = () => {
      const depth = depthOf(scrollBoxRef.current);
      for (const mark of SCROLL_DEPTHS) {
        if (depth >= mark - 2 && deepest < mark) {
          deepest = mark;
          setMaxDepth(mark);
          funnel("landing_scrolled", { depth: mark });
        }
      }
    };

    const leave = () => {
      if (left) return;
      left = true;
      if (visibleSince != null) visibleMs += Date.now() - visibleSince;
      visibleSince = null;
      // By the time a tap's navigation unmounts this page the address is already the next page's.
      funnel("landing_left", { seconds: Math.round(visibleMs / 1000), depth: deepest }, { now: true, path });
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") leave();
      else if (!left) visibleSince = Date.now();
    };

    const box = scrollBoxRef.current;
    window.addEventListener("scroll", onScroll, { passive: true });
    box?.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("scroll", onScroll);
      box?.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [scrollBoxRef]);
  return maxDepth;
}
