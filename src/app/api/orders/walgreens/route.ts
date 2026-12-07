import { after } from "next/server";
import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { INSUFFICIENT_CREDITS_CODE } from "@/lib/credits/pricing";
import { attributionFromRequest } from "@/lib/marketing/attribution";
import { createWalgreensBookOrder } from "@/server/digitalBookService";
import { walgreensHandoffUrl } from "@/server/walgreens/storeLocator";
import { saveAttribution } from "@/server/marketing/attributionService";
import { trackPurchaseServer } from "@/server/marketing/serverTrack";

/**
 * Buy the Same Day Print with Walgreens file: charges our fee to the wallet and creates the paid
 * order with the chosen store. Walgreens charges for printing on its own site.
 */
export async function POST(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  // Behind a per-account switch (admin → customer → Print locally).
  if (!auth.user.features.walgreensLocal) return jsonError("Not found", 404, "NOT_FOUND");

  const body = (await request.json().catch(() => ({}))) as {
    projectTitle?: string;
    pages?: unknown;
    coverJpeg?: unknown;
    coverDesign?: unknown;
    store?: unknown;
  };
  const result = await createWalgreensBookOrder({
    userId: auth.user.id,
    contactEmail: auth.user.email,
    projectTitle: (typeof body.projectTitle === "string" ? body.projectTitle.trim().slice(0, 200) : "") || "My coloring book",
    pages: body.pages,
    coverJpeg: body.coverJpeg,
    coverDesign: body.coverDesign,
    store: body.store,
  });

  const code = result.error?.code;
  if (code === INSUFFICIENT_CREDITS_CODE) return jsonError(result.error!.message, 402, code);
  if (
    code === "INVALID_PAGES" ||
    code === "PAGE_LIMIT" ||
    code === "INVALID_STORE" ||
    code === "INVALID_COVER" ||
    code === "FILE_TOO_LARGE"
  ) {
    return jsonError(result.error!.message, 400, code);
  }
  if (code === "NOT_ON_SALE") return jsonError(result.error!.message, 409, code);
  if (code === "NOT_FOUND") return jsonError(result.error!.message, 404, code);
  if (code === "SEEK_PAGES_CHANGED" || code === "WORD_KEY_PAGES_CHANGED") return jsonError(result.error!.message, 409, code);
  if (result.data) {
    const { orderId } = result.data;
    await saveAttribution("book_orders", orderId, attributionFromRequest(request));
    after(() => trackPurchaseServer({ request, orderId, email: auth.user.email }));
    // Where "continue to Walgreens" goes: the affiliate link stays a server setting until now.
    return jsonResult({ data: { ...result.data, handoffUrl: walgreensHandoffUrl() }, error: null }, 201);
  }
  return jsonResult(result, 500);
}
