import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { OAUTH_COMPLETE_PATH, type OAuthErrorCode } from "@/lib/auth/oauthProviders";
import { attributionFromRequest } from "@/lib/marketing/attribution";
import { copyProviderAvatar } from "@/server/avatarService";
import {
  OAUTH_FLOW_COOKIE,
  OAUTH_SESSION_COOKIE,
  OAUTH_SESSION_COOKIE_PATH,
  OAUTH_SESSION_MAX_AGE,
  callbackErrorCode,
  decodeFlow,
  encodeHandoff,
  callbackUrl,
  exchangeCode,
  googleDirectSession,
  isNewAccount,
  isSuspended,
  providerIdentityData,
  setUpNewAccount,
  siteOrigin,
} from "@/server/oauthService";

/**
 * Supabase sends the browser here after Google / Facebook. Swap the code for a session (only this
 * browser holds the verifier), then let /sign-in/complete pick the session up. Never puts tokens in
 * the address bar.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = siteOrigin(request);
  const cookieStore = await cookies();
  const flow = decodeFlow(cookieStore.get(OAUTH_FLOW_COOKIE)?.value);
  const secure = origin.startsWith("https://");

  const fail = (code: OAuthErrorCode) => {
    const back = flow?.mode === "link" ? "/account" : "/sign-in";
    const params = new URLSearchParams({ oauth_error: code });
    if (flow) params.set("provider", flow.provider);
    if (flow?.mode !== "link" && flow?.next) params.set("next", flow.next);
    const response = NextResponse.redirect(new URL(`${back}?${params.toString()}`, origin));
    response.cookies.delete({ name: OAUTH_FLOW_COOKIE, path: "/" });
    return response;
  };

  if (url.searchParams.get("error") || url.searchParams.get("error_code")) {
    return fail(callbackErrorCode(url.searchParams));
  }
  const code = url.searchParams.get("code");
  // No verifier: the flow expired, or this link was opened in a browser that didn't start it.
  if (!code || !flow) return fail("expired");

  let exchanged: Awaited<ReturnType<typeof exchangeCode>>;
  if (flow.direct) {
    // Google came straight back here: the state must be the one this browser started with.
    if (url.searchParams.get("state") !== flow.direct.state) return fail("expired");
    exchanged = await googleDirectSession({
      code,
      verifier: flow.verifier,
      redirectUri: callbackUrl(request),
      nonce: flow.direct.nonce,
      linkToken: flow.mode === "link" ? flow.direct.linkToken : undefined,
    });
  } else {
    exchanged = await exchangeCode(code, flow.verifier);
  }
  if ("error" in exchanged) return fail(exchanged.error);
  const { session } = exchanged;

  if (flow.mode === "link" && flow.userId && flow.userId !== session.user.id) return fail("already_linked");
  if (await isSuspended(session.user.id)) return fail("suspended");

  const isNew = flow.mode === "signin" && isNewAccount(session);
  if (isNew) await setUpNewAccount(session, attributionFromRequest(request));
  // An account without a picture (new, or an existing one signing in / connecting) gets the
  // provider's photo. Skipped quickly when it already has one; never fails the sign-in.
  await copyProviderAvatar({
    userId: session.user.id,
    provider: flow.provider,
    identityData: providerIdentityData(session, flow.provider),
    providerToken: session.provider_token,
  });

  const expiresAt =
    session.expires_at ?? (session.expires_in ? Math.floor(Date.now() / 1000) + session.expires_in : null);
  const response = NextResponse.redirect(new URL(OAUTH_COMPLETE_PATH, origin));
  response.cookies.delete({ name: OAUTH_FLOW_COOKIE, path: "/" });
  response.cookies.set(
    OAUTH_SESSION_COOKIE,
    encodeHandoff({
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresAt,
      provider: flow.provider,
      mode: flow.mode,
      next: flow.next,
      isNewAccount: isNew,
    }),
    { httpOnly: true, secure, sameSite: "lax", path: OAUTH_SESSION_COOKIE_PATH, maxAge: OAUTH_SESSION_MAX_AGE },
  );
  response.headers.set("Cache-Control", "no-store");
  return response;
}
