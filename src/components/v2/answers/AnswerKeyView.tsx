"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { AnswerSheet } from "@/components/v2/answers/AnswerSheet";
import { track } from "@/lib/track";
import type { PublicAnswerKey } from "@/server/seekAnswerKeyPublic";

type Props = { data: PublicAnswerKey; makeYourOwnHref: string };

/** The public answer key: item grid, then every page that hides something, one reveal at a time. */
export function AnswerKeyView({ data, makeYourOwnHref }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  // Revealed finds as "pageNumber:index".
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const pagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Public pages aren't in page_views (signed-in only), so count the scan as an analytics event.
    const medium = new URLSearchParams(window.location.search).get("utm_medium") === "qr" ? "qr" : "other";
    track("seek_answers_viewed", { medium });
  }, []);

  const nameById = useMemo(() => new Map(data.items.map((i) => [i.itemId, i.name])), [data.items]);
  const pages = useMemo(
    () => (selected ? data.pages.filter((p) => p.finds.some((f) => f.itemId === selected)) : data.pages),
    [data.pages, selected],
  );

  function pickItem(itemId: string) {
    const next = selected === itemId ? null : itemId;
    setSelected(next);
    if (next) requestAnimationFrame(() => pagesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  function toggle(key: string) {
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleAll(pageNumber: number, count: number) {
    setRevealed((prev) => {
      const keys = Array.from({ length: count }, (_, i) => `${pageNumber}:${i}`);
      const allOn = keys.every((k) => prev.has(k));
      const next = new Set(prev);
      for (const k of keys) {
        if (allOn) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  }

  return (
    <main className="px-4 py-6 sm:py-10">
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <Link href={makeYourOwnHref} aria-label="Colorful Memories" className="self-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/wordmark.svg" alt="Colorful Memories" width={220} height={27} className="h-6 w-auto" />
        </Link>

        <header className="text-center">
          <h1 className="text-2xl font-semibold">{data.title}</h1>
          <p className="mt-1 text-sm text-v2-muted">Here&apos;s where everything is hiding.</p>
        </header>

        <section aria-label="Things to find">
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {data.items.map((item) => {
              const on = selected === item.itemId;
              return (
                <li key={item.itemId}>
                  <button
                    type="button"
                    onClick={() => pickItem(item.itemId)}
                    aria-pressed={on}
                    className={`flex w-full flex-col items-center gap-1 rounded-xl border bg-white p-2 text-center text-xs font-medium transition ${
                      on ? "border-v2-link ring-2 ring-v2-link" : "border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.imageUrl} alt="" className="aspect-square w-full rounded-lg object-contain" />
                    ) : (
                      <span className="aspect-square w-full rounded-lg bg-gray-100" aria-hidden />
                    )}
                    <span className="line-clamp-2">{item.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-center text-xs text-v2-muted">Tap something to see which pages it&apos;s on.</p>
        </section>

        <div ref={pagesRef} className="scroll-mt-4 flex flex-col gap-5">
          {selected ? (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2 text-sm">
              <span>
                Showing pages with <strong>{nameById.get(selected)}</strong>
              </span>
              <button type="button" onClick={() => setSelected(null)} className="font-semibold text-v2-link">
                Show all pages
              </button>
            </div>
          ) : null}

          {pages.length === 0 ? <p className="text-center text-sm text-v2-muted">Nothing is hiding on these pages.</p> : null}

          {pages.map((page) => {
            const keys = page.finds.map((_, i) => `${page.pageNumber}:${i}`);
            const allOn = keys.every((k) => revealed.has(k));
            const counts = new Map<string, number>();
            return (
              <section key={page.pageNumber} className="rounded-2xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h2 className="text-base font-semibold">Page {page.pageNumber}</h2>
                  <button
                    type="button"
                    onClick={() => toggleAll(page.pageNumber, page.finds.length)}
                    className="v2-btn-outline v2-btn-sm inline-flex items-center gap-1.5"
                  >
                    {allOn ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
                    {allOn ? "Hide all" : "Show all"}
                  </button>
                </div>

                <AnswerSheet
                  imageUrl={page.imageUrl}
                  rotation={page.rotation}
                  mirrored={page.mirrored}
                  alt={`Page ${page.pageNumber}`}
                  rings={page.finds.map((f, i) => ({
                    key: keys[i],
                    box: f.box,
                    visible: revealed.has(keys[i]),
                    dim: selected !== null && f.itemId !== selected,
                  }))}
                />

                <ul className="mt-3 flex flex-wrap gap-2">
                  {page.finds.map((f, i) => {
                    const name = nameById.get(f.itemId) ?? "Something";
                    const n = (counts.get(f.itemId) ?? 0) + 1;
                    counts.set(f.itemId, n);
                    const dupes = page.finds.filter((x) => x.itemId === f.itemId).length > 1;
                    const on = revealed.has(keys[i]);
                    return (
                      <li key={keys[i]}>
                        <button
                          type="button"
                          onClick={() => toggle(keys[i])}
                          aria-pressed={on}
                          className={`rounded-full border px-3 py-1.5 text-sm font-medium transition ${
                            on ? "border-v2-link bg-v2-link text-white" : "border-gray-300 bg-white hover:border-gray-400"
                          }`}
                        >
                          {on ? name : `Show me ${name}`}
                          {dupes ? ` (${n})` : ""}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>

        <footer className="flex flex-col items-center gap-2 pb-4 text-center">
          <p className="text-sm text-v2-muted">Loved the hunt?</p>
          <Link href={makeYourOwnHref} className="v2-btn-primary inline-flex">
            Make your own coloring book from your photos
          </Link>
        </footer>
      </div>
    </main>
  );
}
