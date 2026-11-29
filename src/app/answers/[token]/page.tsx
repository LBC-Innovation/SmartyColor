import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AnswerKeyView } from "@/components/v2/answers/AnswerKeyView";
import { loadPublicAnswerKey } from "@/server/seekAnswerKeyPublic";

type Props = {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// Turning the link off must take effect on the next request, and image links are short-lived.
export const dynamic = "force-dynamic";

const ROBOTS = { index: false, follow: false, googleBot: { index: false, follow: false, noimageindex: true } };

export const metadata: Metadata = {
  title: "Answer key | Colorful Memories",
  robots: ROBOTS,
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Where the footer button goes: the landing page, tagged as coming from an answer key. */
function makeYourOwnHref(search: Record<string, string | string[] | undefined>): string {
  const params = new URLSearchParams();
  params.set("utm_source", "answer_key");
  params.set("utm_medium", first(search.utm_medium)?.slice(0, 40) || "qr");
  params.set("utm_campaign", first(search.utm_campaign)?.slice(0, 60) || "seek_answers");
  return `/?${params.toString()}`;
}

/** A Seek & Find book's answer key: where each hidden item is, revealed one at a time. */
export default async function AnswerKeyPage({ params, searchParams }: Props) {
  const { token } = await params;
  const search = await searchParams;
  const key = await loadPublicAnswerKey(token);
  if (!key) notFound();
  const href = makeYourOwnHref(search);

  if ("revoked" in key) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-4 text-center">
        <div className="max-w-sm">
          <h1 className="text-xl font-semibold">This answer key is no longer available.</h1>
          <p className="mt-2 text-sm text-v2-muted">The person who made the book turned it off.</p>
          <Link href={href} className="v2-btn-primary mt-5 inline-flex">
            Make your own coloring book from your photos
          </Link>
        </div>
      </main>
    );
  }

  return <AnswerKeyView data={key} makeYourOwnHref={href} />;
}
