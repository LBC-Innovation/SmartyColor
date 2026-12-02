import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { jsonError } from "@/lib/api/respond";
import { OAUTH_SESSION_COOKIE, OAUTH_SESSION_COOKIE_PATH, decodeHandoff } from "@/server/oauthService";

/** Hands the session the callback just made to the page, once. POST so it is never prefetched or cached. */
export async function POST() {
  const cookieStore = await cookies();
  const handoff = decodeHandoff(cookieStore.get(OAUTH_SESSION_COOKIE)?.value);
  if (!handoff) {
    return jsonError("That sign-in has expired. Please try again.", 410, "expired");
  }
  const response = NextResponse.json({
    data: {
      session: {
        access_token: handoff.accessToken,
        refresh_token: handoff.refreshToken,
        expires_at: handoff.expiresAt,
      },
      provider: handoff.provider,
      mode: handoff.mode,
      next: handoff.next,
      isNewAccount: handoff.isNewAccount,
    },
    error: null,
  });
  response.cookies.delete({ name: OAUTH_SESSION_COOKIE, path: OAUTH_SESSION_COOKIE_PATH });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
