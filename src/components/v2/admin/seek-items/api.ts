import { request } from "@/lib/api/client";
import type { ApiResult } from "@/lib/api/types";
import type { AdminSeekItem, SeekItemPatch } from "@/components/v2/admin/seek-items/types";

export function listSeekItems(): Promise<ApiResult<AdminSeekItem[]>> {
  return request("/admin/seek-items");
}

export function addSeedSeekItems(): Promise<ApiResult<{ added: number; existing: number }>> {
  return request("/admin/seek-items/seed", { method: "POST" });
}

export function drawSeekItem(id: string): Promise<ApiResult<AdminSeekItem>> {
  return request(`/admin/seek-items/${encodeURIComponent(id)}/generate`, { method: "POST" });
}

export function approveSeekItems(ids: string[]): Promise<ApiResult<{ approved: string[]; skipped: number }>> {
  return request("/admin/seek-items/approve", { method: "POST", body: JSON.stringify({ ids }) });
}

export function patchSeekItem(id: string, patch: SeekItemPatch): Promise<ApiResult<AdminSeekItem>> {
  return request(`/admin/seek-items/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
}
