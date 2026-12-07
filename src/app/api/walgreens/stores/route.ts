import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { normalizeZip, WALGREENS_RADIUS_MILES, WALGREENS_RADIUS_OPTIONS } from "@/lib/walgreens/types";
import { searchPhotoStores } from "@/server/walgreens/storeLocator";

/**
 * Walgreens stores with a photo lab near a zip code, for Same Day Print. Signed-in only, so the
 * API key's quota is spent on customers building a book, never on strangers.
 */
export async function POST(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  // Behind a per-account switch (admin → customer → Print locally).
  if (!auth.user.features.walgreensLocal) return jsonError("Not found", 404, "NOT_FOUND");

  const body = (await request.json().catch(() => ({}))) as { zip?: unknown; radiusMiles?: unknown };
  const zip = normalizeZip(body.zip);
  if (!zip) return jsonError("Enter a 5-digit zip code.", 400, "INVALID_ZIP");
  const radius = (WALGREENS_RADIUS_OPTIONS as readonly number[]).includes(body.radiusMiles as number)
    ? (body.radiusMiles as number)
    : WALGREENS_RADIUS_MILES;

  const result = await searchPhotoStores({ zip, radiusMiles: radius });
  if (result.error?.code === "UPSTREAM") return jsonError(result.error.message, 502, result.error.code);
  return jsonResult(result, result.error ? 500 : 200);
}
