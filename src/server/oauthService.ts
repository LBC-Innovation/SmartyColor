import "server-only";
import { after } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { clientOrigin, clientOrigins } from "@/lib/auth/clientOrigin";
import { safeNextPath } from "@/lib/auth/nextPath";
import {
  OAUTH_PROVIDERS,
  isOAuthProvider,
  type OAuthErrorCode,
  type OAuthProvider,
} from "@/lib/auth/oauthProviders";
import type { Attribution } from "@/lib/marketing/attribution";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { saveAttribution } from "@/server/marketing/attributionService";
import { notifyReferralCredit } from "@/server/marketing/lifecycleEmailService";

/**
 * Social sign-in for an app whose browser never talks to Supabase directly: the server runs the
 * OAuth PKCE flow against Supabase Auth's REST endpoints and hands the finished session to the
 * page, which stores it exactly like a password sign-in (cm_access_token / cm_refresh_token).
 *
 * 1. GET /api/auth/oauth/[provider] (or POST /api/auth/oauth/link when signed in) makes a verifier,
 *    keeps it in an httpOnly cookie and sends the browser to Supabase → Google / Facebook.
 * 2. Supabase returns to /auth/oauth/callback?code=…; the server swaps code + verifier for a session
 *    and parks it in a short-lived httpOnly cookie scoped to /api/auth/oauth.
 * 3. /sign-in/complete POSTs /api/auth/oauth/session, which returns that session once and clears it.
 *
 * The verifier cookie binds the flow to the browser that started it, so a callback link sent by
 * someone else cannot sign this browser into their account. Tokens never appear in a URL.
 *
 * Existing accounts: Supabase links a Google / Facebook identity to the account that already has
 * the same (verified) email, so a customer who signed up with a password lands in that same account.
 */

export const OAUTH_FLOW_COOKIE = "cm_oauth_flow";
export const OAUTH_SESSION_COOKIE = "cm_oauth_session";
export const OAUTH_SESSION_COOKIE_PATH = "/api/auth/oauth";
export const OAUTH_CALLBACK_PATH = "/auth/oauth/callback";
/** Long enough to pick an account and approve; the provider step rarely takes more than a minute. */
export const OAUTH_FLOW_MAX_AGE = 10 * 60;
export const OAUTH_SESSION_MAX_AGE = 2 * 60;
/**
 * An account created this recently by this sign-in counts as new (attribution, welcome path).
 * Supabase creates the account seconds before our callback runs, so keep this short: an existing
 * account signing in again soon after it was made should land on the home dashboard, not the
 * new-account book choice.
 */
const NEW_ACCOUNT_WINDOW_MS = 2 * 60 * 1000;

export type OAuthMode = "signin" | "link";

export type OAuthFlow = {
  verifier: string;
  provider: OAuthProvider;
  mode: OAuthMode;
  next: string | null;
  /** The signed-in account when linking: the callback must come back to the same one. */
  userId?: string;
  /**
   * Google handled on our own domain (see "Google, direct" below) instead of through Supabase's
   * address. Carries the values the callback must check and pass on.
   */
  direct?: {
    state: string;
    /** The raw nonce; Google gets its SHA-256 and puts that in the ID token. */
    nonce: string;
    /** Linking only: the account's access token, so Supabase adds Google to that account. */
    linkToken?: string;
  };
};

export type OAuthHandoff = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number | null;
  provider: OAuthProvider;
  mode: OAuthMode;
  next: string | null;
  isNewAccount: boolean;
};

export type GoTrueSession = {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in?: number;
  /** The provider's own access token (Supabase-hosted flows only); used once for the profile photo. */
  provider_token?: string | null;
  user: {
    id: string;
    email?: string;
    created_at?: string;
    user_metadata?: Record<string, unknown>;
    identities?: { provider: string; identity_data?: Record<string, unknown> }[];
  };
};

/** What this provider told Supabase about the person (name, photo…), falling back to the merged metadata. */
export function providerIdentityData(session: GoTrueSession, provider: OAuthProvider): Record<string, unknown> {
  return session.user.identities?.find((i) => i.provider === provider)?.identity_data ?? session.user.user_metadata ?? {};
}

function log(level: string, message: string, ctx: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level, message, ...ctx }));
}

function supabaseUrl(): string {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error("SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL must be set");
  return url.replace(/\/+$/, "");
}

/** The public (anon / publishable) key is enough for every call here; fall back to the service key. */
function apiKey(): string {
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY must be set for social sign-in");
  return key;
}

function base64url(buf: Buffer): string {
  return buf.toString("base64url");
}

export function newPkcePair(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(48));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

/**
 * This site's origin for the callback. The request's own origin when it is one we serve (so local
 * dev and preview deployments return to themselves), else the configured production origin.
 * Every value must be on Supabase → Authentication → URL Configuration → Redirect URLs.
 */
export function siteOrigin(request: Request): string {
  const origin = new URL(request.url).origin;
  if (clientOrigins().includes(origin)) return origin;
  if (process.env.VERCEL_URL && origin === `https://${process.env.VERCEL_URL}`) return origin;
  return clientOrigin();
}

export function callbackUrl(request: Request): string {
  return `${siteOrigin(request)}${OAUTH_CALLBACK_PATH}`;
}

function providerScopes(provider: OAuthProvider): string | null {
  // Facebook only shares the email when asked; without it the account can't be matched or created.
  return provider === "facebook" ? "email public_profile" : null;
}

/** Supabase's authorize URL for a new sign-in (or sign-up — Supabase creates the account if needed). */
export function signInAuthorizeUrl(provider: OAuthProvider, redirectTo: string, challenge: string): string {
  const params = new URLSearchParams({
    provider,
    redirect_to: redirectTo,
    code_challenge: challenge,
    code_challenge_method: "s256",
  });
  const scopes = providerScopes(provider);
  if (scopes) params.set("scopes", scopes);
  // Google: always show the account chooser, so a shared computer doesn't silently reuse someone's Google.
  if (provider === "google") params.set("prompt", "select_account");
  return `${supabaseUrl()}/auth/v1/authorize?${params.toString()}`;
}

/**
 * Supabase's authorize URL for adding a provider to the signed-in account (manual linking, which must
 * be switched on in Supabase → Authentication → Sign In / Providers → "Allow manual linking").
 */
export async function linkAuthorizeUrl(
  accessToken: string,
  provider: OAuthProvider,
  redirectTo: string,
  challenge: string,
): Promise<{ url: string } | { error: OAuthErrorCode }> {
  const params = new URLSearchParams({
    provider,
    redirect_to: redirectTo,
    code_challenge: challenge,
    code_challenge_method: "s256",
    skip_http_redirect: "true",
  });
  const scopes = providerScopes(provider);
  if (scopes) params.set("scopes", scopes);
  try {
    const res = await fetch(`${supabaseUrl()}/auth/v1/user/identities/authorize?${params.toString()}`, {
      headers: { apikey: apiKey(), Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as { url?: string; error_code?: string; msg?: string } | null;
    if (res.ok && body?.url) return { url: body.url };
    log("warn", "OAuth link start failed", { provider, status: res.status, code: body?.error_code, msg: body?.msg });
    if (body?.error_code === "manual_linking_disabled") return { error: "linking_disabled" };
    return { error: "failed" };
  } catch (e) {
    log("error", "OAuth link start threw", { provider, error: e instanceof Error ? e.message : String(e) });
    return { error: "failed" };
  }
}

export function encodeFlow(flow: OAuthFlow): string {
  return Buffer.from(JSON.stringify(flow), "utf-8").toString("base64url");
}

export function decodeFlow(value: string | undefined): OAuthFlow | null {
  if (!value) return null;
  try {
    const raw = JSON.parse(Buffer.from(value, "base64url").toString("utf-8")) as Partial<OAuthFlow>;
    if (typeof raw.verifier !== "string" || !isOAuthProvider(raw.provider)) return null;
    if (raw.mode !== "signin" && raw.mode !== "link") return null;
    return {
      verifier: raw.verifier,
      provider: raw.provider,
      mode: raw.mode,
      next: safeNextPath(raw.next ?? null),
      userId: typeof raw.userId === "string" ? raw.userId : undefined,
      direct:
        raw.direct && typeof raw.direct.state === "string" && typeof raw.direct.nonce === "string"
          ? {
              state: raw.direct.state,
              nonce: raw.direct.nonce,
              linkToken: typeof raw.direct.linkToken === "string" ? raw.direct.linkToken : undefined,
            }
          : undefined,
    };
  } catch {
    return null;
  }
}

export function encodeHandoff(handoff: OAuthHandoff): string {
  return Buffer.from(JSON.stringify(handoff), "utf-8").toString("base64url");
}

export function decodeHandoff(value: string | undefined): OAuthHandoff | null {
  if (!value) return null;
  try {
    const raw = JSON.parse(Buffer.from(value, "base64url").toString("utf-8")) as Partial<OAuthHandoff>;
    if (typeof raw.accessToken !== "string" || typeof raw.refreshToken !== "string") return null;
    if (!isOAuthProvider(raw.provider) || (raw.mode !== "signin" && raw.mode !== "link")) return null;
    return {
      accessToken: raw.accessToken,
      refreshToken: raw.refreshToken,
      expiresAt: typeof raw.expiresAt === "number" ? raw.expiresAt : null,
      provider: raw.provider,
      mode: raw.mode,
      next: safeNextPath(raw.next ?? null),
      isNewAccount: raw.isNewAccount === true,
    };
  } catch {
    return null;
  }
}

/** Map what Supabase put on the callback URL (?error=…&error_code=…&error_description=…). */
export function callbackErrorCode(params: URLSearchParams): OAuthErrorCode {
  const error = params.get("error") ?? "";
  const code = params.get("error_code") ?? "";
  const description = (params.get("error_description") ?? "").toLowerCase();
  if (error === "access_denied" && !description.includes("email")) return "cancelled";
  if (code === "identity_already_exists" || description.includes("already linked")) return "already_linked";
  if (code === "manual_linking_disabled") return "linking_disabled";
  if (description.includes("email")) return "no_email";
  if (code === "flow_state_expired" || code === "flow_state_not_found") return "expired";
  return "failed";
}

export async function exchangeCode(
  code: string,
  verifier: string,
): Promise<{ session: GoTrueSession } | { error: OAuthErrorCode }> {
  try {
    const res = await fetch(`${supabaseUrl()}/auth/v1/token?grant_type=pkce`, {
      method: "POST",
      headers: { apikey: apiKey(), "Content-Type": "application/json" },
      body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as (GoTrueSession & { error_code?: string; msg?: string }) | null;
    if (res.ok && body?.access_token && body.refresh_token && body.user?.id) return { session: body };
    log("warn", "OAuth code exchange failed", { status: res.status, code: body?.error_code, msg: body?.msg });
    if (body?.error_code === "user_banned") return { error: "suspended" };
    if (body?.error_code === "flow_state_expired" || body?.error_code === "flow_state_not_found") {
      return { error: "expired" };
    }
    return { error: "failed" };
  } catch (e) {
    log("error", "OAuth code exchange threw", { error: e instanceof Error ? e.message : String(e) });
    return { error: "failed" };
  }
}

/** True when this sign-in just created the account (the only identity, made in the last few minutes). */
export function isNewAccount(session: GoTrueSession): boolean {
  const created = session.user.created_at ? Date.parse(session.user.created_at) : NaN;
  if (Number.isNaN(created) || Date.now() - created > NEW_ACCOUNT_WINDOW_MS) return false;
  return (session.user.identities?.length ?? 0) <= 1;
}

export async function isSuspended(userId: string): Promise<boolean> {
  const { data } = await getSupabaseAdmin().from("profiles").select("status").eq("id", userId).maybeSingle();
  return (data as { status?: string } | null)?.status === "suspended";
}

/**
 * A brand-new social account: keep the campaign it came from (which also pays any Share with a
 * friend credit, exactly as for an email sign-up) and use the name the provider shared instead of
 * the email's first half. Best effort — never blocks the sign-in.
 */
export async function setUpNewAccount(session: GoTrueSession, attribution: Attribution | null): Promise<void> {
  const userId = session.user.id;
  await saveAttribution("profiles", userId, attribution);
  // Provider accounts are confirmed on creation, so saving the attribution may have just granted a
  // friend's sign-up credit: tell the sharer, after the redirect has gone out.
  try {
    after(() => notifyReferralCredit(userId));
  } catch {
    void notifyReferralCredit(userId);
  }
  const meta = session.user.user_metadata ?? {};
  const name = [meta.full_name, meta.name].find((v): v is string => typeof v === "string" && v.trim() !== "");
  if (!name) return;
  const emailPrefix = session.user.email?.split("@")[0] ?? "";
  try {
    // Only replace the default the sign-up trigger filled in, never a name the person chose.
    const { error } = await getSupabaseAdmin()
      .from("profiles")
      .update({ display_name: name.trim().slice(0, 80) })
      .eq("id", userId)
      .eq("display_name", emailPrefix);
    if (error) log("warn", "OAuth display name not saved", { userId, error: error.message });
  } catch (e) {
    log("warn", "OAuth display name not saved", { userId, error: e instanceof Error ? e.message : String(e) });
  }
}

/**
 * Providers switched on in Supabase, read from its public settings endpoint (cached for five
 * minutes). `OAUTH_PROVIDERS_OVERRIDE` (comma list, e.g. "google,facebook") forces the list for
 * local previews before the dashboard is set up.
 */
export async function listEnabledOAuthProviders(): Promise<OAuthProvider[]> {
  const override = process.env.OAUTH_PROVIDERS_OVERRIDE;
  if (override !== undefined) {
    return override
      .split(",")
      .map((v) => v.trim())
      .filter(isOAuthProvider);
  }
  try {
    const res = await fetch(`${supabaseUrl()}/auth/v1/settings`, {
      headers: { apikey: apiKey() },
      next: { revalidate: 300 },
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { external?: Record<string, boolean> };
    // Google's client only returns to this site, so without our own Google credentials the
    // Supabase-hosted fallback would fail: hide the button until GOOGLE_OAUTH_CLIENT_ID/_SECRET are set.
    return OAUTH_PROVIDERS.filter(
      (p) => body.external?.[p] === true && (p !== "google" || googleDirectConfig() !== null),
    );
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------------------------------------
 * Google, direct
 *
 * Google's consent screen names the address it returns to. Through Supabase that is
 * "dltkblbezsfjoadgpjga.supabase.co", which customers don't recognise, and Google won't verify a
 * brand whose domains we can't prove we own. So when GOOGLE_OAUTH_CLIENT_ID / _SECRET are set,
 * Google returns to this site (/auth/oauth/callback), the server swaps the code for Google's ID token,
 * and hands that to Supabase (grant_type=id_token), which checks it and signs in, creates or links
 * the account exactly as before. The Google client ID must also be listed in Supabase → Providers →
 * Google → Client IDs, or Supabase rejects the token's audience.
 * ---------------------------------------------------------------------------------------------- */

const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export function googleDirectConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function newGoogleDirectFlow(): { state: string; nonce: string; hashedNonce: string } {
  const state = base64url(randomBytes(24));
  const nonce = base64url(randomBytes(24));
  // Supabase compares sha256(nonce) as hex with the token's nonce claim.
  const hashedNonce = createHash("sha256").update(nonce).digest("hex");
  return { state, nonce, hashedNonce };
}

export function googleAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string;
  hashedNonce: string;
}): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: input.state,
    nonce: input.hashedNonce,
    code_challenge: input.challenge,
    code_challenge_method: "S256",
    // Always show the account chooser, so a shared computer doesn't silently reuse someone's Google.
    prompt: "select_account",
  });
  return `${GOOGLE_AUTHORIZE_URL}?${params.toString()}`;
}

/** Code → Google's ID token (and access token), then → a Supabase session for that Google account. */
export async function googleDirectSession(input: {
  code: string;
  verifier: string;
  redirectUri: string;
  nonce: string;
  /** Linking: the signed-in account's access token. */
  linkToken?: string;
}): Promise<{ session: GoTrueSession } | { error: OAuthErrorCode }> {
  const config = googleDirectConfig();
  if (!config) return { error: "failed" };

  let idToken: string;
  let accessToken: string | undefined;
  try {
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: input.code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: input.redirectUri,
        grant_type: "authorization_code",
        code_verifier: input.verifier,
      }),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as
      | { id_token?: string; access_token?: string; error?: string; error_description?: string }
      | null;
    if (!res.ok || !body?.id_token) {
      log("warn", "Google code exchange failed", { status: res.status, error: body?.error, msg: body?.error_description });
      return { error: body?.error === "invalid_grant" ? "expired" : "failed" };
    }
    idToken = body.id_token;
    accessToken = body.access_token;
  } catch (e) {
    log("error", "Google code exchange threw", { error: e instanceof Error ? e.message : String(e) });
    return { error: "failed" };
  }

  try {
    const headers: Record<string, string> = { apikey: apiKey(), "Content-Type": "application/json" };
    if (input.linkToken) headers.Authorization = `Bearer ${input.linkToken}`;
    const res = await fetch(`${supabaseUrl()}/auth/v1/token?grant_type=id_token`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        provider: "google",
        id_token: idToken,
        access_token: accessToken,
        nonce: input.nonce,
        ...(input.linkToken ? { link_identity: true } : {}),
      }),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as (GoTrueSession & { error_code?: string; msg?: string }) | null;
    if (res.ok && body?.access_token && body.refresh_token && body.user?.id) return { session: body };
    log("warn", "Supabase Google ID-token sign-in failed", { status: res.status, code: body?.error_code, msg: body?.msg });
    if (body?.error_code === "user_banned") return { error: "suspended" };
    if (body?.error_code === "identity_already_exists") return { error: "already_linked" };
    if (body?.error_code === "manual_linking_disabled") return { error: "linking_disabled" };
    return { error: "failed" };
  } catch (e) {
    log("error", "Supabase Google ID-token sign-in threw", { error: e instanceof Error ? e.message : String(e) });
    return { error: "failed" };
  }
}
