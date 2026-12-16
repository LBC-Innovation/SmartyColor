"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Gift, X } from "lucide-react";
import { hasSessionToken } from "@/lib/api/client";
import { withNextParam } from "@/lib/auth/nextPath";
import { captureAttribution } from "@/lib/marketing/attribution";
import { formatUsd } from "@/lib/marketing/copy";
import { friendTagsFor } from "@/lib/marketing/friendLink";

export type BookPhoto = { id: string; url: string; width: number | null; height: number | null };

const AFTER_SIGN_UP = "/studio";
const noop = () => () => {};

/**
 * The book owner's Share with a friend tags (ref + utm_campaign=share_with_a_friend,
 * utm_content=book), or untagged "book_photos" tags when the owner has no code. The database
 * credits both accounts only for the friend tags (grant_friend_signup_credit, migration 0040).
 */
function bookTags(refCode: string | null): Record<string, string> {
  const friend = refCode ? friendTagsFor(refCode, new URLSearchParams({ v: "book" })) : null;
  return friend ?? { utm_source: "book_photos", utm_medium: "qr", utm_campaign: "book_photos" };
}

function hrefWithTags(path: string, tags: Record<string, string>): string {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  for (const [k, v] of Object.entries(tags)) params.set(k, v);
  return `${base}?${params.toString()}`;
}

/**
 * The photos a printed book was made from, reached through the QR code on its back cover, with an
 * easy way to sign up. The owner's referral tags go into the attribution cookie on arrival and onto
 * the sign-up link, so the account that follows earns both people the friend credit.
 */
export function BookPhotosView({
  photos,
  refCode,
  friendCreditCents,
  revoked = false,
}: {
  photos: BookPhoto[];
  refCode: string | null;
  friendCreditCents: number;
  revoked?: boolean;
}) {
  // Server render and first paint assume a visitor; the stored session decides after hydration.
  const signedIn = useSyncExternalStore(noop, hasSessionToken, () => false);
  const [open, setOpen] = useState<number | null>(null);
  // The sticky sign-up bar steps aside once the full sign-up card is on screen.
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardInView, setCardInView] = useState(false);
  const tags = bookTags(refCode);

  useEffect(() => {
    const card = cardRef.current;
    if (!card || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setCardInView(entry.isIntersecting), { threshold: 0.2 });
    observer.observe(card);
    return () => observer.disconnect();
  }, []);

  // The QR code is kept short (no tags) so it scans easily: put the tags on the address before the
  // visit is recorded, unless the link already carried a ref of its own.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("ref")) return;
    for (const [k, v] of Object.entries(bookTags(refCode))) url.searchParams.set(k, v);
    window.history.replaceState(window.history.state, "", url.toString());
    captureAttribution();
  }, [refCode]);

  const credit = refCode && friendCreditCents > 0 ? formatUsd(friendCreditCents) : null;
  const signUpHref = hrefWithTags(withNextParam("/sign-up", AFTER_SIGN_UP), tags);
  const signInHref = hrefWithTags(withNextParam("/sign-in", AFTER_SIGN_UP), tags);
  const homeHref = hrefWithTags("/", tags);

  const signUp = signedIn ? (
    <section className="v2-panel w-full p-5 text-center sm:p-6">
      <h2 className="text-lg font-semibold text-v2-ink">Make a book from your own photos</h2>
      <p className="mt-1 text-sm leading-relaxed text-v2-muted">Turn your family photos into coloring pages like these.</p>
      <Link href="/studio" className="v2-btn-primary mt-4 inline-flex min-h-11">
        Open my albums
      </Link>
    </section>
  ) : (
    <section className="v2-panel w-full p-5 text-center sm:p-6">
      {credit ? (
        <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-v2-primary-light text-v2-primary">
          <Gift className="h-5 w-5" aria-hidden />
        </span>
      ) : null}
      <h2 className="text-lg font-semibold text-v2-ink">Make a coloring book from your own photos</h2>
      <p className="mt-1 text-sm leading-relaxed text-v2-muted">
        Colorful Memories turns family photos into coloring pages your kids will recognize. Print them at home or order a
        book like this one.
      </p>
      {credit ? (
        <p className="mt-3 text-sm font-semibold text-v2-success-text">Create a free account and get {credit} of credit.</p>
      ) : null}
      <Link href={signUpHref} className="v2-btn-primary mt-4 inline-flex min-h-11 w-full justify-center py-3 sm:w-auto sm:px-8">
        {credit ? `Sign up and get ${credit}` : "Create a free account"}
      </Link>
      <p className="mt-3 text-sm text-v2-muted">
        Already have one?{" "}
        <Link href={signInHref} className="font-semibold text-v2-link underline-offset-2 hover:underline">
          Sign in
        </Link>
      </p>
    </section>
  );

  return (
    <main className="px-4 pb-24 pt-6 sm:pb-24 sm:pt-10">
      <div className="mx-auto flex max-w-4xl flex-col items-center gap-6">
        <Link href={homeHref} aria-label="Colorful Memories">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/wordmark.svg" alt="Colorful Memories" width={220} height={27} className="h-6 w-auto" />
        </Link>

        {revoked || photos.length === 0 ? (
          <div className="max-w-md text-center">
            <h1 className="v2-brand-title text-2xl text-v2-ink sm:text-3xl">These photos aren&apos;t available</h1>
            <p className="mt-2 text-sm text-v2-muted">
              {revoked
                ? "The person who made this book turned this page off."
                : "The photos this book was made from have been removed."}
            </p>
          </div>
        ) : (
          <>
            <div className="max-w-xl text-center">
              <h1 className="v2-brand-title text-2xl text-v2-ink sm:text-3xl">The photos behind this coloring book</h1>
              <p className="mt-2 text-base leading-relaxed text-v2-muted">
                Every page in this book started as one of these {photos.length === 1 ? "photo" : `${photos.length} photos`}.
              </p>
            </div>
            <PhotoGrid photos={photos} onOpen={setOpen} />
          </>
        )}

        <div ref={cardRef} className="w-full max-w-xl">
          {signUp}
        </div>
      </div>

      {!signedIn && photos.length > 0 && !revoked ? (
        <div
          className={`fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur transition-transform duration-200 ${
            cardInView || open !== null ? "translate-y-full" : "translate-y-0"
          }`}
          aria-hidden={cardInView || open !== null}
        >
          <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
            <p className="text-sm font-medium leading-snug text-v2-ink">
              {credit ? `Make your own book. Get ${credit} free.` : "Make a coloring book from your own photos."}
            </p>
            <Link
              href={signUpHref}
              tabIndex={cardInView || open !== null ? -1 : undefined}
              className="v2-btn-primary inline-flex min-h-11 shrink-0 items-center px-5"
            >
              Sign up
            </Link>
          </div>
        </div>
      ) : null}

      {open !== null && photos[open] ? (
        <Lightbox photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      ) : null}
    </main>
  );
}

function PhotoGrid({ photos, onOpen }: { photos: BookPhoto[]; onOpen: (index: number) => void }) {
  return (
    <ul className="w-full columns-2 gap-3 sm:columns-3" aria-label="Photos">
      {photos.map((photo, i) => (
        <li key={photo.id} className="mb-3 break-inside-avoid">
          <button
            type="button"
            onClick={() => onOpen(i)}
            className="block w-full overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-black/5 transition hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-primary"
            aria-label={`View photo ${i + 1} of ${photos.length}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo.url}
              alt=""
              loading={i < 6 ? "eager" : "lazy"}
              width={photo.width ?? undefined}
              height={photo.height ?? undefined}
              className="h-auto w-full"
            />
          </button>
        </li>
      ))}
    </ul>
  );
}

function Lightbox({
  photos,
  index,
  onIndex,
  onClose,
}: {
  photos: BookPhoto[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
}) {
  const count = photos.length;
  const step = useCallback((by: number) => onIndex((index + by + count) % count), [index, count, onIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose, step]);

  const photo = photos[index];
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Photo ${index + 1} of ${count}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
      onClick={onClose}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photo.url}
        alt=""
        className="max-h-full max-w-full rounded-lg object-contain"
        onClick={(e) => e.stopPropagation()}
      />
      <button
        type="button"
        onClick={onClose}
        className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
        aria-label="Close"
      >
        <X className="h-6 w-6" aria-hidden />
      </button>
      {count > 1 ? (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              step(-1);
            }}
            className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
            aria-label="Previous photo"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              step(1);
            }}
            className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
            aria-label="Next photo"
          >
            <ChevronRight className="h-6 w-6" aria-hidden />
          </button>
          <p className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-3 py-1 text-sm text-white">
            {index + 1} / {count}
          </p>
        </>
      ) : null}
    </div>
  );
}
