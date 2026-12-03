import { jsonError, jsonResult } from "@/lib/api/respond";
import { OAUTH_PROVIDER_LABEL, isOAuthProvider } from "@/lib/auth/oauthProviders";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { removeAvatar, restoreProviderAvatar } from "@/server/avatarService";

/**
 * Account → "Use my Google / Facebook photo": copy the provider photo back after a removal.
 * `restored: false` means the photo couldn't be fetched now; the next sign-in with that provider
 * copies it instead.
 */
export async function POST(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as { provider?: unknown } | null;
  const provider = body?.provider;
  if (!isOAuthProvider(provider)) return jsonError("Choose Google or Facebook.", 400);
  const { restored, error } = await restoreProviderAvatar(auth.user.id, provider);
  if (error === "not_linked") {
    return jsonError(`This account isn't connected to ${OAUTH_PROVIDER_LABEL[provider]}.`, 400);
  }
  if (error) return jsonError("Could not get your photo. Please try again.", 500);
  return jsonResult({ data: { restored }, error: null });
}

/** Account → Remove photo: clears the signed-in person's own avatar. */
export async function DELETE(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const { error } = await removeAvatar(auth.user.id);
  if (error) return jsonError("Could not remove your photo. Please try again.", 500);
  return jsonResult({ data: { success: true }, error: null });
}
