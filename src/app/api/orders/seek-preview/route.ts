import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import type { DigitalBookPage } from "@/lib/orders/types";
import type { SeekPreviewData } from "@/lib/seek/frontItems";
import { renderSeekFrontPreviews, seekFrontItemsForPages } from "@/server/seekFrontPageService";

/** More pages than any binding holds; keeps a bad request from reading the whole library. */
const MAX_PAGES = 900;

/**
 * Checkout preview of a Seek & Find book's front page(s). Body `{ pages: [{ revisionId }] }` is the
 * book's photo pages in print order; the list is read from those exact sheet versions on the
 * server. Asked again whenever the pages or a chosen version change. `projectId` is accepted but
 * unused: the albums are found from the pages.
 */
export async function POST(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;

  const body = (await request.json().catch(() => null)) as { pages?: unknown } | null;
  if (!body || !Array.isArray(body.pages) || body.pages.length > MAX_PAGES) {
    return jsonError("pages must be a list of the book's pages", 400);
  }
  const pages: DigitalBookPage[] = [];
  for (const raw of body.pages) {
    const revisionId = (raw as { revisionId?: unknown } | null)?.revisionId;
    if (typeof revisionId !== "string" || !revisionId) continue;
    pages.push({ kind: "photo", revisionId, rotation: 0 });
  }

  const planned = await seekFrontItemsForPages(auth.user.id, pages);
  if (planned.error) return jsonError(planned.error.message, planned.error.code === "NOT_FOUND" ? 404 : 500, planned.error.code);
  const plan = planned.data!;

  let previewImages: string[] = [];
  if (plan.items.length > 0) {
    try {
      previewImages = await renderSeekFrontPreviews({ title: plan.title, items: plan.items });
    } catch {
      // The list and page count are what pricing needs; the picture is a courtesy.
      previewImages = [];
    }
  }
  return jsonResult({
    data: {
      difficulty: plan.difficulty,
      title: plan.title,
      items: plan.items.map(({ itemId, name, count }) => ({ itemId, name, count })),
      frontPageCount: plan.frontPageCount,
      previewImages,
    } satisfies SeekPreviewData,
    error: null,
  });
}
