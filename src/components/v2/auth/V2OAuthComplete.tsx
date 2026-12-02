"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { SIGNED_IN_HOME } from "@/components/v2/nav-config";
import { V2AuthHeading, V2AuthShell } from "@/components/v2/auth/V2AuthShell";
import { SOCIAL_SIGN_IN } from "@/content/marketing";
import { firstAlbumDestination } from "@/lib/v2/firstAlbum";
import { track } from "@/lib/track";

/**
 * Where Google / Facebook sign-in ends. The server already holds the session (in a cookie only
 * /api/auth/oauth can read); pick it up once, store it like a password sign-in, then move on.
 */
export function V2OAuthComplete() {
  const router = useRouter();
  const { completeOAuthSignIn } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    // Strict mode runs effects twice in dev; the session can only be taken once.
    if (started.current) return;
    started.current = true;
    void (async () => {
      const result = await completeOAuthSignIn();
      if ("error" in result) {
        setError(result.error);
        return;
      }
      const { handoff } = result;
      let destination: string;
      if (handoff.mode === "link") {
        destination = `/account?linked=${handoff.provider}`;
      } else if (handoff.isNewAccount) {
        track("sign_up", { method: handoff.provider });
        // Same as an email sign-up: a new account starts by choosing its book (unless it came for an invite or page).
        destination = await firstAlbumDestination(handoff.next);
      } else {
        destination = handoff.next ?? SIGNED_IN_HOME;
      }
      router.replace(destination);
      router.refresh();
    })();
  }, [completeOAuthSignIn, router]);

  return (
    <V2AuthShell>
      <div className="v2-auth-card w-full max-w-md p-6 text-center sm:p-8">
        {error ? (
          <>
            <V2AuthHeading className="v2-brand-title text-2xl text-v2-ink">
              {SOCIAL_SIGN_IN.finishingFailedTitle}
            </V2AuthHeading>
            <p role="alert" className="mt-3 text-sm leading-relaxed text-v2-muted">
              {error}
            </p>
            <Link href="/sign-in" className="v2-btn-primary mt-6 min-h-11 w-full py-3">
              {SOCIAL_SIGN_IN.tryAgain}
            </Link>
          </>
        ) : (
          <div role="status" className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-v2-primary" aria-hidden />
            <p className="text-base font-semibold text-v2-ink">{SOCIAL_SIGN_IN.finishingTitle}</p>
          </div>
        )}
      </div>
    </V2AuthShell>
  );
}
