import "server-only";
import { getSupabaseAuth } from "@/lib/supabase/service";

/**
 * Staff: every account holding at least one permission (the same rule as the Customers page's
 * "Staff" filter). Admin reports can leave their activity out so test orders, AI calls and uploads
 * don't count as customer activity.
 */

const CACHE_MS = 60_000;
let cached: { at: number; ids: Set<string> } | null = null;

export async function loadStaffUserIds(): Promise<Set<string>> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.ids;
  const ids = new Set<string>();
  const perPage = 1000;
  for (let page = 1; ; page += 1) {
    const { data, error } = await getSupabaseAuth().auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    for (const u of data.users) {
      const permissions = u.app_metadata?.permissions;
      if (Array.isArray(permissions) && permissions.length > 0) ids.add(u.id);
    }
    if (data.users.length < perPage) break;
  }
  cached = { at: Date.now(), ids };
  return ids;
}

/** `?staff=hide` on an admin report request. */
export function wantsStaffHidden(url: URL): boolean {
  return url.searchParams.get("staff") === "hide";
}
