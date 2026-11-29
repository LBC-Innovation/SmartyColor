import { jsonError } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import type { AdminSeekItem } from "@/components/v2/admin/seek-items/types";
import type { AdminSeekItemRow } from "@/server/seekItemsService";
import { SEEK_ITEMS_PERMISSION } from "@/components/v2/admin/seek-items/types";

/** Signed-in admin allowed to manage the Seek & Find library, or the error response to return. */
export async function seekItemsAdmin(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return { error: auth.error } as const;
  if (!auth.user.permissions.includes(SEEK_ITEMS_PERMISSION)) {
    return { error: jsonError(`Missing required permission: ${SEEK_ITEMS_PERMISSION}`, 403) } as const;
  }
  return { user: auth.user } as const;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export function toAdminSeekItem(row: AdminSeekItemRow): AdminSeekItem {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    tags: row.tags,
    status: row.status,
    hasImage: Boolean(row.storagePath),
    imageUrl: row.imageUrl,
    prompt: row.prompt,
    reviewedAt: row.reviewedAt,
    updatedAt: row.updatedAt,
  };
}
