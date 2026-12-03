/**
 * Social sign-in ("Continue with Google / Facebook"). Shared by server and browser code.
 * A provider only shows once it is switched on in Supabase → Authentication → Providers
 * (see listEnabledOAuthProviders in src/server/oauthService.ts).
 */

export const OAUTH_PROVIDERS = ["google", "facebook"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const OAUTH_PROVIDER_LABEL: Record<OAuthProvider, string> = {
  google: "Google",
  facebook: "Facebook",
};

export function isOAuthProvider(value: unknown): value is OAuthProvider {
  return typeof value === "string" && (OAUTH_PROVIDERS as readonly string[]).includes(value);
}

/** Where the browser lands after Supabase finishes; the server has already turned the code into a session. */
export const OAUTH_COMPLETE_PATH = "/sign-in/complete";

/** Error codes put on /sign-in?oauth_error=… (or /account?oauth_error=… when linking). */
export type OAuthErrorCode =
  | "cancelled"
  | "no_email"
  | "expired"
  | "suspended"
  | "already_linked"
  | "linking_disabled"
  | "failed";

export function oauthErrorCode(value: string | null): OAuthErrorCode | null {
  switch (value) {
    case "cancelled":
    case "no_email":
    case "expired":
    case "suspended":
    case "already_linked":
    case "linking_disabled":
    case "failed":
      return value;
    default:
      return value ? "failed" : null;
  }
}
