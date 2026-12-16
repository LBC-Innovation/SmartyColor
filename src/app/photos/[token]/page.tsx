import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BookPhotosView } from "@/components/v2/book-photos/BookPhotosView";
import { loadPublicBookPhotos } from "@/server/bookPhotoLinksService";
import { getFriendInvite } from "@/server/referralService";

type Props = { params: Promise<{ token: string }> };

// Turning the page off must take effect on the next request, and image links are short-lived.
export const dynamic = "force-dynamic";

const ROBOTS = { index: false, follow: false, googleBot: { index: false, follow: false, noimageindex: true } };

export const metadata: Metadata = {
  title: "The photos behind this coloring book | Colorful Memories",
  description: "Every page of this coloring book started as a family photo.",
  robots: ROBOTS,
};

/**
 * Where the QR code on a printed book's back cover goes: the photos the book was made from, and an
 * easy way to sign up. A sign-up from here carries the book owner's Share with a friend tags, so
 * both accounts get the friend credit.
 */
export default async function BookPhotosPage({ params }: Props) {
  const { token } = await params;
  const book = await loadPublicBookPhotos(token);
  if (!book) notFound();
  if ("revoked" in book) return <BookPhotosView photos={[]} refCode={null} friendCreditCents={0} revoked />;

  const invite = book.refCode ? await getFriendInvite(book.refCode).catch(() => null) : null;
  return (
    <BookPhotosView
      photos={book.photos}
      refCode={invite?.data ? book.refCode : null}
      friendCreditCents={invite?.data?.friendCreditCents ?? 0}
    />
  );
}
