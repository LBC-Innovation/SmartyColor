import "server-only";
import { randomBytes } from "node:crypto";
import type { DigitalBookPage } from "@/lib/orders/types";
import { bookPhotosPath } from "@/lib/print/coverPhotosNote";
import { SITE_URL } from "@/lib/siteUrl";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { referralCodeFor } from "@/server/referralService";
import { libraryPaths, signedReadUrls } from "@/server/storage/libraryFiles";
import { scheduleImageCopies } from "@/server/storage/libraryThumbs";

/**
 * The photos page behind the QR code on a printed book's back cover (migration 0068). Each order
 * has one link, made when its print files are built so the printed token never changes. It lists
 * the album photos behind the book's coloring pages, in book order; the page reads them live, so a
 * photo deleted from the album drops off the page. The owner can turn the page off.
 */

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22,128}$/;
/** Order states in which the photo list may still follow the pages; after them it is frozen. */
const EDITABLE_ORDER_STATES = ["draft", "awaiting_payment"];
const IMAGE_TTL_SECONDS = 60 * 60;

type LinkRow = { id: string; token: string; order_id: string; user_id: string | null; photo_ids: string[]; revoked_at: string | null };
const COLUMNS = "id, token, order_id, user_id, photo_ids, revoked_at";

function db() {
  return getSupabaseAdmin();
}

/** 22 URL-safe characters: short enough to keep the printed QR code easy to scan. */
export function newPhotoLinkToken(): string {
  return randomBytes(16).toString("base64url");
}

export function isPhotoLinkToken(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

/** What the QR code encodes. Kept bare (no tags) so the code stays small; the page adds the tags. */
export function bookPhotosUrl(token: string): string {
  return `${SITE_URL}${bookPhotosPath(token)}`;
}

/** The library photos behind the book's coloring pages, in page order, each once. */
export async function photoIdsForPages(pages: readonly DigitalBookPage[]): Promise<string[]> {
  const revisionIds = [...new Set(pages.flatMap((p) => (p.kind === "photo" ? [p.revisionId] : [])))];
  if (revisionIds.length === 0) return [];
  const photoOf = new Map<string, string>();
  for (let i = 0; i < revisionIds.length; i += 200) {
    const { data, error } = await db()
      .from("library_sheet_revisions")
      .select("id, photo_id")
      .in("id", revisionIds.slice(i, i + 200));
    if (error) throw new Error(`Could not read the book's pages: ${error.message}`);
    for (const r of data ?? []) photoOf.set(r.id as string, r.photo_id as string);
  }
  const ids: string[] = [];
  for (const id of revisionIds) {
    const photoId = photoOf.get(id);
    if (photoId && !ids.includes(photoId)) ids.push(photoId);
  }
  return ids;
}

async function linkForOrder(orderId: string): Promise<LinkRow | null> {
  const { data, error } = await db().from("book_photo_links").select(COLUMNS).eq("order_id", orderId).maybeSingle();
  if (error) throw new Error(`Could not read the photos link: ${error.message}`);
  return (data as LinkRow | null) ?? null;
}

/**
 * The QR code URL for an order's back cover, making the order's link if it has none. Safe to run
 * again: an order keeps one token. Until the order is paid its photo list follows the pages; after
 * that it is frozen. Returns null (and logs) when the link can't be made, so the cover prints
 * without the note rather than blocking the order.
 */
export async function preparePhotoLinkForOrder(input: {
  userId: string;
  orderId: string;
  pages: readonly DigitalBookPage[];
}): Promise<string | null> {
  try {
    const existing = await linkForOrder(input.orderId);
    if (existing) {
      const { data: order } = await db().from("book_orders").select("status").eq("id", input.orderId).maybeSingle();
      const status = (order?.status as string | undefined) ?? "draft";
      if (EDITABLE_ORDER_STATES.includes(status)) {
        const photoIds = await photoIdsForPages(input.pages);
        const { error } = await db()
          .from("book_photo_links")
          .update({ photo_ids: photoIds, updated_at: new Date().toISOString() })
          .eq("id", existing.id);
        if (error) throw new Error(error.message);
      }
      return bookPhotosUrl(existing.token);
    }

    const photoIds = await photoIdsForPages(input.pages);
    if (photoIds.length === 0) return null;
    // One link per order (unique index on order_id): a racing build does nothing here and both
    // read the same row, so the token printed on the cover is the one that stays.
    const { error } = await db()
      .from("book_photo_links")
      .upsert(
        { token: newPhotoLinkToken(), order_id: input.orderId, user_id: input.userId, photo_ids: photoIds },
        { onConflict: "order_id", ignoreDuplicates: true },
      );
    if (error) throw new Error(error.message);
    const row = await linkForOrder(input.orderId);
    return row ? bookPhotosUrl(row.token) : null;
  } catch (e) {
    console.warn(
      JSON.stringify({ level: "warn", message: "Book photos link not made; cover prints without it", orderId: input.orderId, error: String(e) }),
    );
    return null;
  }
}

/**
 * Store the link for a QR code already printed with `token`, for a book whose PDF is built before
 * its order row exists (Walgreens). Never throws: a failure is logged, and the printed code then
 * shows "We couldn't find these photos" rather than failing a paid order.
 */
export async function storePhotoLinkForOrder(input: {
  userId: string;
  orderId: string;
  token: string;
  photoIds: string[];
}): Promise<void> {
  try {
    const { error } = await db()
      .from("book_photo_links")
      .upsert(
        { token: input.token, order_id: input.orderId, user_id: input.userId, photo_ids: input.photoIds },
        { onConflict: "order_id", ignoreDuplicates: true },
      );
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error(
      JSON.stringify({ level: "error", message: "Book photos link not stored; printed QR code has no page", orderId: input.orderId, error: String(e) }),
    );
  }
}

export type PublicBookPhoto = { id: string; url: string; width: number | null; height: number | null };

/** What the public photos page shows. Image URLs are short-lived signed links. */
export type PublicBookPhotos = {
  photos: PublicBookPhoto[];
  /** The book owner's Share with a friend code, for crediting a sign-up; null if it can't be had. */
  refCode: string | null;
};

/**
 * The photos behind a QR token (throws on a database error): null if unknown, `{ revoked: true }`
 * if its owner turned it off. Nothing but the pictures is read: no captions, names or album title.
 */
export async function loadPublicBookPhotos(token: string): Promise<PublicBookPhotos | { revoked: true } | null> {
  if (!isPhotoLinkToken(token)) return null;
  const { data, error } = await db().from("book_photo_links").select(COLUMNS).eq("token", token).maybeSingle();
  // A database error must not look like "not found": throw so the page shows a retryable error.
  if (error) throw new Error(`Could not load the book's photos: ${error.message}`);
  if (!data) return null;
  const link = data as LinkRow;
  if (link.revoked_at) return { revoked: true };

  const ids = link.photo_ids ?? [];
  const rows: { id: string; storage_path: string; width: number | null; height: number | null }[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data: found, error: photosError } = await db()
      .from("library_photos")
      .select("id, storage_path, width, height")
      .in("id", ids.slice(i, i + 200));
    if (photosError) throw new Error(`Could not load the book's photos: ${photosError.message}`);
    rows.push(...((found ?? []) as typeof rows));
  }
  const order = new Map(ids.map((id, i) => [id, i]));
  rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));

  // Screen-sized copies keep a guest from downloading full-size originals; any not made yet are
  // made in the background and the original stands in this once.
  const paths = rows.map((r) => r.storage_path);
  const [originals, displays] = await Promise.all([
    signedReadUrls(paths, IMAGE_TTL_SECONDS).catch(() => new Map<string, string>()),
    signedReadUrls(paths.map(libraryPaths.display), IMAGE_TTL_SECONDS).catch(() => new Map<string, string>()),
  ]);
  const missing = new Map(paths.filter((p) => !displays.has(libraryPaths.display(p))).map((p) => [p, ["display" as const]]));
  if (missing.size > 0) scheduleImageCopies(missing);

  const photos = rows.flatMap((r) => {
    const url = displays.get(libraryPaths.display(r.storage_path)) ?? originals.get(r.storage_path);
    return url ? [{ id: r.id, url, width: r.width, height: r.height }] : [];
  });
  const refCode = link.user_id ? await referralCodeFor(link.user_id) : null;
  return { photos, refCode };
}

/** An order's link, for its owner: null if the order isn't theirs or has no link. */
export async function getOwnPhotoLink(orderId: string, userId: string): Promise<LinkRow | null> {
  const { data: order } = await db().from("book_orders").select("id").eq("id", orderId).eq("user_id", userId).maybeSingle();
  if (!order) return null;
  return linkForOrder(orderId);
}

/** Turn an order's photos page off (or back on). */
export async function setPhotoLinkRevoked(link: LinkRow, revoked: boolean): Promise<LinkRow | null> {
  const revokedAt = revoked ? (link.revoked_at ?? new Date().toISOString()) : null;
  const { error } = await db()
    .from("book_photo_links")
    .update({ revoked_at: revokedAt, updated_at: new Date().toISOString() })
    .eq("id", link.id);
  if (error) return null;
  return { ...link, revoked_at: revokedAt };
}
