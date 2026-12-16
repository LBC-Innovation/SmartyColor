import Link from "next/link";

export default function BookPhotosNotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 text-center">
      <div className="max-w-sm">
        <h1 className="text-xl font-semibold">We couldn&apos;t find these photos</h1>
        <p className="mt-2 text-sm text-v2-muted">Scan the QR code on the back of the book again.</p>
        <Link href="/?utm_source=book_photos&utm_medium=qr&utm_campaign=book_photos_missing" className="v2-btn-primary mt-5 inline-flex">
          Make your own coloring book from your photos
        </Link>
      </div>
    </main>
  );
}
