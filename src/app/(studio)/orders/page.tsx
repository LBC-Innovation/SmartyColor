import { V2MyOrdersStudio } from "@/components/v2/orders/V2MyOrdersStudio";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ album?: string | string[] }> };

/** All orders, or with ?album=<id> only the books made from that album (the home page's "Ordered" tiles). */
export default async function MyOrdersPage({ searchParams }: Props) {
  const { album } = await searchParams;
  const albumId = typeof album === "string" && album.trim() ? album.trim() : null;
  return <V2MyOrdersStudio albumId={albumId} />;
}
