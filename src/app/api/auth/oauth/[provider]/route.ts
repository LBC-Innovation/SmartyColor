import { NextResponse } from "next/server";
import { safeNextPath } from "@/lib/auth/nextPath";
import { isOAuthProvider } from "@/lib/auth/oauthProviders";
import { supabaseServiceConfigured } from "@/lib/supabase/service";
import {
  OAUTH_FLOW_COOKIE,
  OAUTH_FLOW_MAX_AGE,
  callbackUrl,
  encodeFlow,
  googleAuthorizeUrl,
  googleDirectConfig,
  newGoogleDirectFlow,
  newPkcePair,
  signInAuthorizeUrl,
  siteOrigin,
} from "@/server/oauthService";

/**
 * "Continue with Google / Facebook": a plain link (no script needed) that starts the provider's
 * sign-in. Creates the account on first use; signs into the existing account when the email matches.
 */
export async function GET(request: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const url = new URL(request.url);
  const origin = siteOrigin(request);
  if (!isOAuthProvider(provider) || !supabaseServiceConfigured()) {
    return NextResponse.redirect(new URL("/sign-in?oauth_error=failed", origin));
  }
  const next = safeNextPath(url.searchParams.get("next"));
  const { verifier, challenge } = newPkcePair();
  // Google on our own domain when it's configured, so its consent screen names colorfulmemories.net.
  const google = provider === "google" ? googleDirectConfig() : null;
  const direct = google ? newGoogleDirectFlow() : null;
  const authorizeUrl =
    google && direct
      ? googleAuthorizeUrl({
          clientId: google.clientId,
          redirectUri: callbackUrl(request),
          challenge,
          state: direct.state,
          hashedNonce: direct.hashedNonce,
        })
      : signInAuthorizeUrl(provider, callbackUrl(request), challenge);
  const flow = {
    verifier,
    provider,
    mode: "signin" as const,
    next,
    ...(direct ? { direct: { state: direct.state, nonce: direct.nonce } } : {}),
  };
  const response = NextResponse.redirect(authorizeUrl);
  response.cookies.set(OAUTH_FLOW_COOKIE, encodeFlow(flow), {
    httpOnly: true,
    secure: origin.startsWith("https://"),
    sameSite: "lax",
    path: "/",
    maxAge: OAUTH_FLOW_MAX_AGE,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
