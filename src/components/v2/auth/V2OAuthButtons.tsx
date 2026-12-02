import type { SVGProps } from "react";
import { SOCIAL_SIGN_IN } from "@/content/marketing";
import { safeNextPath } from "@/lib/auth/nextPath";
import { OAUTH_PROVIDER_LABEL, isOAuthProvider, type OAuthErrorCode, type OAuthProvider } from "@/lib/auth/oauthProviders";

export function withProvider(template: string, provider: OAuthProvider | string): string {
  const label = OAUTH_PROVIDER_LABEL[provider as OAuthProvider] ?? (provider || "that service");
  return template.replaceAll("{provider}", label);
}

/** The message for /sign-in?oauth_error=… (and /account when connecting fails). */
export function oauthErrorMessage(code: OAuthErrorCode, provider?: string | null): string {
  // The provider comes from the address bar: only ever show a name we know.
  return withProvider(SOCIAL_SIGN_IN.errors[code], isOAuthProvider(provider) ? provider : "");
}

export function GoogleMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden {...props}>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export function FacebookMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden {...props}>
      <path
        fill="#1877F2"
        d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07c0 6.03 4.39 11.02 10.13 11.93v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.96h-1.51c-1.49 0-1.96.93-1.96 1.88v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.09 24 18.1 24 12.07z"
      />
      <path
        fill="#fff"
        d="m16.67 15.56.53-3.49h-3.33V9.81c0-.95.47-1.88 1.96-1.88h1.51V4.97s-1.37-.24-2.68-.24c-2.74 0-4.53 1.67-4.53 4.69v2.66H7.08v3.49h3.05V24a12.1 12.1 0 0 0 3.74 0v-8.44h2.8z"
      />
    </svg>
  );
}

export function ProviderMark({ provider, className }: { provider: OAuthProvider; className?: string }) {
  return provider === "google" ? <GoogleMark className={className} /> : <FacebookMark className={className} />;
}

export function oauthStartHref(provider: OAuthProvider, next: string | null | undefined): string {
  const safe = safeNextPath(next);
  return `/api/auth/oauth/${provider}${safe ? `?next=${encodeURIComponent(safe)}` : ""}`;
}

/**
 * "Continue with Google / Facebook" above the email form. Plain links: the server starts the
 * provider's sign-in, so they work before any script loads. Renders nothing until a provider is
 * switched on in Supabase.
 */
export function V2OAuthButtons({
  providers,
  next,
  showSameEmailHint = false,
}: {
  providers: OAuthProvider[];
  /** Where to go once signed in (already a safe path, or null). */
  next: string | null;
  /** Sign-in page: tell password users their existing account is reached the same way. */
  showSameEmailHint?: boolean;
}) {
  if (providers.length === 0) return null;
  return (
    <div className="mt-6">
      <div className="space-y-3">
        {providers.map((provider) => (
          <a
            key={provider}
            href={oauthStartHref(provider, next)}
            className="v2-btn-outline min-h-11 w-full justify-center gap-3 py-3 text-sm font-semibold"
          >
            <ProviderMark provider={provider} className="h-5 w-5 shrink-0" />
            {withProvider(SOCIAL_SIGN_IN.continueWith, provider)}
          </a>
        ))}
      </div>
      {showSameEmailHint ? (
        <p className="mt-3 text-xs leading-relaxed text-v2-muted">
          {withProvider(SOCIAL_SIGN_IN.sameEmailHint, providers.length === 1 ? providers[0] : "Google or Facebook")}
        </p>
      ) : null}
      <div className="mt-6 flex items-center gap-3 text-xs font-medium uppercase tracking-wider text-v2-muted">
        <span className="h-px flex-1 bg-gray-200" aria-hidden />
        {SOCIAL_SIGN_IN.orEmail}
        <span className="h-px flex-1 bg-gray-200" aria-hidden />
      </div>
    </div>
  );
}
