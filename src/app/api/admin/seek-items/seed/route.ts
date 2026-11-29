import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/respond";
import { SEEK_SEED_ITEMS } from "@/lib/seek/seedItems";
import { insertMissingSeekItems } from "@/server/seekItemsService";
import { errorMessage, seekItemsAdmin } from "@/app/api/admin/seek-items/auth";

/** Adds the starting list's items that are not in the library yet, as drafts. */
export async function POST(request: Request) {
  const auth = await seekItemsAdmin(request);
  if ("error" in auth) return auth.error;
  try {
    const result = await insertMissingSeekItems(SEEK_SEED_ITEMS);
    return NextResponse.json({ data: result, error: null }, { status: 201 });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}
