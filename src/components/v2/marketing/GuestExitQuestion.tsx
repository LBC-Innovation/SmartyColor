"use client";

import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { funnel } from "@/lib/funnel/funnel";
import { EXIT_OPTIONS, type ExitAnswer, type ExitWhere } from "@/lib/funnel/steps";

const ASKED_KEY = "cm_exit_q";
const THANKS_MS = 2500;

/** Seconds a guest has to spend before the question appears, by place. */
const DELAY_SECONDS: Record<ExitWhere, number> = { landing: 30, studio: 40 };

function askedBefore(): boolean {
  try {
    return localStorage.getItem(ASKED_KEY) != null;
  } catch {
    return true; // Storage blocked: we couldn't remember the answer, so never ask.
  }
}

function markAsked(answer: ExitAnswer | "shown"): void {
  try {
    localStorage.setItem(ASKED_KEY, answer);
  } catch {
    /* ignore */
  }
}

/**
 * "What's holding you back?" A small card for guests who have been looking for a while without
 * acting: on a landing page, after `DELAY_SECONDS.landing` once half the page is read (tapping a
 * button leaves the page, so it never shows after that); in the studio, after `DELAY_SECONDS.studio` with no photo picked. Asked at most once per
 * browser. One tap answers with a fixed id (stored as a guest funnel step); X closes it.
 *
 * `active` is the caller's "still hasn't acted" condition; the clock only runs while it is true.
 * `ready` is an extra condition checked once the time is up.
 */
export function GuestExitQuestion({ where, active, ready = true }: { where: ExitWhere; active: boolean; ready?: boolean }) {
  const { user, loading } = useAuth();
  const [due, setDue] = useState(false);
  const [show, setShow] = useState(false);
  const [done, setDone] = useState(false);
  const waiting = !loading && !user && active;

  // The clock runs while the guest still hasn't acted; `ready` (say, half the page read) may come later.
  useEffect(() => {
    if (!waiting || due) return;
    const timer = window.setTimeout(() => setDue(true), DELAY_SECONDS[where] * 1000);
    return () => window.clearTimeout(timer);
  }, [waiting, due, where]);

  const shouldShow = due && waiting && ready && !show;
  useEffect(() => {
    if (!shouldShow || askedBefore()) return;
    markAsked("shown");
    funnel("exit_shown", { where });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- shown once, from timers and storage
    setShow(true);
  }, [shouldShow, where]);

  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setShow(false), THANKS_MS);
    return () => window.clearTimeout(t);
  }, [done]);

  // Someone who acts after all (taps a button, picks a photo, signs in) doesn't need the question.
  const visible = show && (done || (!user && active));
  if (!visible) return null;

  function answer(id: ExitAnswer) {
    markAsked(id);
    funnel("exit_answer", { answer: id, where });
    if (id === "dismissed") setShow(false);
    else setDone(true);
  }

  return (
    <aside
      className="fixed inset-x-3 bottom-24 z-40 mx-auto max-w-md rounded-2xl border border-gray-200 bg-white p-4 shadow-lg sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[26rem]"
      aria-labelledby="exit-question-title"
      aria-live="polite"
    >
      {done ? (
        <p className="flex items-center gap-2 text-sm text-v2-ink">
          <Check className="h-5 w-5 shrink-0 text-v2-primary" aria-hidden />
          Thanks! That really helps.
        </p>
      ) : (
        <>
          <button
            type="button"
            onClick={() => answer("dismissed")}
            className="absolute right-1.5 top-1.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-v2-muted hover:bg-gray-100"
            aria-label="Close"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
          <h2 id="exit-question-title" className="pr-10 text-base font-semibold text-v2-ink">
            {where === "studio" ? "Anything stopping you from trying a photo?" : "Quick question: what's holding you back?"}
          </h2>
          <p className="mt-0.5 text-sm text-v2-muted">One tap, no sign-up. It helps a small business get better.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {EXIT_OPTIONS.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => answer(o.id)}
                className="min-h-11 rounded-full border border-gray-200 bg-white px-3.5 text-sm font-medium text-v2-ink transition hover:border-v2-primary/50"
              >
                {o.label}
              </button>
            ))}
          </div>
        </>
      )}
    </aside>
  );
}
