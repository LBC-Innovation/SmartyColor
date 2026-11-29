import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/respond";
import { isSeekItemStatus } from "@/components/v2/admin/seek-items/types";
import { getSeekItemForAdmin, setSeekItemStatus, updateSeekItem } from "@/server/seekItemsService";
import { errorMessage, seekItemsAdmin, toAdminSeekItem } from "@/app/api/admin/seek-items/auth";

type Params = { params: Promise<{ id: string }> };

/** Rename, retag, approve, retire or send an item back to draft. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await seekItemsAdmin(request);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as {
    name?: unknown;
    tags?: unknown;
    status?: unknown;
  } | null;
  if (!body) return jsonError("Invalid JSON body", 400);
  if (body.name !== undefined && typeof body.name !== "string") return jsonError("name must be text", 400);
  if (body.tags !== undefined && !(Array.isArray(body.tags) && body.tags.every((t) => typeof t === "string"))) {
    return jsonError("tags must be a list of words", 400);
  }
  if (body.status !== undefined && !isSeekItemStatus(body.status)) return jsonError("Unknown status", 400);

  try {
    if (body.name !== undefined || body.tags !== undefined) {
      await updateSeekItem(id, {
        name: body.name as string | undefined,
        tags: body.tags as string[] | undefined,
      });
    }
    if (body.status !== undefined) await setSeekItemStatus(id, body.status, auth.user.id);
    const item = await getSeekItemForAdmin(id);
    if (!item) return jsonError("Item not found.", 404);
    return NextResponse.json({ data: toAdminSeekItem(item), error: null });
  } catch (error) {
    return jsonError(errorMessage(error), 400);
  }
}
