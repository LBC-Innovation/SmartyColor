import "server-only";
import type { ApiResult } from "@/lib/api/types";
import {
  PACKAGE_CART_PREFIX,
  type BookCart,
  type BookCartInput,
  type BookCartPackage,
  type BookCartPageEntry,
  type BookCartState,
  type BookCartSummary,
} from "@/lib/orders/cartTypes";
import { isShippingLevel } from "@/lib/orders/shippingLevels";
import type { DigitalBookPage } from "@/lib/orders/types";
import { bindingIdForProduct } from "@/lib/print/bookBindings";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { photoAccess } from "@/server/libraryAccess";
import { libraryPaths, signedReadUrls } from "@/server/storage/libraryFiles";

type Row = Record<string, unknown>;
const err = (message: string, code?: string): ApiResult<never> => ({ data: null, error: { message, ...(code ? { code } : {}) } });
const NOT_FOUND = err("Not found", "NOT_FOUND");

/** A cart is a handful of ids and settings; anything near this is not one. */
const MAX_STATE_BYTES = 256 * 1024;
/** Old carts stay until deleted, but the header only needs the recent ones. */
const LIST_LIMIT = 20;
/** The album a cart was built from: the studio keeps one cart per album. */
const ALBUM_PATH = "state->selectedProjectIds->>0";
const SUMMARY_COLUMNS = `id, title, step, binding_id, page_count, photo_count, thumb_path, created_at, updated_at, album_id:${ALBUM_PATH}`;

function db() {
  return getSupabaseAdmin();
}

function summaryFromRow(row: Row, thumbUrl: string | null): BookCartSummary {
  return {
    id: row.id as string,
    title: row.title as string,
    step: row.step as string,
    bindingId: (row.binding_id as string | null) ?? null,
    pageCount: (row.page_count as number) ?? 0,
    photoCount: (row.photo_count as number) ?? 0,
    projectId: (row.album_id as string | null) ?? null,
    thumbUrl,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

async function signThumbs(rows: Row[]): Promise<Map<string, string>> {
  const paths = rows.map((r) => r.thumb_path as string | null).filter((p): p is string => Boolean(p));
  if (paths.length === 0) return new Map();
  try {
    const signed = await signedReadUrls(paths.map(libraryPaths.thumb));
    return new Map(paths.map((p) => [p, signed.get(libraryPaths.thumb(p)) ?? ""]));
  } catch {
    // A missing picture never hides the cart.
    return new Map();
  }
}

/** Storage path of a library revision the user can see, or null. */
async function thumbPathFor(userId: string, revisionId: string | null): Promise<string | null> {
  if (!revisionId) return null;
  try {
    const { data } = await db()
      .from("library_sheet_revisions")
      .select("photo_id, storage_path")
      .eq("id", revisionId)
      .maybeSingle();
    if (!data) return null;
    const access = await photoAccess(userId, data.photo_id as string);
    return access ? (data.storage_path as string) : null;
  } catch {
    return null;
  }
}

function validInput(input: BookCartInput): string | null {
  if (!input || typeof input !== "object") return "Cart is required";
  if (!input.state || typeof input.state !== "object" || input.state.v !== 1) return "Cart state is invalid";
  if (JSON.stringify(input.state).length > MAX_STATE_BYTES) return "Cart is too large";
  return null;
}

async function columnsFor(userId: string, input: BookCartInput): Promise<Row> {
  const count = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);
  return {
    title: (typeof input.title === "string" && input.title.trim().slice(0, 200)) || "My coloring book",
    step: typeof input.step === "string" ? input.step.slice(0, 32) : "book",
    binding_id: typeof input.bindingId === "string" ? input.bindingId.slice(0, 64) : null,
    page_count: count(input.pageCount),
    photo_count: count(input.photoCount),
    thumb_path: await thumbPathFor(userId, typeof input.thumbRevisionId === "string" ? input.thumbRevisionId : null),
    state: input.state as BookCartState,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Of these album ids, the ones this user can still open (owns, or is an active contributor on),
 * and the ones whose album no longer exists at all. An album that exists but was left or unshared
 * is in neither: its book is hidden, not deleted, in case the user is invited back.
 */
async function albumAvailability(
  userId: string,
  albumIds: string[],
): Promise<{ open: Set<string>; gone: Set<string> } | null> {
  const ids = [...new Set(albumIds.filter((id) => UUID.test(id)))];
  if (ids.length === 0) return { open: new Set(), gone: new Set() };
  const [projects, shares] = await Promise.all([
    db().from("library_projects").select("id, user_id").in("id", ids),
    db()
      .from("library_project_shares")
      .select("project_id")
      .eq("user_id", userId)
      .eq("status", "active")
      .in("project_id", ids),
  ]);
  if (projects.error || shares.error) return null;
  const existing = new Map(((projects.data ?? []) as Row[]).map((p) => [p.id as string, p.user_id as string]));
  const shared = new Set(((shares.data ?? []) as Row[]).map((s) => s.project_id as string));
  const open = new Set(ids.filter((id) => existing.get(id) === userId || (existing.has(id) && shared.has(id))));
  const gone = new Set(ids.filter((id) => !existing.has(id)));
  return { open, gone };
}

export async function listCarts(userId: string): Promise<ApiResult<BookCartSummary[]>> {
  const { data, error } = await db()
    .from("book_order_carts")
    .select(SUMMARY_COLUMNS)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error) return err(error.message);
  const all = (data ?? []) as Row[];
  // A book made from an album that was deleted (or that this user can no longer open) can't be
  // resumed, so it isn't offered. Books for deleted albums are cleared away for good.
  const availability = await albumAvailability(
    userId,
    all.map((r) => r.album_id as string | null).filter((a): a is string => Boolean(a)),
  );
  if (availability && availability.gone.size > 0) {
    const stale = all.filter((r) => availability.gone.has(r.album_id as string)).map((r) => r.id as string);
    await db().from("book_order_carts").delete().eq("user_id", userId).in("id", stale);
  }
  const reachable = (album: string | null) =>
    !album || !availability || !UUID.test(album) || availability.open.has(album);
  // Newest first, so the first cart seen for an album is the one that counts. Older copies of
  // the same album's book (saved before carts were kept one per album) stay hidden.
  const seenAlbums = new Set<string>();
  const rows = all.filter((r) => {
    const album = r.album_id as string | null;
    if (!reachable(album)) return false;
    if (!album) return true;
    if (seenAlbums.has(album)) return false;
    seenAlbums.add(album);
    return true;
  });
  const thumbs = await signThumbs(rows);
  const saved = rows.map((r) => summaryFromRow(r, thumbs.get(r.thumb_path as string) || null));
  return { data: await withPackages(userId, saved), error: null };
}

type UnspentPackage = BookCartPackage & {
  projectId: string;
  bindingId: string | null;
  albumName: string;
  photoCount: number;
  boughtAt: string;
  albumUpdatedAt: string | null;
};

/**
 * This account's prepaid books that are still waiting to be ordered: bought by them, not ordered,
 * not refunded, and the album still there. Never throws; a failure lists none.
 */
async function unspentPackages(userId: string): Promise<UnspentPackage[]> {
  const { data: codes, error } = await db()
    .from("purchase_codes")
    .select("id, project_id, binding_id, included_pages, pages_used, shipping_prepaid_cents, redeemed_at, created_at")
    .eq("source", "package")
    .eq("status", "active")
    .eq("redeemed_by", userId)
    .is("book_order_id", null)
    .is("refunded_at", null)
    .not("project_id", "is", null);
  if (error || !codes?.length) return [];
  const albumIds = codes.map((c) => c.project_id as string);
  const [albums, photos] = await Promise.all([
    db().from("library_projects").select("id, name, updated_at").eq("user_id", userId).in("id", albumIds),
    db().from("library_photos").select("project_id").in("project_id", albumIds),
  ]);
  if (albums.error) return [];
  const albumOf = new Map(((albums.data ?? []) as Row[]).map((a) => [a.id as string, a]));
  const photoCount = new Map<string, number>();
  for (const p of (photos.data ?? []) as Row[]) {
    photoCount.set(p.project_id as string, (photoCount.get(p.project_id as string) ?? 0) + 1);
  }
  return (codes as Row[]).flatMap((c) => {
    const album = albumOf.get(c.project_id as string);
    if (!album) return [];
    return [{
      codeId: c.id as string,
      projectId: c.project_id as string,
      bindingId: (c.binding_id as string | null) ?? null,
      includedPages: Number(c.included_pages) || 0,
      pagesUsed: Number(c.pages_used) || 0,
      shippingPrepaid: Number(c.shipping_prepaid_cents) > 0,
      albumName: (album.name as string | null) || "My coloring book",
      photoCount: photoCount.get(c.project_id as string) ?? 0,
      boughtAt: ((c.redeemed_at ?? c.created_at) as string),
      albumUpdatedAt: (album.updated_at as string | null) ?? null,
    }];
  });
}

/**
 * Every prepaid book shows in the cart: on the album's saved cart when the wizard made one,
 * otherwise as its own entry (id `package:<code id>`) that opens the album's book.
 */
async function withPackages(userId: string, saved: BookCartSummary[]): Promise<BookCartSummary[]> {
  const packages = await unspentPackages(userId);
  if (packages.length === 0) return saved;
  const byAlbum = new Map(packages.map((p) => [p.projectId, p]));
  const pkgInfo = (p: UnspentPackage): BookCartPackage => ({
    codeId: p.codeId,
    includedPages: p.includedPages,
    pagesUsed: p.pagesUsed,
    shippingPrepaid: p.shippingPrepaid,
  });
  const out = saved.map((cart) => {
    const p = cart.projectId ? byAlbum.get(cart.projectId) : undefined;
    if (!p) return cart;
    byAlbum.delete(p.projectId);
    return { ...cart, package: pkgInfo(p) };
  });
  for (const p of byAlbum.values()) {
    out.push({
      id: `${PACKAGE_CART_PREFIX}${p.codeId}`,
      title: p.albumName,
      step: "book",
      bindingId: p.bindingId,
      pageCount: p.pagesUsed,
      photoCount: p.photoCount,
      projectId: p.projectId,
      thumbUrl: null,
      createdAt: p.boughtAt,
      updatedAt: p.albumUpdatedAt && p.albumUpdatedAt > p.boughtAt ? p.albumUpdatedAt : p.boughtAt,
      package: pkgInfo(p),
    });
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getCart(userId: string, cartId: string): Promise<ApiResult<BookCart>> {
  const { data, error } = await db()
    .from("book_order_carts")
    .select(`${SUMMARY_COLUMNS}, state`)
    .eq("id", cartId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return error.code === "22P02" ? NOT_FOUND : err(error.message);
  if (!data) return NOT_FOUND;
  const thumbs = await signThumbs([data]);
  return {
    data: {
      ...summaryFromRow(data, thumbs.get(data.thumb_path as string) || null),
      state: data.state as BookCartState,
    },
    error: null,
  };
}

export async function createCart(userId: string, input: BookCartInput): Promise<ApiResult<BookCartSummary>> {
  const invalid = validInput(input);
  if (invalid) return err(invalid, "INVALID_CART");
  // One book per album: a second "new" cart for the same album (another tab, an old page) takes
  // over the existing one instead, and any older copies of it are cleared away.
  const album = Array.isArray(input.state.selectedProjectIds) ? input.state.selectedProjectIds[0] : null;
  if (typeof album === "string" && album) {
    const { data: existing, error: findError } = await db()
      .from("book_order_carts")
      .select("id")
      .eq("user_id", userId)
      .eq(ALBUM_PATH, album)
      .order("updated_at", { ascending: false });
    if (findError) return err(findError.message);
    const [keep, ...stale] = (existing ?? []).map((r) => r.id as string);
    if (keep) {
      if (stale.length > 0) await db().from("book_order_carts").delete().eq("user_id", userId).in("id", stale);
      return updateCart(userId, keep, input);
    }
  }
  const { data, error } = await db()
    .from("book_order_carts")
    .insert({ user_id: userId, ...(await columnsFor(userId, input)) })
    .select(SUMMARY_COLUMNS)
    .single();
  if (error) return err(error.message);
  return { data: summaryFromRow(data, null), error: null };
}

export async function updateCart(
  userId: string,
  cartId: string,
  input: BookCartInput,
): Promise<ApiResult<BookCartSummary>> {
  const invalid = validInput(input);
  if (invalid) return err(invalid, "INVALID_CART");
  const { data, error } = await db()
    .from("book_order_carts")
    .update({ ...(await columnsFor(userId, input)), updated_at: new Date().toISOString() })
    .eq("id", cartId)
    .eq("user_id", userId)
    .select(SUMMARY_COLUMNS)
    .maybeSingle();
  if (error) return error.code === "22P02" ? NOT_FOUND : err(error.message);
  if (!data) return NOT_FOUND;
  return { data: summaryFromRow(data, null), error: null };
}

/** Clears every saved book made from this album, for whoever started it (the album is being deleted). */
export async function deleteCartsForAlbum(albumId: string): Promise<void> {
  if (!UUID.test(albumId)) return;
  const { error } = await db().from("book_order_carts").delete().eq(ALBUM_PATH, albumId);
  if (error) console.error(JSON.stringify({ level: "warn", message: "carts: album cleanup failed", albumId, error: error.message }));
}

export async function deleteCart(userId: string, cartId: string): Promise<ApiResult<{ id: string }>> {
  const { error } = await db().from("book_order_carts").delete().eq("id", cartId).eq("user_id", userId);
  if (error && error.code !== "22P02") return err(error.message);
  return { data: { id: cartId }, error: null };
}

/**
 * Puts a reopened order's book back in the customer's cart, so the studio picks it up where they
 * left off: same album, format, cover, gift note, blank backs, shipping speed and picture fit. The
 * pages themselves always come from the album. The proof isn't carried over, so the customer
 * looks the book over again before paying. If the album already has a book in the cart (they
 * started changing it), that one is kept as it is.
 */
export async function restoreCartFromOrder(orderId: string): Promise<ApiResult<{ cartId: string } | null>> {
  const { data: order, error } = await db()
    .from("book_orders")
    .select("user_id, project_id, project_title, product_id, print_pages, cover_design, is_gift, gift_note, blank_backs, lined_backs, shipping_level, billing_address")
    .eq("id", orderId)
    .maybeSingle();
  if (error) return err(error.message);
  if (!order) return NOT_FOUND;
  const userId = order.user_id as string | null;
  const album = order.project_id as string | null;
  const bindingId = bindingIdForProduct(order.product_id as string);
  // Without the account or the album there is nothing to edit; the order page says so.
  if (!userId || !album || !UUID.test(album) || !bindingId) return { data: null, error: null };
  const availability = await albumAvailability(userId, [album]);
  if (!availability?.open.has(album)) return { data: null, error: null };

  const { data: existing, error: findError } = await db()
    .from("book_order_carts")
    .select("id")
    .eq("user_id", userId)
    .eq(ALBUM_PATH, album)
    .order("updated_at", { ascending: false })
    .limit(1);
  if (findError) return err(findError.message);
  if (existing?.[0]) return { data: { cartId: existing[0].id as string }, error: null };

  const printed = (Array.isArray(order.print_pages) ? order.print_pages : []) as DigitalBookPage[];
  const photos = printed.filter((p): p is Extract<DigitalBookPage, { kind: "photo" }> => p.kind === "photo");
  // Revisions name the version printed; the cart (like the studio) names the album photo.
  const revisionIds = [...new Set(photos.map((p) => p.revisionId).filter((id) => UUID.test(id)))];
  const photoOf = new Map<string, string>();
  if (revisionIds.length > 0) {
    const { data: revisions } = await db()
      .from("library_sheet_revisions")
      .select("id, photo_id, storage_path")
      .in("id", revisionIds);
    for (const r of (revisions ?? []) as Row[]) photoOf.set(r.id as string, r.photo_id as string);
  }
  const pages: BookCartPageEntry[] = photos.flatMap((p) => {
    const photoId = photoOf.get(p.revisionId);
    if (!photoId) return [];
    return [{
      id: `${album}:${photoId}`,
      kind: "photo" as const,
      ...(p.rotation ? { rotation: p.rotation } : {}),
      ...(p.mirrored ? { mirrored: true } : {}),
    }];
  });
  const fit = photos[0]?.fit === "full" ? "full" : "framed";
  const giftNote = typeof order.gift_note === "string" ? order.gift_note : "";
  const shippingLevel = order.shipping_level as string | null;

  const state: BookCartState & Record<string, unknown> = {
    v: 1,
    step: "review",
    visited: ["book", "pages", "cover", "review"],
    selectedProjectIds: [album],
    bindingId,
    bindingTouched: true,
    pageFit: fit,
    pageFitChosen: true,
    ...(isShippingLevel(shippingLevel) ? { shippingLevel } : {}),
    blankBacks: order.blank_backs === true,
    linedBacks: order.lined_backs === true,
    coverChoices: { title: true, layout: true },
    pages,
    removedIds: [],
    coverDesign: order.cover_design ?? null,
    shipDifferent: Boolean(order.billing_address),
    isGift: order.is_gift === true,
    giftNote,
  };
  const firstRevision = photos.find((p) => photoOf.has(p.revisionId))?.revisionId ?? null;
  const created = await createCart(userId, {
    title: (order.project_title as string | null) ?? "My coloring book",
    step: "review",
    bindingId,
    pageCount: printed.filter((p) => !(p.kind === "blank" && p.back)).length,
    photoCount: photos.length,
    thumbRevisionId: firstRevision,
    state,
  });
  if (created.error) return { data: null, error: created.error };
  return { data: { cartId: created.data!.id }, error: null };
}
