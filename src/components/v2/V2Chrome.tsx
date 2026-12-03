"use client";

import type { ComponentType, ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { V2UserMenu } from "@/components/v2/auth/V2UserMenu";
import { V2CartMenu } from "@/components/v2/orders/V2CartMenu";
import { useAuth } from "@/context/AuthContext";
import { DEFAULT_FEATURE_ACCESS, homePathFor } from "@/lib/auth/features";
import { formatCredits } from "@/lib/credits/money";
import { CircleDollarSign } from "lucide-react";
import { HolidayBanner } from "@/components/v2/marketing/HolidayBanner";
import { WelcomeGiftBanner } from "@/components/v2/marketing/WelcomeGiftBanner";
import { christmasNoticesActive } from "@/lib/marketing/christmas";
import { V2BrandLogo } from "@/components/v2/ui/V2BrandLogo";
import {
  isV2NavItemActive,
  SIGNED_IN_HOME,
  STUDIO_HOME,
  v2BottomNav,
  v2TopNav,
  type V2NavItem,
} from "@/components/v2/nav-config";

/** Drops the product lines this account (or a guest) doesn't have turned on. */
export function useVisibleNav(items: V2NavItem[]) {
  const { user } = useAuth();
  const access = user?.features ?? DEFAULT_FEATURE_ACCESS;
  return {
    items: items.filter((item) => (!item.feature || access[item.feature]) && (!item.signedIn || user)),
    home: user && access.projects ? SIGNED_IN_HOME : homePathFor(access),
  };
}

function NavButton({
  label,
  icon: Icon,
  active,
  href,
  className,
}: {
  label: string;
  icon: ComponentType<{ className?: string }>;
  active?: boolean;
  href?: string;
  className?: string;
}) {
  const classNames = cn(
    "inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold transition-colors",
    active
      ? "text-v2-link"
      : "text-v2-navy hover:bg-v2-bg-subtle hover:text-v2-ink",
    className,
  );

  if (href) {
    return (
      <Link
        href={href}
        className={classNames}
        aria-current={active ? "page" : undefined}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden />
        <span>{label}</span>
      </Link>
    );
  }

  return (
    <button
      type="button"
      className={classNames}
      aria-current={active ? "page" : undefined}
      disabled
      title="Coming soon"
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      <span>{label}</span>
    </button>
  );
}

function CreditsChip() {
  const { user, loading } = useAuth();
  if (loading || !user) return null;
  const label = formatCredits(user.creditsBalanceCents, { compact: true });
  return (
    <Link
      href="/account"
      className="v2-hit inline-flex max-w-[9rem] items-center gap-1.5 rounded-full border border-v2-success-border bg-v2-success-bg px-2 py-0.5 text-xs font-semibold text-v2-success-text transition hover:border-emerald-400 sm:px-2.5 sm:py-1"
      title={`Wallet balance ${formatCredits(user.creditsBalanceCents)}. Tap to add to your wallet or see transactions.`}
    >
      <CircleDollarSign className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="truncate tabular-nums">{label}</span>
    </Link>
  );
}

export function V2TopBar() {
  const pathname = usePathname();
  const nav = useVisibleNav(v2TopNav);

  return (
    <header className="shrink-0 border-b border-gray-200 bg-white">
      {/* Desktop: two equal side columns, so the links sit at the true center whatever is beside them. */}
      <div className="v2-gutter-x flex w-full items-center justify-between gap-4 py-2.5 sm:py-3.5 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-6">
        <Link href={nav.home} className="min-w-0 justify-self-start rounded-lg outline-offset-2">
          <V2BrandLogo compactOnMobile />
        </Link>

        <nav
          className="hidden items-center gap-1 lg:flex"
          aria-label="Primary"
        >
          {nav.items.map((item) => {
            const active = isV2NavItemActive(pathname, item);
            return (
              <div key={item.id} className="relative pb-1">
                <NavButton
                  label={item.label}
                  icon={item.icon}
                  active={active}
                  href={item.href}
                />
                {active ? (
                  <span className="absolute inset-x-3 -bottom-0.5 h-0.5 rounded-full bg-v2-link" />
                ) : null}
              </div>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2 justify-self-end sm:gap-3">
          <CreditsChip />
          <V2CartMenu />
          <V2UserMenu />
        </div>
      </div>
    </header>
  );
}

export function V2BottomNav() {
  const pathname = usePathname();
  const nav = useVisibleNav(v2BottomNav);

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      aria-label="Mobile"
    >
      <ul
        className="grid"
        style={{ gridTemplateColumns: `repeat(${nav.items.length}, minmax(0, 1fr))` }}
      >
        {nav.items.map((item) => {
          const active = isV2NavItemActive(pathname, item);
          return (
            <li key={item.id}>
              <Link
                href={item.href ?? STUDIO_HOME}
                className={cn(
                  "flex h-14 w-full flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold",
                  active ? "text-v2-link" : "text-v2-muted",
                )}
                aria-current={active ? "page" : undefined}
              >
                <span
                  className={cn(
                    "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
                    active && "bg-v2-primary-light",
                  )}
                >
                  <item.icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

type V2StudioFrameProps = {
  sidebar?: ReactNode;
  children: ReactNode;
  /** Focused flows (checkout) own the bottom of the screen. */
  hideBottomNav?: boolean;
  /**
   * Phones: the whole frame (top bar included) scrolls as one page instead of
   * the content scrolling under a pinned header. Desktop is unchanged.
   */
  pageScroll?: boolean;
};

export function V2StudioFrame({ sidebar, children, hideBottomNav, pageScroll }: V2StudioFrameProps) {
  return (
    <div
      className={cn(
        // Phones scroll the document itself, so Safari sees a scrolling page and can collapse its
        // toolbar; desktop keeps the fixed-height app shell with panes that scroll on their own.
        "flex flex-1 flex-col lg:h-full lg:min-h-0 lg:overflow-hidden",
        pageScroll && "v2-page-scroll",
      )}
    >
      {/* Christmas 2026 arrival-dates banner on every app page, admin included; off from Dec 25
          (see lib/marketing/christmas). */}
      {christmasNoticesActive() ? <HolidayBanner /> : null}
      {/* New account's sign-up gift and its last day, until closed. */}
      <WelcomeGiftBanner />
      <V2TopBar />
      <div className="flex w-full flex-1 lg:min-h-0 lg:overflow-hidden">
        {sidebar}
        {children}
      </div>
      {hideBottomNav ? null : <V2BottomNav />}
    </div>
  );
}
