"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { ProviderMark, oauthErrorMessage, withProvider } from "@/components/v2/auth/V2OAuthButtons";
import { SOCIAL_SIGN_IN } from "@/content/marketing";
import * as api from "@/lib/api/client";
import {
  OAUTH_PROVIDER_LABEL,
  isOAuthProvider,
  oauthErrorCode,
  visibleOAuthProviders,
  type OAuthErrorCode,
  type OAuthProvider,
} from "@/lib/auth/oauthProviders";

/**
 * Account → Sign-in methods. Lets an existing password account add Google / Facebook (even one
 * with a different email), and shows a Google-only account that it can also set a password.
 */
export function V2SignInMethodsPanel({
  providers: enabledProviders,
  signInMethods,
  onSetPassword,
}: {
  /** Providers switched on in Supabase. */
  providers: OAuthProvider[];
  /** What this account can already sign in with ("email", "google", …). */
  signInMethods: string[];
  onSetPassword: () => void;
}) {
  const searchParams = useSearchParams();
  // A review-only provider (see REVIEW_ONLY_PROVIDERS) still shows once it's connected.
  const visible = visibleOAuthProviders(enabledProviders, searchParams);
  const providers = enabledProviders.filter((p) => visible.includes(p) || signInMethods.includes(p));
  const linkedParam = searchParams.get("linked");
  const linked = isOAuthProvider(linkedParam) ? linkedParam : null;
  const urlError = oauthErrorCode(searchParams.get("oauth_error"));
  const urlErrorProvider = searchParams.get("provider");
  const [busy, setBusy] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(
    urlError ? oauthErrorMessage(urlError, urlErrorProvider) : null,
  );

  // Clear ?linked / ?oauth_error so a reload doesn't repeat the message.
  useEffect(() => {
    if (!linked && !urlError) return;
    const url = new URL(window.location.href);
    for (const key of ["linked", "oauth_error", "provider"]) url.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [linked, urlError]);

  if (providers.length === 0) return null;

  const hasPassword = signInMethods.includes("email");

  async function connect(provider: OAuthProvider) {
    setBusy(provider);
    setError(null);
    const result = await api.startOAuthLink(provider);
    if (api.isError(result)) {
      setBusy(null);
      const code = oauthErrorCode(result.error.code ?? "failed") as OAuthErrorCode;
      setError(code === "failed" ? result.error.message : oauthErrorMessage(code, provider));
      return;
    }
    window.location.assign(result.data.url);
  }

  return (
    <section className="v2-panel p-5 sm:p-6" aria-labelledby="signin-methods-title">
      <h2 id="signin-methods-title" className="text-lg font-semibold text-v2-ink">
        {SOCIAL_SIGN_IN.methodsTitle}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-v2-muted">{SOCIAL_SIGN_IN.methodsBody}</p>

      {linked ? (
        <p
          role="status"
          className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm leading-relaxed text-emerald-900"
        >
          {withProvider(SOCIAL_SIGN_IN.linked, linked)}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      <ul className="mt-4 divide-y divide-gray-200 rounded-2xl border border-gray-200">
        <li className="flex items-center gap-3 px-4 py-3">
          <KeyRound className="h-5 w-5 shrink-0 text-v2-muted" aria-hidden />
          <span className="min-w-0 flex-1 text-sm font-medium text-v2-ink">{SOCIAL_SIGN_IN.passwordMethod}</span>
          {hasPassword ? (
            <ConnectedBadge />
          ) : (
            <button type="button" className="v2-btn-outline min-h-11 text-sm" onClick={onSetPassword}>
              {SOCIAL_SIGN_IN.setPassword}
            </button>
          )}
        </li>
        {providers.map((provider) => {
          const connected = signInMethods.includes(provider);
          return (
            <li key={provider} className="flex items-center gap-3 px-4 py-3">
              <ProviderMark provider={provider} className="h-5 w-5 shrink-0" />
              <span className="min-w-0 flex-1 text-sm font-medium text-v2-ink">{OAUTH_PROVIDER_LABEL[provider]}</span>
              {connected ? (
                <ConnectedBadge />
              ) : (
                <button
                  type="button"
                  className="v2-btn-outline min-h-11 text-sm"
                  disabled={busy !== null}
                  onClick={() => void connect(provider)}
                  aria-label={`${SOCIAL_SIGN_IN.connect} ${OAUTH_PROVIDER_LABEL[provider]}`}
                >
                  {busy === provider ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  {SOCIAL_SIGN_IN.connect}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ConnectedBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-v2-success-text">
      <CheckCircle2 className="h-4 w-4" aria-hidden />
      {SOCIAL_SIGN_IN.connected}
    </span>
  );
}
