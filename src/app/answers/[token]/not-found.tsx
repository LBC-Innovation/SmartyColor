import Link from "next/link";

export default function AnswerKeyNotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 text-center">
      <div className="max-w-sm">
        <h1 className="text-xl font-semibold">We couldn&apos;t find that answer key</h1>
        <p className="mt-2 text-sm text-v2-muted">Check the code on the book&apos;s front page and try again.</p>
        <Link href="/?utm_source=answer_key&utm_medium=qr&utm_campaign=seek_answers_missing" className="v2-btn-primary mt-5 inline-flex">
          Make your own from your photos
        </Link>
      </div>
    </main>
  );
}
