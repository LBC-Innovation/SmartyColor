import { jsonError, jsonResult } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { removeAvatar } from "@/server/avatarService";

/** Account → Remove photo: clears the signed-in person's own avatar. */
export async function DELETE(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const { error } = await removeAvatar(auth.user.id);
  if (error) return jsonError("Could not remove your photo. Please try again.", 500);
  return jsonResult({ data: { success: true }, error: null });
}
