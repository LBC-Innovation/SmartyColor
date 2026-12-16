"use client";

import Link from "next/link";

/** Shown when the photos could not be loaded (a hiccup, not a missing link). */
export default function BookPhotosError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 text-center">
      <div className="max-w-sm">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="mt-2 text-sm text-v2-muted">We couldn&apos;t load these photos. Please try again.</p>
        <button type="button" onClick={() => reset()} className="v2-btn-primary mt-5 inline-flex">
          Try again
        </button>
        <div className="mt-3">
          <Link href="/?utm_source=book_photos&utm_medium=qr&utm_campaign=book_photos_error" className="text-sm font-semibold text-v2-link">
            Make your own from your photos
          </Link>
        </div>
      </div>
    </main>
  );
}
