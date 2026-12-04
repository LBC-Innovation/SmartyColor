import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { renderWordKeyPages, wordKeyPlanForPages } from "@/server/wordKeyService";

/** More pages than any binding holds; keeps a bad request from reading the whole library. */
const MAX_PAGES = 900;

export type WordKeyPreviewData = { pageCount: number; previewImages: string[] };

/**
 * Checkout preview of a book's Word Search answer-key pages. Body `{ pages: [{ revisionId,
 * pageNumber }] }` is the book's photo pages in print order with the page each prints on; the
 * puzzles are read from those exact versions. Asked again whenever the pages change.
 */
export async function POST(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as { pages?: unknown } | null;
  if (!body || !Array.isArray(body.pages) || body.pages.length > MAX_PAGES) {
    return jsonError("pages must be a list of the book's pages", 400);
  }
  const pages: { revisionId: string; pageNumber: number }[] = [];
  for (const raw of body.pages) {
    const p = raw as { revisionId?: unknown; pageNumber?: unknown } | null;
    if (typeof p?.revisionId !== "string" || !p.revisionId || typeof p.pageNumber !== "number") continue;
    pages.push({ revisionId: p.revisionId, pageNumber: p.pageNumber });
  }
  const planned = await wordKeyPlanForPages(auth.user.id, pages);
  if (planned.error) return jsonError(planned.error.message, planned.error.code === "NOT_FOUND" ? 404 : 500, planned.error.code);
  let previewImages: string[] = [];
  if (planned.data!.pageCount > 0) {
    try {
      previewImages = await renderWordKeyPages(planned.data!, 0.3);
    } catch {
      // The page count is what pricing needs; the picture is a courtesy.
    }
  }
  return jsonResult({ data: { pageCount: planned.data!.pageCount, previewImages } satisfies WordKeyPreviewData, error: null });
}
