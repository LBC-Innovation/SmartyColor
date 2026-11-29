import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/respond";
import { drawSeekItemReference } from "@/server/seekItemArt";
import { getSeekItemForAdmin, storeSeekItemImage } from "@/server/seekItemsService";
import { errorMessage, seekItemsAdmin, toAdminSeekItem } from "@/app/api/admin/seek-items/auth";

export const maxDuration = 120;

type Params = { params: Promise<{ id: string }> };

/** Draws (or redraws) one item's reference image. The item stays a draft until someone approves it. */
export async function POST(request: Request, { params }: Params) {
  const auth = await seekItemsAdmin(request);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  try {
    const item = await getSeekItemForAdmin(id);
    if (!item) return jsonError("Item not found.", 404);
    const png = await drawSeekItemReference({ name: item.name, prompt: item.prompt }, auth.user.id);
    await storeSeekItemImage(id, png, auth.user.id);
    // A new drawing has not been looked at yet: storing it also sends an approved item back to draft.
    const fresh = await getSeekItemForAdmin(id);
    if (!fresh) return jsonError("Item not found.", 404);
    return NextResponse.json({ data: toAdminSeekItem(fresh), error: null });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}
