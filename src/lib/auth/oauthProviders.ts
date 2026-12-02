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

/**
 * Providers that are switched on (so their sign-in works) but whose button only shows on a link
 * with `?{provider}=1`, e.g. /sign-in?facebook=1. Meta's App Review needs Facebook sign-in to work
 * on the live site before the Meta app is published; until then everyone else would only get
 * Meta's "app not available" error. Remove "facebook" here once Meta approves and the app is live.
 */
export const REVIEW_ONLY_PROVIDERS: readonly OAuthProvider[] = ["facebook"];

/** The providers to show as buttons: review-only ones only when the page's address asks for them. */
export function visibleOAuthProviders(
  providers: readonly OAuthProvider[],
  searchParams?: { get(name: string): string | null } | null,
): OAuthProvider[] {
  return providers.filter((p) => !REVIEW_ONLY_PROVIDERS.includes(p) || searchParams?.get(p) === "1");
}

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
