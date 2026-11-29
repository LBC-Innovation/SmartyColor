import { NextResponse } from "next/server";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { getSeekItems } from "@/server/seekItemsService";
import { signedReadUrls } from "@/server/storage/libraryFiles";

const MAX_IDS = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** GET ?ids=a,b,c: names and picture links for the Seek & Find items hidden on a page. */
export async function GET(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const raw = new URL(request.url).searchParams.get("ids") ?? "";
  const ids = [...new Set(raw.split(",").map((s) => s.trim()).filter((s) => UUID.test(s)))].slice(0, MAX_IDS);
  if (ids.length === 0) return NextResponse.json({ data: [], error: null });
  try {
    // Draft items never show to customers; retired ones can still be on pages.
    const items = (await getSeekItems(ids)).filter((i) => i.status === "approved" || i.status === "retired");
    const paths = items.map((i) => i.storagePath).filter((p): p is string => Boolean(p));
    const urls = paths.length > 0 ? await signedReadUrls(paths) : new Map<string, string>();
    const data = items.map((i) => ({
      id: i.id,
      name: i.name,
      imageUrl: (i.storagePath && urls.get(i.storagePath)) || null,
    }));
    return NextResponse.json({ data, error: null });
  } catch (e) {
    return NextResponse.json(
      { data: null, error: { message: e instanceof Error ? e.message : "Could not load items" } },
      { status: 500 },
    );
  }
}
