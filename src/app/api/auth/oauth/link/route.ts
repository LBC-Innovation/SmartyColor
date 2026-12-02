import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/respond";
import { isOAuthProvider } from "@/lib/auth/oauthProviders";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import {
  OAUTH_FLOW_COOKIE,
  OAUTH_FLOW_MAX_AGE,
  callbackUrl,
  encodeFlow,
  googleAuthorizeUrl,
  googleDirectConfig,
  linkAuthorizeUrl,
  newGoogleDirectFlow,
  newPkcePair,
  siteOrigin,
} from "@/server/oauthService";

/**
 * Account → Sign-in methods → Connect: add Google / Facebook to the signed-in account, even when
 * that Google / Facebook account uses a different email. Returns the URL to send the browser to.
 */
export async function POST(request: Request) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => ({}))) as { provider?: unknown };
  if (!isOAuthProvider(body.provider)) return jsonError("Unknown sign-in provider", 400);
  const provider = body.provider;

  const token = request.headers.get("authorization")!.slice(7);
  const { verifier, challenge } = newPkcePair();
  const google = provider === "google" ? googleDirectConfig() : null;
  const direct = google ? newGoogleDirectFlow() : null;
  const started =
    google && direct
      ? {
          url: googleAuthorizeUrl({
            clientId: google.clientId,
            redirectUri: callbackUrl(request),
            challenge,
            state: direct.state,
            hashedNonce: direct.hashedNonce,
          }),
        }
      : await linkAuthorizeUrl(token, provider, callbackUrl(request), challenge);
  if ("error" in started) {
    return jsonError(
      started.error === "linking_disabled"
        ? "Connecting another sign-in isn't available yet."
        : "We couldn't start connecting your account. Please try again.",
      started.error === "linking_disabled" ? 409 : 502,
      started.error,
    );
  }

  const response = NextResponse.json({ data: { url: started.url }, error: null });
  response.cookies.set(
    OAUTH_FLOW_COOKIE,
    encodeFlow({
      verifier,
      provider,
      mode: "link",
      next: "/account",
      userId: auth.user.id,
      // The callback adds Google to this account with the account's own token (httpOnly, 10 minutes).
      ...(direct ? { direct: { state: direct.state, nonce: direct.nonce, linkToken: token } } : {}),
    }),
    {
      httpOnly: true,
      secure: siteOrigin(request).startsWith("https://"),
      sameSite: "lax",
      path: "/",
      maxAge: OAUTH_FLOW_MAX_AGE,
    },
  );
  return response;
}
