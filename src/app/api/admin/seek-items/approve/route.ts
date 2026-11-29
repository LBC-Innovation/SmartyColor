import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/respond";
import { approveSeekItems, SEEK_BULK_APPROVE_MAX } from "@/server/seekItemsService";
import { errorMessage, seekItemsAdmin } from "@/app/api/admin/seek-items/auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Approves the selected items. Items without a drawing, or already approved, are skipped. */
export async function POST(request: Request) {
  const auth = await seekItemsAdmin(request);
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = body?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === "string" && UUID.test(id))) {
    return jsonError("Pick at least one item.", 400);
  }
  if (ids.length > SEEK_BULK_APPROVE_MAX) return jsonError(`Approve at most ${SEEK_BULK_APPROVE_MAX} items at a time.`, 400);
  try {
    const result = await approveSeekItems(ids as string[], auth.user.id);
    return NextResponse.json({ data: result, error: null });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}
