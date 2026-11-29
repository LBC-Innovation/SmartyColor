import type { Permission } from "@/lib/auth/permissionMeta";
import type { SeekItemStatus } from "@/lib/seek/types";

/** A library item as the admin page sees it. */
export type AdminSeekItem = {
  id: string;
  slug: string;
  name: string;
  tags: string[];
  status: SeekItemStatus;
  hasImage: boolean;
  /** Signed link to the reference image; null when there is no image yet. */
  imageUrl: string | null;
  prompt: string | null;
  reviewedAt: string | null;
  updatedAt: string;
};

export type SeekItemPatch = {
  name?: string;
  tags?: string[];
  status?: SeekItemStatus;
};

/** Who may manage the item library: the same admins who hand out credits (drawing items costs AI spend). */
export const SEEK_ITEMS_PERMISSION: Permission = "usermanage:adjustcredits";

export function isSeekItemStatus(value: unknown): value is SeekItemStatus {
  return value === "draft" || value === "approved" || value === "retired";
}
