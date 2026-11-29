import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/respond";
import { listAllSeekItemsForAdmin } from "@/server/seekItemsService";
import { errorMessage, seekItemsAdmin, toAdminSeekItem } from "@/app/api/admin/seek-items/auth";

export async function GET(request: Request) {
  const auth = await seekItemsAdmin(request);
  if ("error" in auth) return auth.error;
  try {
    const items = (await listAllSeekItemsForAdmin()).map(toAdminSeekItem);
    return NextResponse.json({ data: items, error: null });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}
