"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Gift, ImageOff, KeyRound, Loader2, UserPen, UserRound } from "lucide-react";
import { V2StudioFrame } from "@/components/v2/V2Chrome";
import { useV2Toast } from "@/components/v2/V2Toast";
import { V2ReferralPanel } from "@/components/v2/account/V2ReferralPanel";
import { V2SavedAddressPanel } from "@/components/v2/account/V2SavedAddressPanel";
import { V2SignInMethodsPanel } from "@/components/v2/account/V2SignInMethodsPanel";
import { OAUTH_PROVIDERS, OAUTH_PROVIDER_LABEL, type OAuthProvider } from "@/lib/auth/oauthProviders";
import { V2AddCreditForm } from "@/components/v2/credits/V2AddCreditForm";
import { useCreditCheckoutReturn } from "@/components/v2/credits/useCreditCheckoutReturn";
import { ChangePasswordModal, EditProfileModal } from "@/components/v2/auth/V2UserMenu";
import { V2UserAvatar } from "@/components/v2/ui/V2UserAvatar";
import { useAuth } from "@/context/AuthContext";
import * as api from "@/lib/api/client";
import { WELCOME_GIFT } from "@/content/marketing";
import type { User } from "@/lib/api/types";
import { formatCredits } from "@/lib/credits/money";
import { welcomeGiftLastDay } from "@/lib/credits/welcomeGift";
import { fillCopy } from "@/lib/marketing/copy";
import type { CreditLedgerEntry } from "@/lib/credits/types";
import { cn } from "@/lib/cn";

const CONTENT = "mx-auto w-full max-w-4xl px-5 py-6 sm:px-8 sm:py-8";

/** Human label for a ledger reason code. */
function describeReason(reason: string, note: string | null): string {
  const key = reason.toLowerCase();
  if (key === "welcome_credit_expired") return "Unused sign-up gift expired";
  if (key.includes("topup") || key.includes("top_up") || key.includes("stripe") || key.includes("purchase")) return "Added to wallet";
  if (key.includes("order")) return "Book order";
  if (key.includes("refund")) return "Refund";
  if (key.includes("signup") || key.includes("welcome") || key.includes("bonus")) return "Welcome gift";
  if (key.includes("admin") || key.includes("grant") || key.includes("promo")) return "Promo gift";
  const humanized = reason.replace(/[_-]+/g, " ").trim();
  return note?.trim() || (humanized ? humanized[0].toUpperCase() + humanized.slice(1) : "Adjustment");
}

/**
 * The sign-up gift on the wallet card while some is left: how much, and the last day it can be used.
 * Always shown (no close button) so the date is never a surprise.
 */
function WelcomeGiftBlock({ gift, balanceCents }: { gift: User["welcomeGift"]; balanceCents: number }) {
  if (!gift) return null;
  // The gift is spent first, so spending since this was loaded comes off it.
  const left = Math.min(gift.unusedCents, balanceCents);
  if (left <= 0) return null;
  const date = welcomeGiftLastDay(gift.expiresAt);
  const pages = gift.pages != null && gift.unusedCents === left ? gift.pages : null;
  const amount = fillCopy(WELCOME_GIFT.walletLeft, {
    left: formatCredits(left),
    freePages: pages ? `${pages} free ${pages === 1 ? "page" : "pages"}` : null,
  });
  return (
    <div className="mt-4 rounded-xl border border-v2-primary/25 bg-v2-primary/5 p-3.5">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-v2-ink">
        <Gift className="h-4 w-4 shrink-0 text-v2-primary" aria-hidden />
        {WELCOME_GIFT.walletTitle}
      </p>
      <p className="mt-1 text-sm font-semibold tabular-nums text-v2-ink">{amount}</p>
      <p className="mt-1 text-xs leading-relaxed text-v2-muted">{fillCopy(WELCOME_GIFT.walletBody, { date })}</p>
    </div>
  );
}

export function V2AccountStudio({ oauthProviders }: { oauthProviders: OAuthProvider[] }) {
  const { user, loading: authLoading, refreshUser } = useAuth();
  const router = useRouter();
  const toast = useV2Toast();
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [restoringPhoto, setRestoringPhoto] = useState<OAuthProvider | null>(null);

  const [ledger, setLedger] = useState<CreditLedgerEntry[] | null>(null);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [modal, setModal] = useState<"profile" | "password" | null>(null);
  /** Bump to re-fetch the ledger (e.g. after a top-up). */
  const [ledgerVersion, setLedgerVersion] = useState(0);
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!authLoading && !user) router.replace("/sign-in?next=/account");
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    api.listMyCreditLedger().then((result) => {
      if (cancelled) return;
      if (api.isError(result)) {
        setLedgerError(result.error.message);
        return;
      }
      setLedgerError(null);
      setLedger(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, ledgerVersion]);

  useCreditCheckoutReturn({ onBalanceChanged: () => setLedgerVersion((v) => v + 1) });

  if (authLoading || !user) {
    return (
      <V2StudioFrame>
        <div className="flex flex-1 items-center justify-center text-v2-muted">
          <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading" />
        </div>
      </V2StudioFrame>
    );
  }

  const name = user.displayName || user.email.split("@")[0];

  async function removePhoto() {
    setRemovingPhoto(true);
    const result = await api.removeAvatar();
    if (api.isError(result)) {
      setRemovingPhoto(false);
      toast.error(result.error.message, "Photo not removed");
      return;
    }
    await refreshUser();
    setRemovingPhoto(false);
    toast.success({ title: "Photo removed", message: "Your initial shows instead." });
  }

  async function restorePhoto(provider: OAuthProvider) {
    const label = OAUTH_PROVIDER_LABEL[provider];
    setRestoringPhoto(provider);
    const result = await api.restoreProviderAvatar(provider);
    if (api.isError(result)) {
      setRestoringPhoto(null);
      toast.error(result.error.message, "Photo not added");
      return;
    }
    await refreshUser();
    setRestoringPhoto(null);
    if (result.data.restored) {
      toast.success({ title: "Photo added", message: `Your ${label} photo shows now.` });
    } else {
      toast.info(
        `We couldn't fetch your ${label} photo just now. It will appear the next time you sign in with ${label}.`,
        "Almost there",
      );
    }
  }

  const joined = new Date(user.createdAt);
  const signInMethods = user.signInMethods ?? ["email"];
  // A Google / Facebook-only account has no password to change yet.
  const passwordLabel = signInMethods.includes("email") ? "Change password" : "Set a password";
  // Connected Google / Facebook accounts whose photo can be used when there's no photo.
  const photoProviders = OAUTH_PROVIDERS.filter((p) => signInMethods.includes(p));

  return (
    <V2StudioFrame>
      <main className="flex-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-y-contain pb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:pb-8">
        <div className={CONTENT}>
          <header className="mb-6">
            <h1 className="v2-brand-title text-2xl tracking-tight text-v2-ink sm:text-3xl">Account</h1>
          </header>

          <div className="grid gap-4 lg:grid-cols-[1fr_22rem] lg:items-start">
            {/* ---- balance + add credit */}
            <section className="v2-panel p-5 sm:p-6 lg:order-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-v2-muted">Wallet balance</p>
              <p className="mt-1 text-4xl font-bold tabular-nums text-v2-success-text">
                {formatCredits(user.creditsBalanceCents)}
              </p>
              <p className="mt-1 text-xs text-v2-muted">Pays for new coloring pages and books.</p>
              <WelcomeGiftBlock gift={user.welcomeGift} balanceCents={user.creditsBalanceCents} />
              <div className="mt-5">
                <V2AddCreditForm returnPath="/account" compact />
              </div>
            </section>

            <div className="space-y-4 lg:order-1">
              {/* ---- account details */}
              <section className="v2-panel p-5 sm:p-6">
                <div className="flex items-start gap-4">
                  <V2UserAvatar name={name} src={user.avatarUrl} size={56} shape="circle" />
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-lg font-semibold text-v2-ink">{name}</h2>
                    <p className="truncate text-sm text-v2-muted">{user.email}</p>
                  </div>
                </div>
                <dl className="mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wider text-v2-muted">Member since</dt>
                    <dd className="mt-0.5 text-v2-ink">
                      {Number.isNaN(joined.getTime())
                        ? "—"
                        : joined.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
                    </dd>
                  </div>
                  {user.planTier && user.planTier.toLowerCase() !== "free" ? (
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wider text-v2-muted">Plan</dt>
                      <dd className="mt-0.5 capitalize text-v2-ink">{user.planTier}</dd>
                    </div>
                  ) : null}
                </dl>
                <div className="mt-5 flex flex-wrap gap-2">
                  <button type="button" className="v2-btn-outline text-sm" onClick={() => setModal("profile")}>
                    <UserPen className="h-4 w-4" aria-hidden />
                    Edit profile
                  </button>
                  <button type="button" className="v2-btn-outline text-sm" onClick={() => setModal("password")}>
                    <KeyRound className="h-4 w-4" aria-hidden />
                    {passwordLabel}
                  </button>
                  {user.avatarUrl ? (
                    <button
                      type="button"
                      className="v2-btn-outline text-sm"
                      onClick={() => void removePhoto()}
                      disabled={removingPhoto}
                    >
                      {removingPhoto ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      ) : (
                        <ImageOff className="h-4 w-4" aria-hidden />
                      )}
                      Remove photo
                    </button>
                  ) : (
                    photoProviders.map((provider) => (
                      <button
                        key={provider}
                        type="button"
                        className="v2-btn-outline text-sm"
                        onClick={() => void restorePhoto(provider)}
                        disabled={restoringPhoto !== null}
                      >
                        {restoringPhoto === provider ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        ) : (
                          <UserRound className="h-4 w-4" aria-hidden />
                        )}
                        Use my {OAUTH_PROVIDER_LABEL[provider]} photo
                      </button>
                    ))
                  )}
                </div>
              </section>

              {/* ---- Google / Facebook / password */}
              <V2SignInMethodsPanel
                providers={oauthProviders}
                signInMethods={signInMethods}
                onSetPassword={() => setModal("password")}
              />

              {/* ---- saved address */}
              <V2SavedAddressPanel userId={user.id} />

              {/* ---- refer a friend */}
              <V2ReferralPanel />

              {/* ---- transactions */}
              <section className="v2-panel p-5 sm:p-6">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-lg font-semibold text-v2-ink">Transactions</h2>
                  <Link href="/activity" className="text-sm font-semibold text-v2-link hover:underline">
                    Full history
                  </Link>
                </div>
                {ledgerError ? (
                  <p className="mt-3 text-sm text-red-700" role="alert">
                    {ledgerError}
                  </p>
                ) : ledger == null ? (
                  <p className="mt-3 flex items-center gap-2 text-sm text-v2-muted">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    Loading…
                  </p>
                ) : ledger.length === 0 ? (
                  <p className="mt-3 text-sm text-v2-muted">No transactions yet. Add to your wallet to get started.</p>
                ) : (
                  <ul className="mt-3 divide-y divide-gray-100">
                    {ledger.map((entry) => {
                      const credit = entry.delta >= 0;
                      return (
                        <li key={entry.id} className="flex items-center gap-3 py-3">
                          <span
                            className={cn(
                              "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                              credit ? "bg-v2-success-bg text-v2-success-text" : "bg-v2-bg-subtle text-v2-navy",
                            )}
                            aria-hidden
                          >
                            {credit ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-v2-ink">
                              {describeReason(entry.reason, entry.note)}
                            </span>
                            <span className="block text-xs text-v2-muted">
                              {new Date(entry.createdAt).toLocaleString(undefined, {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })}
                              {entry.note?.trim() &&
                              entry.note.trim().toLowerCase() !==
                                describeReason(entry.reason, entry.note).trim().toLowerCase()
                                ? ` · ${entry.note.trim()}`
                                : ""}
                            </span>
                          </span>
                          <span className="text-right">
                            <span
                              className={cn(
                                "block text-sm font-bold tabular-nums",
                                credit ? "text-v2-success-text" : "text-v2-ink",
                              )}
                            >
                              {credit ? "+" : "−"}
                              {formatCredits(Math.abs(entry.delta))}
                            </span>
                            <span className="block text-xs text-v2-muted tabular-nums">
                              Balance {formatCredits(entry.balanceAfter)}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </div>
      </main>

      {modal === "profile" ? <EditProfileModal onClose={() => setModal(null)} /> : null}
      {modal === "password" ? <ChangePasswordModal onClose={() => setModal(null)} /> : null}
    </V2StudioFrame>
  );
}
