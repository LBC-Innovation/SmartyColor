import type { ShippingChoice, ShippingLevel } from "@/lib/orders/shippingLevels";
import type { WalgreensStore, WalgreensStoreSearch } from "@/lib/walgreens/types";
import type { AdminUser, ApiResult, User } from "@/lib/api/types";
import type { FeatureAccess } from "@/lib/auth/features";
import type { OAuthProvider } from "@/lib/auth/oauthProviders";
import type { BookBindingId } from "@/lib/print/bookBindings";
import type { BookCoverDesign } from "@/lib/print/bookCover";
import type { SignedUpload } from "@/lib/library/types";
import type { AdminCustomerPurchases, AdminOrderDetail, AdminUserOrderSummary } from "@/lib/orders/adminTypes";
import type { AddressSuggestion, BookOrderDetail, BookOrderSummary, DigitalBookPage, ShippingAddress } from "@/lib/orders/types";
import type {
  CreditLedgerEntry,
  CreditTopUpConfirmation,
  PromoCreditSettings,
  ReferralSummary,
} from "@/lib/credits/types";
import type { ActivityFilter, ActivityPage } from "@/lib/activity/types";
import type { UserHistory } from "@/lib/admin/userHistory";
import type { CardChargeDetails, CardRefundRequest, CardRefundResult, UserPayments } from "@/lib/payments/types";
import type {
  AdminUserAlbums,
  PackageSlotAction,
  PackageSlotEventsPage,
  PackageBindingChangeResult,
  PackageBindingQuote,
  PackageSlotsResult,
} from "@/lib/admin/userAlbums";
import type { BookCart, BookCartInput, BookCartSummary } from "@/lib/orders/cartTypes";
import type { AdminPricingData, PriceItem, PriceSku, PrintCostSample } from "@/lib/pricing/types";
import type { FinanceCost, FinanceCostInput, FinanceReport, FinanceSettings } from "@/lib/finance/types";
import type { FunnelReport, GuestCall, GuestCostsReport, VisitorsReport } from "@/lib/guests/types";
import type { FunnelEventInput } from "@/lib/funnel/steps";
import type { MetaReport } from "@/lib/marketing/metaTypes";
import type { FilesReport } from "@/lib/files/types";
import type { AcquisitionReport, AttributionModel, MarketingLink, MarketingLinkInput, SpendEntry } from "@/lib/marketing/acquisitionTypes";

const TOKEN_KEY = "cm_access_token";
const REFRESH_TOKEN_KEY = "cm_refresh_token";
const SESSION_HINT_KEY = "cm_session_hint";
/** Renew a token this long before it lapses, so a request never goes out already stale. */
const REFRESH_SKEW_MS = 60_000;
const REFRESH_LOCK_NAME = "cm_session_refresh";
/** Calls that run before or without a signed-in session; a 401 here is not an expired session. */
const SESSION_AGNOSTIC_PATHS = [
  "/auth/login",
  "/auth/register",
  "/auth/logout",
  "/auth/refresh",
  "/auth/password-reset",
  // Picking up a Google / Facebook sign-in replaces whatever session was there.
  "/auth/oauth/session",
  // A background page-view record must never sign anyone out.
  "/page-views",
];

export interface AuthSession {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  expires_at?: number;
}

export interface AuthData {
  user: { id: string; email: string } | null;
  session: AuthSession | null;
}

export function isError<T>(result: ApiResult<T>): result is Extract<ApiResult<T>, { error: { message: string } }> {
  return result.error !== null;
}

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function storeToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

/** Keep the access token and the refresh token that can renew it. */
export function storeSession(session: Pick<AuthSession, "access_token" | "refresh_token">): void {
  storeToken(session.access_token);
  try {
    if (session.refresh_token) localStorage.setItem(REFRESH_TOKEN_KEY, session.refresh_token);
    else localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
  try {
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    /* ignore */
  }
  clearSessionHint();
}

function getRefreshToken(): string | null {
  try {
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Expiry (ms since epoch) from the JWT's `exp` claim, or null if it can't be read. */
function tokenExpiryMs(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

function isStale(token: string): boolean {
  const expiry = tokenExpiryMs(token);
  return expiry !== null && expiry - Date.now() < REFRESH_SKEW_MS;
}

// --- Session expiry -------------------------------------------------------------------------

type SessionExpiredListener = () => void;
const sessionExpiredListeners = new Set<SessionExpiredListener>();

/** Called when the session is over and cannot be silently renewed. Returns an unsubscribe. */
export function onSessionExpired(listener: SessionExpiredListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
}

function expireSession(): void {
  clearToken();
  sessionExpiredListeners.forEach((listener) => listener());
}

export type RefreshOutcome = "refreshed" | "expired" | "unavailable";

let refreshInFlight: Promise<RefreshOutcome> | null = null;

async function runRefresh(staleToken: string | null): Promise<RefreshOutcome> {
  // Another tab may have renewed while this one waited for the lock.
  const current = getToken();
  if (current && current !== staleToken && !isStale(current)) return "refreshed";
  if (!current) return "expired";

  const refreshToken = getRefreshToken();
  if (!refreshToken) return "expired";

  try {
    const res = await fetch("/api/auth/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (res.ok) {
      const body = (await res.json()) as ApiResult<{ session: AuthSession | null }>;
      if (body.error === null && body.data.session?.access_token) {
        storeSession(body.data.session);
        return "refreshed";
      }
      return "expired";
    }
    // A 4xx is a verdict from the auth server; anything else is an outage, not a logout.
    return res.status >= 400 && res.status < 500 ? "expired" : "unavailable";
  } catch {
    return "unavailable";
  }
}

/**
 * Renew the session with the stored refresh token. Concurrent callers share one attempt, and a
 * Web Lock keeps tabs from spending the same (single-use) refresh token twice.
 */
export function refreshSession(): Promise<RefreshOutcome> {
  if (refreshInFlight) return refreshInFlight;
  const staleToken = getToken();
  const run = async (): Promise<RefreshOutcome> => {
    try {
      if (typeof navigator !== "undefined" && navigator.locks) {
        return await navigator.locks.request(REFRESH_LOCK_NAME, () => runRefresh(staleToken));
      }
      return await runRefresh(staleToken);
    } finally {
      refreshInFlight = null;
    }
  };
  refreshInFlight = run();
  return refreshInFlight;
}

/**
 * Make sure the stored token is usable, renewing it if it is about to lapse. When it cannot be
 * renewed the session is expired. Safe to call whenever the page becomes active again.
 */
export async function ensureFreshSession(): Promise<RefreshOutcome | "none"> {
  const token = getToken();
  if (!token) return "none";
  if (!isStale(token)) return "refreshed";
  const outcome = await refreshSession();
  if (outcome === "expired") expireSession();
  return outcome;
}

/**
 * fetch() for our own API. Attaches the session token (when `withAuth`), renews it ahead of
 * expiry, and on a 401 renews once and retries. If renewal is impossible the session is expired
 * and listeners (the app shell) send the user to sign in.
 */
export async function authedFetch(
  input: string,
  init: RequestInit = {},
  { withAuth = true, handleExpiry = true } = {},
): Promise<Response> {
  if (withAuth && handleExpiry) await ensureFreshSession();

  const send = (): Promise<Response> => {
    const token = withAuth ? getToken() : null;
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(input, { ...init, headers });
  };

  const sentWith = withAuth ? getToken() : null;
  const res = await send();
  if (res.status !== 401 || !sentWith || !handleExpiry) return res;

  // Someone else (another tab, a parallel request) may already have ended or renewed the session.
  if (!getToken()) return res;
  const outcome = getToken() !== sentWith ? "refreshed" : await refreshSession();
  if (outcome === "refreshed") return send();
  if (outcome === "expired") expireSession();
  return res;
}

export function hasSessionToken(): boolean {
  return Boolean(getToken());
}

export interface SessionHint {
  id: string;
  email: string;
}

export function storeSessionHint(hint: SessionHint): void {
  try {
    localStorage.setItem(SESSION_HINT_KEY, JSON.stringify(hint));
  } catch {
    /* ignore */
  }
}

export function readSessionHint(): SessionHint | null {
  try {
    const raw = localStorage.getItem(SESSION_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionHint>;
    if (typeof parsed.id === "string" && typeof parsed.email === "string") {
      return { id: parsed.id, email: parsed.email };
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function clearSessionHint(): void {
  try {
    localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    /* ignore */
  }
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<ApiResult<T>> {
  const handleExpiry = !SESSION_AGNOSTIC_PATHS.some((p) => path.startsWith(p));
  try {
    const res = await authedFetch(
      `/api${path}`,
      {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...(options.headers ?? {}),
        },
      },
      { handleExpiry },
    );

    let body: unknown;
    try {
      body = await res.json();
    } catch {
      return { data: null, error: { message: `Request failed (${res.status})` } };
    }

    const parsed = body as ApiResult<T>;
    if (!res.ok && parsed.error === null) {
      return { data: null, error: { message: `Request failed (${res.status})` } };
    }
    return parsed;
  } catch {
    return { data: null, error: { message: "Network error", code: "UNAVAILABLE" } };
  }
}

export async function login(email: string, password: string): Promise<ApiResult<AuthData>> {
  const result = await request<{
    user: { id: string; email: string } | null;
    session: AuthSession | null;
  }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  if (isError(result)) return result;
  if (result.data.session?.access_token) storeSession(result.data.session);
  return {
    data: { user: result.data.user, session: result.data.session },
    error: null,
  };
}

export async function register(email: string, password: string): Promise<ApiResult<unknown>> {
  return request("/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export type OAuthSessionHandoff = {
  session: { access_token: string; refresh_token: string; expires_at: number | null };
  provider: OAuthProvider;
  mode: "signin" | "link";
  next: string | null;
  isNewAccount: boolean;
};

/** Picks up (once) the session the Google / Facebook callback made, and stores it like a password sign-in. */
export async function takeOAuthSession(): Promise<ApiResult<OAuthSessionHandoff>> {
  const result = await request<OAuthSessionHandoff>("/auth/oauth/session", { method: "POST" });
  if (!isError(result)) storeSession(result.data.session);
  return result;
}

/** Account page: start connecting Google / Facebook to this account. Returns where to send the browser. */
export function startOAuthLink(provider: OAuthProvider): Promise<ApiResult<{ url: string }>> {
  return request("/auth/oauth/link", { method: "POST", body: JSON.stringify({ provider }) });
}

/** Account → Remove photo. */
export function removeAvatar(): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>("/auth/me/avatar", { method: "DELETE" });
}

/** Account → Use my Google / Facebook photo. `restored: false` = it'll be copied at the next sign-in. */
export function restoreProviderAvatar(provider: OAuthProvider): Promise<ApiResult<{ restored: boolean }>> {
  return request<{ restored: boolean }>("/auth/me/avatar", { method: "POST", body: JSON.stringify({ provider }) });
}

/** Emails a reset link. The server picks where the link lands; never pass a redirect from here. */
export async function requestPasswordReset(email: string): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>("/auth/password-reset/request", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

/** Sets a new password using the access token from the emailed link. */
export async function confirmPasswordReset(
  accessToken: string,
  password: string,
): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>("/auth/password-reset/confirm", {
    method: "POST",
    body: JSON.stringify({ access_token: accessToken, password }),
  });
}

export async function logout(): Promise<ApiResult<{ success: boolean }>> {
  const result = await request<{ success: boolean }>("/auth/logout", { method: "POST" });
  clearToken();
  return result;
}

export async function fetchMe(): Promise<ApiResult<User>> {
  return request<User>("/auth/me");
}

export function listAdminUsers(): Promise<ApiResult<AdminUser[]>> {
  return request<AdminUser[]>("/admin/users");
}

export function adminUpdateUser(
  id: string,
  updates: { display_name?: string; avatar_url?: string },
): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>(`/admin/users/${id}`, {
    method: "PATCH",
    body: JSON.stringify(updates),
  });
}

export function adminUpdateUserEmail(id: string, email: string): Promise<ApiResult<{ email: string; pending?: boolean }>> {
  return request<{ email: string; pending?: boolean }>(`/admin/users/${id}/email`, {
    method: "PATCH",
    body: JSON.stringify({ email }),
  });
}

export function createAdminUser(email: string, password: string): Promise<ApiResult<{ id: string; email: string }>> {
  return request<{ id: string; email: string }>("/admin/users", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function suspendUser(id: string): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>(`/admin/users/${id}/suspend`, { method: "PATCH" });
}

export function unsuspendUser(id: string): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>(`/admin/users/${id}/unsuspend`, { method: "PATCH" });
}

export function adminResetPassword(id: string, password: string): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>(`/admin/users/${id}/password`, {
    method: "POST",
    body: JSON.stringify({ password }),
  });
}

export function deleteAdminUser(id: string): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>(`/admin/users/${id}`, { method: "DELETE" });
}

export function unverifyUser(id: string): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>(`/admin/users/${id}/unverify`, { method: "POST" });
}

export function sendMagicLink(id: string, redirectTo: string): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>(`/admin/users/${id}/magic-link`, {
    method: "POST",
    body: JSON.stringify({ redirectTo }),
  });
}

export function resendVerificationEmail(id: string): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>(`/admin/users/${id}/resend-verification`, { method: "POST" });
}

export function verifyUser(id: string): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>(`/admin/users/${id}/verify`, { method: "POST" });
}

export function updateUserPermissions(
  id: string,
  permissions: string[],
): Promise<ApiResult<{ permissions: string[] }>> {
  return request<{ permissions: string[] }>(`/admin/users/${id}/permissions`, {
    method: "PUT",
    body: JSON.stringify({ permissions }),
  });
}

export function updateUserFeatures(
  id: string,
  features: Partial<FeatureAccess>,
): Promise<ApiResult<{ features: FeatureAccess }>> {
  return request<{ features: FeatureAccess }>(`/admin/users/${id}/features`, {
    method: "PUT",
    body: JSON.stringify({ features }),
  });
}

/** "Contact for help" on the home page: emails the support inbox with the account's details. */
export function sendSupportRequest(input: {
  name: string;
  message: string;
  client: { pageUrl?: string; timeZone?: string; locale?: string; localTime?: string; screen?: string };
}): Promise<ApiResult<{ sent: true }>> {
  return request<{ sent: true }>("/support", { method: "POST", body: JSON.stringify(input) });
}

export function listOrders(): Promise<ApiResult<BookOrderSummary[]>> {
  return request<BookOrderSummary[]>("/orders");
}

export function fetchOrder(id: string, sync = true): Promise<ApiResult<BookOrderDetail>> {
  const qs = sync ? "" : "?sync=0";
  return request<BookOrderDetail>(`/orders/${id}${qs}`);
}

export type OrderQuoteData = {
  /** Printing, shipping and tax together. */
  estimatedTotalCents: number | null;
  /** The book before tax (print cost plus Lulu's fulfillment fee). */
  printCents: number | null;
  /** Shipping before tax. */
  shippingCents: number | null;
  taxCents?: number | null;
  currency: string;
  source: string;
  shippingPostcode?: string | null;
  shippingLevel?: string;
  quoteError?: string | null;
  /** Lulu's "did you mean" for the street address sent with the quote. */
  addressSuggestion?: AddressSuggestion | null;
  /** The printer's estimated delivery window (YYYY-MM-DD) for this address and shipping level. */
  estimatedDeliveryMin?: string | null;
  estimatedDeliveryMax?: string | null;
  /** Every shipping speed on offer for this address, cheapest first (main quote only). */
  shippingChoices?: ShippingChoice[];
  /** Part of the total the album's purchase code pays (main quote, album with a code only). */
  coveredCents?: number | null;
  coverageError?: string | null;
};

/** The address the customer saved for future orders; null when they haven't saved one. */
export function fetchSavedAddress(): Promise<ApiResult<ShippingAddress | null>> {
  return request("/account/address");
}

export function saveAddress(address: ShippingAddress): Promise<ApiResult<ShippingAddress>> {
  return request("/account/address", { method: "PUT", body: JSON.stringify(address) });
}

export function clearSavedAddress(): Promise<ApiResult<{ cleared: true }>> {
  return request("/account/address", { method: "DELETE" });
}

export function fetchOrderQuote(input: {
  bindingId: BookBindingId;
  pageCount: number;
  shippingPostcode?: string;
  shippingLevel?: string;
  withShipping?: boolean;
  shippingAddress?: Partial<ShippingAddress>;
  /** The album the book is made from, so its purchase code's share is quoted. */
  projectId?: string | null;
}): Promise<ApiResult<OrderQuoteData>> {
  return request("/orders/quote", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export type BookDraftPayload = {
  bindingId: BookBindingId;
  pageCount: number;
  photoCount: number;
  blankCount: number;
  projectTitle: string;
  shippingPostcode?: string | null;
  shippingAddress?: ShippingAddress | null;
  /** Only when the customer ships somewhere other than their billing address. */
  billingAddress?: ShippingAddress | null;
  pages: DigitalBookPage[];
  coverDesign: BookCoverDesign;
  proofConfirmed: boolean;
  /** Sent to someone else. A gift note travels as the first page in `pages`. */
  isGift: boolean;
  /** The shipping speed picked in the order panel. */
  shippingLevel?: ShippingLevel;
  /** The album the book is made from; its purchase code can pay for the book. */
  projectId?: string | null;
};

/** Signed PUT target for the print-ready front cover image of a draft order. */
export function createOrderCoverUpload(orderId: string): Promise<ApiResult<SignedUpload>> {
  return request(`/orders/${orderId}/cover-upload`, { method: "POST" });
}

export function createDraftBookOrder(
  input: BookDraftPayload,
): Promise<ApiResult<{ orderId: string }>> {
  return request("/orders/draft", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateDraftBookOrder(
  orderId: string,
  input: Omit<BookDraftPayload, "photoCount" | "blankCount">,
): Promise<ApiResult<{ orderId: string }>> {
  return request(`/orders/${orderId}/draft`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function updateOrderShippingAddress(
  orderId: string,
  shippingAddress: ShippingAddress,
): Promise<ApiResult<{ orderId: string }>> {
  return request(`/orders/${orderId}/shipping`, {
    method: "PATCH",
    body: JSON.stringify({ shippingAddress }),
  });
}

export function confirmDraftBookOrder(
  orderId: string,
): Promise<ApiResult<{ orderId: string; status: string }>> {
  return request(`/orders/${orderId}/confirm`, {
    method: "POST",
  });
}

export function placeBookOrder(orderId: string): Promise<
  ApiResult<{
    orderId: string;
    status: string;
    creditsBalanceCents: number;
    creditsAppliedCents: number;
    coveredCents?: number;
  }>
> {
  let timeZone: string | undefined;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    /* the email falls back to a default zone */
  }
  return request(`/orders/${orderId}/place`, {
    method: "POST",
    // Lets the confirmation email show the cancel deadline in the buyer's own time.
    body: JSON.stringify({ timeZone }),
  });
}

/** Buy a print-at-home book; the wallet is charged and the order is created paid. */
export function createDigitalBookOrder(input: {
  projectTitle: string;
  pages: DigitalBookPage[];
}): Promise<ApiResult<{ orderId: string; creditsBalanceCents: number; creditsAppliedCents: number }>> {
  return request("/orders/digital", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** Buy the Same Day Print with Walgreens file (our fee only; Walgreens charges for printing). */
export function createWalgreensBookOrder(input: {
  projectTitle: string;
  pages: DigitalBookPage[];
  /** The front cover drawn in the browser, as a JPEG data URL. */
  coverJpeg: string;
  coverDesign: unknown;
  store: WalgreensStore;
}): Promise<ApiResult<{ orderId: string; creditsBalanceCents: number; creditsAppliedCents: number; handoffUrl: string }>> {
  return request("/orders/walgreens", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** Walgreens stores with a photo lab near a zip code. */
export function searchWalgreensStores(input: { zip: string; radiusMiles: number }): Promise<ApiResult<WalgreensStoreSearch>> {
  return request("/walgreens/stores", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** Save a paid digital order's PDF to the user's device. Free to repeat. */
export async function downloadOrderPdf(
  orderId: string,
  fileName = "colorful-memories-book",
  /** Printed orders: which print-ready file to fetch. */
  file?: "interior" | "cover",
): Promise<ApiResult<true>> {
  return savePdf(`/api/orders/${orderId}/pdf${file ? `?file=${file}` : ""}`, fileName);
}

/**
 * Admin (support): save a customer's order file: `interior` / `cover` are the print-ready PDFs
 * sent to the printer; with no `file`, the digital (or Walgreens) book PDF.
 */
/** The print files an admin can download for a printed order (see the admin order PDF route). */
export type AdminOrderFile = "interior" | "interior-no-blanks" | "cover" | "cover-split" | "book-full" | "book-full-no-blanks";

export function adminDownloadOrderPdf(
  userId: string,
  orderId: string,
  fileName: string,
  file?: AdminOrderFile,
): Promise<ApiResult<true>> {
  return savePdf(`/api/admin/users/${userId}/purchases/${orderId}/pdf${file ? `?file=${file}` : ""}`, fileName);
}

async function savePdf(url: string, fileName: string): Promise<ApiResult<true>> {
  try {
    const res = await authedFetch(url);
    if (!res.ok) {
      let message = "Could not download the PDF.";
      try {
        const body = (await res.json()) as ApiResult<never>;
        if (body.error?.message) message = body.error.message;
      } catch {
        /* keep default */
      }
      return { data: null, error: { message } };
    }
    const blob = await res.blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${fileName.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "colorful-memories-book"}.pdf`;
    link.click();
    URL.revokeObjectURL(link.href);
    return { data: true, error: null };
  } catch {
    return { data: null, error: { message: "Network error", code: "UNAVAILABLE" } };
  }
}

export function createCreditTopUpCheckout(input: {
  amountCents: number;
  returnPath: string;
}): Promise<ApiResult<{ checkoutUrl: string }>> {
  return request("/credits/checkout", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** Back from Stripe Checkout: have the server verify the payment and credit the wallet. */
export function confirmCreditTopUp(sessionId: string): Promise<ApiResult<CreditTopUpConfirmation>> {
  return request<CreditTopUpConfirmation>("/credits/confirm", {
    method: "POST",
    body: JSON.stringify({ sessionId }),
  });
}

export function listMyCreditLedger(): Promise<ApiResult<CreditLedgerEntry[]>> {
  return request<CreditLedgerEntry[]>("/credits/ledger");
}

export function listMyActivity(
  filter: ActivityFilter & { offset?: number } = {},
): Promise<ApiResult<ActivityPage>> {
  const qs = new URLSearchParams();
  if (filter.category) qs.set("category", filter.category);
  if (filter.type) qs.set("type", filter.type);
  if (filter.moneyOnly) qs.set("money", "1");
  if (filter.offset) qs.set("offset", String(filter.offset));
  const query = qs.toString();
  return request<ActivityPage>(`/activity${query ? `?${query}` : ""}`);
}

export function fetchActivityReceiptUrl(activityId: string): Promise<ApiResult<{ url: string }>> {
  return request<{ url: string }>(`/activity/${activityId}/receipt`);
}

export function adminUserPayments(userId: string): Promise<ApiResult<UserPayments>> {
  return request<UserPayments>(`/admin/users/${userId}/payments`);
}

export function adminCardChargeDetails(userId: string, sessionId: string): Promise<ApiResult<CardChargeDetails>> {
  return request<CardChargeDetails>(`/admin/users/${userId}/payments/card?session=${encodeURIComponent(sessionId)}`);
}

export function adminRefundCardPayment(userId: string, input: CardRefundRequest): Promise<ApiResult<CardRefundResult>> {
  return request<CardRefundResult>(`/admin/users/${userId}/payments/refund`, { method: "POST", body: JSON.stringify(input) });
}

export function adminSendPaymentReceipt(
  userId: string,
  entryId: string,
  message?: string,
): Promise<ApiResult<{ emailSent: boolean; to: string }>> {
  return request<{ emailSent: boolean; to: string }>(`/admin/users/${userId}/payments/receipt`, {
    method: "POST",
    body: JSON.stringify({ entryId, message }),
  });
}

export function adminCancelPackageToWallet(
  userId: string,
  packageId: string,
): Promise<ApiResult<{ refundCents: number; creditsBalanceCents: number }>> {
  return request<{ refundCents: number; creditsBalanceCents: number }>(`/admin/users/${userId}/payments/cancel-package`, {
    method: "POST",
    body: JSON.stringify({ packageId }),
  });
}

export function adminListUserCredits(userId: string): Promise<ApiResult<CreditLedgerEntry[]>> {
  return request<CreditLedgerEntry[]>(`/admin/users/${userId}/credits`);
}

export function recordPageView(path: string, search: string): Promise<ApiResult<{ recorded: boolean }>> {
  return request<{ recorded: boolean }>("/page-views", { method: "POST", body: JSON.stringify({ path, search }), keepalive: true });
}

/** Records this browser session's visit (address, rough location and source). */
export function recordSiteVisit(input: { path: string; search: string; referrer: string | null }): Promise<ApiResult<{ recorded: boolean }>> {
  return request<{ recorded: boolean }>("/visits", { method: "POST", body: JSON.stringify(input), keepalive: true });
}

/** Sends guest funnel steps (see src/lib/funnel). `keepalive` lets a batch finish as the page closes. */
export function recordFunnelEvents(input: {
  visitorId: string;
  sessionId: string;
  events: FunnelEventInput[];
}): Promise<ApiResult<{ recorded: number }>> {
  return request<{ recorded: number }>("/funnel", { method: "POST", body: JSON.stringify(input), keepalive: true });
}

export function adminUserAlbums(userId: string): Promise<ApiResult<AdminUserAlbums>> {
  return request<AdminUserAlbums>(`/admin/users/${userId}/albums`);
}

/** Includes a page in its album's pre-paid book, or takes it out. */
export function adminSetPackagePage(
  photoId: string,
  include: boolean,
): Promise<ApiResult<{ included: boolean; changed: boolean }>> {
  return request(`/admin/package-pages/${photoId}`, { method: "PUT", body: JSON.stringify({ include }) });
}

/** A pre-paid book's slot history, newest first; `before` pages back. */
export function adminPackageSlotEvents(codeId: string, before?: string | null): Promise<ApiResult<PackageSlotEventsPage>> {
  const q = before ? `?before=${encodeURIComponent(before)}` : "";
  return request<PackageSlotEventsPage>(`/admin/package-slots/${codeId}/events${q}`);
}

/** Gives back, takes away, adds, removes or recounts a pre-paid book's slots, with a reason. */
export function adminAdjustPackageSlots(
  codeId: string,
  input: { action: PackageSlotAction; amount: number | null; reason: string },
): Promise<ApiResult<PackageSlotsResult>> {
  return request<PackageSlotsResult>(`/admin/package-slots/${codeId}`, { method: "POST", body: JSON.stringify(input) });
}

export function adminPackageBindingQuote(codeId: string): Promise<ApiResult<PackageBindingQuote>> {
  return request<PackageBindingQuote>(`/admin/package-binding/${codeId}`);
}

export function adminChangePackageBinding(
  codeId: string,
  input: { bindingId: string; reason: string; notify: boolean },
): Promise<ApiResult<PackageBindingChangeResult>> {
  return request<PackageBindingChangeResult>(`/admin/package-binding/${codeId}`, { method: "POST", body: JSON.stringify(input) });
}

export function adminUserHistory(userId: string): Promise<ApiResult<UserHistory>> {
  return request<UserHistory>(`/admin/users/${userId}/history`);
}

export function adminGuestCosts(): Promise<ApiResult<GuestCostsReport>> {
  return request<GuestCostsReport>("/admin/guests");
}

/** What Facebook and Instagram brought in over the period. */
export function adminMetaReport(days: "7" | "30" | "90" | "365" | "all"): Promise<ApiResult<MetaReport>> {
  return request<MetaReport>(`/admin/meta?days=${days}`);
}

/** Site visits of the last 30 days, by address (guests and accounts). */
export function adminSiteVisitors(): Promise<ApiResult<VisitorsReport>> {
  return request<VisitorsReport>("/admin/guests?view=visitors");
}

export function adminGuestFunnel(): Promise<ApiResult<FunnelReport>> {
  return request<FunnelReport>("/admin/guests?view=funnel");
}

export function adminFilesReport(options: { days: number | "all"; thumbnails: boolean; hideStaff?: boolean }): Promise<ApiResult<FilesReport>> {
  const qs = new URLSearchParams({
    days: String(options.days),
    ...(options.thumbnails ? { thumbs: "1" } : {}),
    ...(options.hideStaff ? { staff: "hide" } : {}),
  });
  return request<FilesReport>(`/admin/files?${qs}`);
}

export function adminAcquisition(options: { days: "7" | "30" | "90" | "365" | "all"; model: AttributionModel }): Promise<ApiResult<AcquisitionReport>> {
  const qs = new URLSearchParams({ days: options.days, model: options.model });
  return request<AcquisitionReport>(`/admin/acquisition?${qs}`);
}

export function adminListSpend(): Promise<ApiResult<SpendEntry[]>> {
  return request<SpendEntry[]>("/admin/acquisition/spend");
}

export function adminSaveSpend(input: {
  month: string;
  channel: string;
  source?: string;
  campaign?: string;
  amountCents: number;
  note?: string;
}): Promise<ApiResult<SpendEntry>> {
  return request<SpendEntry>("/admin/acquisition/spend", { method: "POST", body: JSON.stringify(input) });
}

export function adminDeleteSpend(id: string): Promise<ApiResult<{ deleted: boolean }>> {
  return request<{ deleted: boolean }>(`/admin/acquisition/spend?id=${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function adminListAlertReads(): Promise<ApiResult<string[]>> {
  return request<string[]>("/admin/alerts/reads");
}

export function adminMarkAlertsRead(keys: string[]): Promise<ApiResult<{ keys: string[] }>> {
  return request<{ keys: string[] }>("/admin/alerts/reads", { method: "POST", body: JSON.stringify({ keys }) });
}

export function adminMarkAlertUnread(key: string): Promise<ApiResult<{ key: string }>> {
  return request<{ key: string }>("/admin/alerts/reads", { method: "DELETE", body: JSON.stringify({ key }) });
}

export function adminListLinks(): Promise<ApiResult<MarketingLink[]>> {
  return request<MarketingLink[]>("/admin/links");
}

export function adminCreateLink(input: MarketingLinkInput): Promise<ApiResult<MarketingLink>> {
  return request<MarketingLink>("/admin/links", { method: "POST", body: JSON.stringify(input) });
}

export function adminArchiveLink(id: string, archived: boolean): Promise<ApiResult<MarketingLink>> {
  return request<MarketingLink>(`/admin/links/${id}`, { method: "PATCH", body: JSON.stringify({ archived }) });
}

export function adminGuestCalls(ip: string): Promise<ApiResult<GuestCall[]>> {
  return request<GuestCall[]>(`/admin/guests?ip=${encodeURIComponent(ip)}`);
}

export function adminListUserOrders(
  userId: string,
  includeHidden = true,
): Promise<ApiResult<AdminUserOrderSummary[]>> {
  const qs = includeHidden ? "?includeHidden=1" : "";
  return request<AdminUserOrderSummary[]>(`/admin/users/${userId}/orders${qs}`);
}

/** Orders tab: the customer's orders, unused prepaid books and where their money went. */
export function adminCustomerPurchases(userId: string): Promise<ApiResult<AdminCustomerPurchases>> {
  return request<AdminCustomerPurchases>(`/admin/users/${userId}/purchases`);
}

/** One order in full; `live` also asks the printer now. */
export function adminCustomerOrderDetail(userId: string, orderId: string, live = false): Promise<ApiResult<AdminOrderDetail>> {
  return request<AdminOrderDetail>(`/admin/users/${userId}/purchases/${orderId}${live ? "?live=1" : ""}`);
}

export type CancelOrderData = { status: string; refundedCents: number };

/** Customer: cancel a print order before production; the wallet is refunded. */
export function cancelOrder(orderId: string, reason: string): Promise<ApiResult<CancelOrderData>> {
  return request<CancelOrderData>(`/orders/${orderId}/cancel`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

/** Admin: cancel any customer's order before production; the wallet is refunded. */
export function adminCancelOrder(orderId: string, reason: string): Promise<ApiResult<CancelOrderData>> {
  return request<CancelOrderData>(`/admin/orders/${orderId}/cancel`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

/**
 * Admin: reopen a paid print order for edits. Cancels the Lulu job, refunds the wallet part,
 * releases any package or code that paid for it, and logs it on the order's history.
 */
export function adminReopenOrderForEdits(orderId: string, note: string): Promise<ApiResult<CancelOrderData>> {
  return request<CancelOrderData>(`/admin/orders/${orderId}/reopen`, {
    method: "POST",
    body: JSON.stringify({ note }),
  });
}

export function adminListAllOrders(status?: string): Promise<ApiResult<AdminUserOrderSummary[]>> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : "";
  return request<AdminUserOrderSummary[]>(`/admin/orders${qs}`);
}

export function adminCancelUserOrder(
  userId: string,
  orderId: string,
  reason?: string,
): Promise<ApiResult<CancelOrderData>> {
  return request<CancelOrderData>(`/admin/users/${userId}/orders/${orderId}/cancel`, {
    method: "POST",
    body: JSON.stringify({ reason: reason ?? "" }),
  });
}

export function adminSubmitOrderToLulu(
  orderId: string,
  options?: { rebuild?: boolean },
): Promise<ApiResult<{ status: string; luluPrintJobId?: number }>> {
  return request<{ status: string; luluPrintJobId?: number }>(`/admin/orders/${orderId}/submit-lulu`, {
    method: "POST",
    ...(options?.rebuild ? { body: JSON.stringify({ rebuild: true }) } : {}),
  });
}

export function adminHideUserOrder(
  userId: string,
  orderId: string,
): Promise<ApiResult<{ success: boolean }>> {
  return request<{ success: boolean }>(`/admin/users/${userId}/orders/${orderId}/hide`, {
    method: "POST",
  });
}

export function adminAdjustUserCredits(
  userId: string,
  input: ({ deltaCents: number } | { amountDollars: string }) & {
    note?: string;
    /** Email the user about a grant, quoting `emailNote` when given. */
    notifyUser?: boolean;
    emailNote?: string;
  },
): Promise<ApiResult<{ creditsBalanceCents: number; emailSent?: boolean }>> {
  return request<{ creditsBalanceCents: number; emailSent?: boolean }>(`/admin/users/${userId}/credits`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function adminGetPromoCredits(): Promise<ApiResult<PromoCreditSettings>> {
  return request<PromoCreditSettings>("/admin/promo-credits");
}

export function adminUpdatePromoCredits(input: {
  welcomeFreeSheets?: number;
  friendCreditDollars?: string;
  sharerCreditDollars?: string;
}): Promise<ApiResult<PromoCreditSettings>> {
  return request<PromoCreditSettings>("/admin/promo-credits", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function fetchReferral(): Promise<ApiResult<ReferralSummary>> {
  return request<ReferralSummary>("/account/referral");
}

export function emailFriendInvite(email: string, note = ""): Promise<ApiResult<{ sent: true }>> {
  return request<{ sent: true }>("/account/referral/email", { method: "POST", body: JSON.stringify({ email, note }) });
}

export function fetchHeardFrom(): Promise<ApiResult<{ answered: boolean }>> {
  return request<{ answered: boolean }>("/account/heard-from");
}

export function saveHeardFrom(answer: string, detail = ""): Promise<ApiResult<{ saved: boolean }>> {
  return request<{ saved: boolean }>("/account/heard-from", { method: "POST", body: JSON.stringify({ answer, detail }) });
}

// ---- carts: books started in the order wizard and not ordered yet ----------

export function listBookCarts(): Promise<ApiResult<BookCartSummary[]>> {
  return request<BookCartSummary[]>("/carts");
}

export function fetchBookCart(id: string): Promise<ApiResult<BookCart>> {
  return request<BookCart>(`/carts/${id}`);
}

export function createBookCart(input: BookCartInput): Promise<ApiResult<BookCartSummary>> {
  return request<BookCartSummary>("/carts", { method: "POST", body: JSON.stringify(input) });
}

export function updateBookCart(id: string, input: BookCartInput): Promise<ApiResult<BookCartSummary>> {
  return request<BookCartSummary>(`/carts/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function deleteBookCart(id: string): Promise<ApiResult<{ id: string }>> {
  return request<{ id: string }>(`/carts/${id}`, { method: "DELETE" });
}

// ---- price catalog (admin) ---------------------------------------------------

export function adminGetPricing(): Promise<ApiResult<AdminPricingData>> {
  return request<AdminPricingData>("/admin/pricing");
}

export function adminGetPrintCosts(pages: number): Promise<ApiResult<PrintCostSample[]>> {
  return request<PrintCostSample[]>(`/admin/pricing/print-costs?pages=${pages}`);
}

export function adminUpdatePrice(
  sku: PriceSku,
  input: { unitCostCents?: number; markupPct?: number; minPriceCents?: number; freeQuota?: number; billable?: boolean },
): Promise<ApiResult<PriceItem>> {
  return request<PriceItem>(`/admin/pricing/${encodeURIComponent(sku)}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

/** Staff accounts (any permission), for hiding their activity on admin pages. */
export function adminStaffIds(): Promise<ApiResult<{ ids: string[] }>> {
  return request<{ ids: string[] }>("/admin/staff");
}

// --- Financials (/admin/finance) ---

export function adminGetFinance(range: { from: string; to: string }, options: { hideStaff?: boolean } = {}): Promise<ApiResult<FinanceReport>> {
  const q = new URLSearchParams({ ...range, ...(options.hideStaff ? { staff: "hide" } : {}) });
  return request<FinanceReport>(`/admin/finance?${q.toString()}`);
}

export function adminCreateFinanceCost(input: FinanceCostInput): Promise<ApiResult<FinanceCost>> {
  return request<FinanceCost>("/admin/finance/costs", { method: "POST", body: JSON.stringify(input) });
}

export function adminUpdateFinanceCost(id: string, input: FinanceCostInput): Promise<ApiResult<FinanceCost>> {
  return request<FinanceCost>(`/admin/finance/costs/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function adminDeleteFinanceCost(id: string): Promise<ApiResult<{ id: string }>> {
  return request<{ id: string }>(`/admin/finance/costs/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function adminUpdateFinanceSettings(
  input: Omit<FinanceSettings, "updatedAt">,
): Promise<ApiResult<FinanceSettings>> {
  return request<FinanceSettings>("/admin/finance/settings", { method: "PUT", body: JSON.stringify(input) });
}
