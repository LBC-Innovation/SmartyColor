import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { bookPhotosUrl, getOwnPhotoLink, setPhotoLinkRevoked } from "@/server/bookPhotoLinksService";

type Params = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function shape(link: { token: string; revoked_at: string | null }) {
  return { url: bookPhotosUrl(link.token), revoked: link.revoked_at !== null };
}

async function ownLink(orderId: string, userId: string) {
  if (!UUID.test(orderId)) return null;
  return getOwnPhotoLink(orderId, userId).catch(() => null);
}

/** Customer: the photos page link printed on this order's back cover, and whether it is turned off. */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const link = await ownLink(id, auth.user.id);
  if (!link) return jsonError("No photos page for this order.", 404, "NOT_FOUND");
  return jsonResult({ data: shape(link), error: null });
}

/** Customer: body { revoked: boolean } turns the photos page off or back on. */
export async function POST(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { revoked?: unknown } | null;
  if (typeof body?.revoked !== "boolean") return jsonError("Say whether to turn the page off or on.", 400);

  const link = await ownLink(id, auth.user.id);
  if (!link) return jsonError("No photos page for this order.", 404, "NOT_FOUND");
  const updated = await setPhotoLinkRevoked(link, body.revoked);
  if (!updated) return jsonError("We couldn't change that. Please try again.", 500);
  return jsonResult({ data: shape(updated), error: null });
}
