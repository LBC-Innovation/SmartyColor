"use client";

import { useSyncExternalStore } from "react";
import { Gift, X } from "lucide-react";
import { WELCOME_GIFT } from "@/content/marketing";
import { useAuth } from "@/context/AuthContext";
import { welcomeGiftLastDay } from "@/lib/credits/welcomeGift";
import { fillCopy } from "@/lib/marketing/copy";

/** Per account, remembered on this device once closed, so it stays closed on every page and later visits. */
const dismissedKey = (userId: string) => `cm-welcome-gift-banner-dismissed-${userId}`;
const DISMISSED_EVENT = "cm-welcome-gift-banner-dismissed";

function subscribe(onChange: () => void) {
  window.addEventListener(DISMISSED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(DISMISSED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readDismissed(userId: string | undefined): boolean {
  if (!userId) return true;
  try {
    return localStorage.getItem(dismissedKey(userId)) === "1";
  } catch {
    return false;
  }
}

function dismiss(userId: string) {
  try {
    localStorage.setItem(dismissedKey(userId), "1");
  } catch {
    // Private mode: it still closes for this page.
  }
  window.dispatchEvent(new Event(DISMISSED_EVENT));
}

/**
 * "Welcome to Colorful Memories! Use your free credits by …" bar at the top of every app page, for a
 * signed-in account whose sign-up gift still has something left. Shows until the account closes it
 * on this device, and drops on its own once the gift is used up or expired.
 */
export function WelcomeGiftBanner() {
  const { user } = useAuth();
  const userId = user?.id;
  const dismissed = useSyncExternalStore(subscribe, () => readDismissed(userId), () => true);
  const gift = user?.welcomeGift;
  // The gift is spent first, so spending since /me was loaded comes off it.
  if (!user || !gift || dismissed || Math.min(gift.unusedCents, user.creditsBalanceCents) <= 0) return null;
  const text = fillCopy(WELCOME_GIFT.banner, { date: welcomeGiftLastDay(gift.expiresAt) });
  if (!text) return null;
  return (
    <div className="flex shrink-0 items-center justify-center bg-v2-primary px-4 py-2.5 text-white sm:py-3" role="status">
      <p className="flex items-center gap-2 text-center text-xs font-semibold sm:text-sm">
        <Gift className="h-4 w-4 shrink-0" aria-hidden />
        {text}
        <button
          type="button"
          onClick={() => dismiss(user.id)}
          aria-label={WELCOME_GIFT.dismiss}
          className="-my-1.5 ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </p>
    </div>
  );
}
