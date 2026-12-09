"use client";

import { useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { recordSiteVisit } from "@/lib/api/client";
import { setFunnelSignedIn } from "@/lib/funnel/funnel";

const KEY = "cm_visit";

/** Hostname of document.referrer when it's another site, else null. */
function referrerHost(): string | null {
  try {
    if (!document.referrer) return null;
    const host = new URL(document.referrer).hostname.toLowerCase();
    return host.replace(/^www\./, "") === window.location.hostname.toLowerCase().replace(/^www\./, "") ? null : host;
  } catch {
    return null;
  }
}

/** Sends this session's visit for `who` ("guest" or an account id) unless it was already sent. */
function sendVisitOnce(who: string): void {
  try {
    const sent = (sessionStorage.getItem(KEY) ?? "").split(",").filter(Boolean);
    if (sent.includes(who)) return;
    sessionStorage.setItem(KEY, [...sent, who].join(","));
  } catch {
    // Storage blocked: the server's 30-minute window still keeps this to one row.
  }
  void recordSiteVisit({ path: window.location.pathname, search: window.location.search, referrer: referrerHost() });
}

/**
 * Records one visit per browser session for the admin Visitors report: once as a guest, and once
 * more after signing in (so the account gets a last known location). Waits for the session check
 * so a signed-in visitor isn't first counted as a guest. The server adds the address and location.
 */
export function VisitTracker() {
  const { user, loading } = useAuth();
  const who = user?.id ?? "guest";

  useEffect(() => {
    if (!loading) sendVisitOnce(who);
  }, [loading, who]);

  // The guest funnel holds its steps until it knows whether this is a guest.
  useEffect(() => {
    if (!loading) setFunnelSignedIn(Boolean(user));
  }, [loading, user]);

  return null;
}

/**
 * For pages outside the app shell (shared pages), which have no session context. The request
 * still carries a stored session, so the server files it under the account when there is one.
 */
export function StandaloneVisitTracker() {
  useEffect(() => sendVisitOnce("standalone"), []);
  return null;
}
