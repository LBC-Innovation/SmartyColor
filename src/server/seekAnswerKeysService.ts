import "server-only";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import type { ApiResult } from "@/lib/api/types";
import type { DigitalBookPage } from "@/lib/orders/types";
import { seekPageFinds } from "@/lib/seek/frontItems";
import { seekFrontPageCount, type SeekAnswerKeySnapshot } from "@/lib/seek/types";
import { seekMismatchLogLine } from "@/lib/seek/orderRejection";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { seekAnswerKeyUrl, seekFrontItemsForPages, type SeekFrontPlan } from "@/server/seekFrontPageService";
import { getObjectBytes, putObject } from "@/server/storage/libraryFiles";

/**
 * Seek & Find answer keys: one per placed order, frozen from the order's own page list. The QR code
 * on the book's front page carries the key's token; the public answer page reads it by token.
 */

export type AnswerKey = {
  id: string;
  token: string;
  orderId: string;
  userId: string | null;
  title: string;
  snapshot: SeekAnswerKeySnapshot;
  revokedAt: string | null;
  createdAt: string;
};

type Row = {
  id: string;
  token: string;
  order_id: string;
  user_id: string | null;
  title: string;
  snapshot: SeekAnswerKeySnapshot;
  revoked_at: string | null;
  created_at: string;
};

const COLUMNS = "id, token, order_id, user_id, title, snapshot, revoked_at, created_at";

function toKey(row: Row): AnswerKey {
  return {
    id: row.id,
    token: row.token,
    orderId: row.order_id,
    userId: row.user_id,
    title: row.title,
    snapshot: row.snapshot,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
  };
}

function fail<T>(message: string, code?: string): ApiResult<T> {
  return { data: null, error: { message, ...(code ? { code } : {}) } };
}

/** 32 URL-safe characters (192 random bits): unguessable, so the link is the only secret. */
export function newAnswerKeyToken(): string {
  return randomBytes(24).toString("base64url");
}

/**
 * The key's snapshot: every printed photo page with its printed page number, the sheet version and
 * how it was turned, and where each listed item hides on it. Page numbers count what the customer
 * counts: every page, front pages included, but not the empty backs of one-sided printing.
 */
export function buildAnswerKeySnapshot(plan: SeekFrontPlan, pages: readonly DigitalBookPage[]): SeekAnswerKeySnapshot {
  const listed = new Set(plan.items.map((item) => item.itemId));
  const snapshotPages: SeekAnswerKeySnapshot["pages"] = [];
  let pageNumber = 0;
  for (const page of pages) {
    if (page.kind === "blank" && page.back === true) continue;
    pageNumber += 1;
    if (page.kind !== "photo") continue;
    const revision = plan.revisions.get(page.revisionId);
    if (!revision) continue;
    snapshotPages.push({
      pageNumber,
      revisionId: page.revisionId,
      imagePath: revision.imagePath,
      rotation: page.rotation,
      ...(page.mirrored ? { mirrored: true } : {}),
      // Only the items the front page lists, so the key never reveals more than the book asks for.
      finds: seekPageFinds(revision.seekCheck).filter((find) => listed.has(find.itemId)),
    });
  }
  return {
    version: 1,
    title: plan.title,
    items: plan.items.map((item) => ({
      itemId: item.itemId,
      name: item.name,
      imagePath: item.imagePath,
    })),
    pages: snapshotPages,
  };
}

/** Longest side of a retained answer picture: sharp enough to spot the item, small enough to keep many orders. */
const ANSWER_IMAGE_PX = 1100;
const ANSWER_IMAGE_CONCURRENCY = 4;

/** Where an order keeps its answer pictures: in its own folder, which account deletion purges with the order's files. */
function answerImagePath(userId: string, orderId: string, revisionId: string): string {
  return `${userId}/_orders/${orderId}/seek/${revisionId}.webp`;
}

/**
 * The key must outlive the album's own files: a customer may later delete the photo, the album, or
 * swap the version, and any of those removes the sheet image (so does storage cleanup of unused
 * versions). So each page that has something to find is saved as a small picture inside the order's
 * folder, which cleanup treats as order files, and the snapshot points at that copy. A page whose
 * picture can't be saved keeps pointing at the original sheet.
 */
async function retainAnswerImages(userId: string, orderId: string, snapshot: SeekAnswerKeySnapshot): Promise<void> {
  const wanted = snapshot.pages.filter((page) => page.finds.length > 0);
  let next = 0;
  async function worker() {
    while (next < wanted.length) {
      const page = wanted[next++];
      try {
        const { bytes } = await getObjectBytes(page.imagePath);
        const small = await sharp(bytes)
          .rotate()
          .flatten({ background: "#ffffff" })
          .resize(ANSWER_IMAGE_PX, ANSWER_IMAGE_PX, { fit: "inside", withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer();
        const path = answerImagePath(userId, orderId, page.revisionId);
        await putObject(path, small, "image/webp", { actorId: userId, source: "book_order" });
        page.imagePath = path;
      } catch (e) {
        console.warn(
          JSON.stringify({ level: "warn", message: "Seek answer picture not retained", orderId, revisionId: page.revisionId, error: String(e) }),
        );
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(ANSWER_IMAGE_CONCURRENCY, wanted.length) }, worker));
}

/** Where an order keeps the copy of a listed item's drawing. */
function answerItemPath(userId: string, orderId: string, itemId: string): string {
  return `${userId}/_orders/${orderId}/seek/item-${itemId}.png`;
}

/**
 * The listed items' drawings are copied into the order's folder too, like the page sheets: a later
 * redraw or retirement of a library item (or cleanup of its old drawing) must not change a paid
 * order's front page or key. An item whose copy fails keeps pointing at the library drawing.
 */
async function retainItemImages(userId: string, orderId: string, snapshot: SeekAnswerKeySnapshot): Promise<void> {
  await Promise.all(
    snapshot.items.map(async (item) => {
      try {
        const { bytes } = await getObjectBytes(item.imagePath);
        const path = answerItemPath(userId, orderId, item.itemId);
        await putObject(path, bytes, "image/png", { actorId: userId, source: "book_order" });
        item.imagePath = path;
      } catch (e) {
        console.warn(
          JSON.stringify({ level: "warn", message: "Seek item picture not retained", orderId, itemId: item.itemId, error: String(e) }),
        );
      }
    }),
  );
}

/** The key of an order, or null. */
export async function getAnswerKeyForOrder(orderId: string): Promise<AnswerKey | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("seek_answer_keys")
    .select(COLUMNS)
    .eq("order_id", orderId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the answer key: ${error.message}`);
  return data ? toKey(data as Row) : null;
}

/** The key behind a QR token (revoked ones included: check `revokedAt`), or null if the token is unknown. */
export async function getAnswerKeyByToken(token: string): Promise<AnswerKey | null> {
  if (!/^[A-Za-z0-9_-]{22,128}$/.test(token)) return null;
  const { data, error } = await getSupabaseAdmin().from("seek_answer_keys").select(COLUMNS).eq("token", token).maybeSingle();
  if (error) throw new Error(`Could not read the answer key: ${error.message}`);
  return data ? toKey(data as Row) : null;
}

/**
 * The order's answer key, made from the order's frozen page list. Safe to run again: an order has
 * one key, and its token (already printed or about to be) never changes. Until the order is paid
 * its snapshot follows the pages it is built from; after that it is frozen. `token` lets a caller
 * that must print the QR code before the order row exists choose the token first.
 */
export async function createOrGetAnswerKey(input: {
  orderId: string;
  userId: string;
  pages: readonly DigitalBookPage[];
  /** The front page plan for `pages`, when the caller already has it. */
  plan?: SeekFrontPlan;
  token?: string;
}): Promise<ApiResult<AnswerKey>> {
  const db = getSupabaseAdmin();
  let existing: AnswerKey | null;
  try {
    existing = await getAnswerKeyForOrder(input.orderId);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not read the answer key.");
  }

  if (existing) {
    const { data: order } = await db.from("book_orders").select("status").eq("id", input.orderId).maybeSingle();
    const status = (order?.status as string | undefined) ?? "draft";
    if (status !== "draft" && status !== "awaiting_payment") return { data: existing, error: null };
  }

  const planned = input.plan ? { data: input.plan, error: null } : await seekFrontItemsForPages(input.userId, input.pages);
  if (planned.error) return { data: null, error: planned.error };
  const plan = planned.data!;
  if (plan.items.length === 0) return fail("This book has no Seek & Find items to answer.", "NO_SEEK_ITEMS");
  const snapshot = buildAnswerKeySnapshot(plan, input.pages);
  await Promise.all([
    retainAnswerImages(input.userId, input.orderId, snapshot),
    retainItemImages(input.userId, input.orderId, snapshot),
  ]);

  if (existing) {
    const { data, error } = await db
      .from("seek_answer_keys")
      .update({ title: plan.title, snapshot })
      .eq("id", existing.id)
      .select(COLUMNS)
      .single();
    if (error) return fail(error.message);
    return { data: toKey(data as Row), error: null };
  }

  // One key per order (unique index on order_id): a racing placement does nothing here and both
  // calls read the same row, so the token printed in the QR code is the one that stays.
  const { error: insertError } = await db.from("seek_answer_keys").upsert(
    {
      token: input.token ?? newAnswerKeyToken(),
      order_id: input.orderId,
      user_id: input.userId,
      title: plan.title,
      snapshot,
    },
    { onConflict: "order_id", ignoreDuplicates: true },
  );
  if (insertError) return fail(insertError.message);
  try {
    const key = await getAnswerKeyForOrder(input.orderId);
    return key ? { data: key, error: null } : fail("Could not read the answer key.");
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not read the answer key.");
  }
}

/** Order states in which the key may still follow the pages; after them it is frozen. */
const EDITABLE_ORDER_STATES = ["draft", "awaiting_payment"];

/**
 * The front page plan of a placed order, read from its frozen key instead of the live sheet
 * versions: after payment the book must print exactly what the QR code answers, whatever has
 * happened to the album since. Null while the order may still change, or when it has no key.
 */
async function frozenPlanForOrder(orderId: string): Promise<{ plan: SeekFrontPlan; token: string } | null> {
  const key = await getAnswerKeyForOrder(orderId);
  if (!key) return null;
  const { data: order, error } = await getSupabaseAdmin().from("book_orders").select("status").eq("id", orderId).maybeSingle();
  if (error) throw new Error(`Could not read the order: ${error.message}`);
  const status = (order?.status as string | undefined) ?? "draft";
  if (EDITABLE_ORDER_STATES.includes(status)) return null;

  const counts = new Map<string, number>();
  for (const page of key.snapshot.pages) {
    for (const find of page.finds) counts.set(find.itemId, (counts.get(find.itemId) ?? 0) + 1);
  }
  const items = key.snapshot.items.map((item) => ({
    itemId: item.itemId,
    name: item.name,
    count: counts.get(item.itemId) ?? 0,
    imagePath: item.imagePath,
  }));
  return {
    plan: {
      // Not needed to draw the pages; the game's difficulty belongs to the live album.
      difficulty: null,
      projectId: null,
      title: key.snapshot.title,
      items,
      frontPageCount: seekFrontPageCount(items.length),
      revisions: new Map(),
      frozen: true,
    },
    token: key.token,
  };
}

/**
 * What an order's print or PDF build needs about Seek & Find: the front page plan, and the QR
 * address when the order has (or is given) an answer key. Null when the book has no front page.
 * `orderId` null is the checkout preview: no key is made and the QR code is a placeholder.
 */
export async function prepareSeekForOrder(input: {
  userId: string;
  orderId: string | null;
  pages: readonly DigitalBookPage[];
  /** Pre-chosen token for a key that is stored after the order row exists (print-at-home books). */
  token?: string;
}): Promise<ApiResult<{ plan: SeekFrontPlan; qrUrl: string | null } | null>> {
  // A placed order prints from its frozen key, never from the live pages.
  if (input.orderId && !input.token && input.pages.some((p) => p.kind === "seek")) {
    try {
      const frozen = await frozenPlanForOrder(input.orderId);
      if (frozen) return { data: { plan: frozen.plan, qrUrl: seekAnswerKeyUrl(frozen.token) }, error: null };
    } catch (e) {
      return fail(e instanceof Error ? e.message : "Could not read the answer key.");
    }
  }

  const planned = await seekFrontItemsForPages(input.userId, input.pages);
  if (planned.error) return { data: null, error: planned.error };
  const plan = planned.data!;
  const manifestCount = input.pages.filter((p) => p.kind === "seek").length;
  // The page count was priced from the manifest, so the list on the server has to agree with it.
  if (manifestCount !== plan.frontPageCount) {
    console.warn(
      seekMismatchLogLine({
        where: "prepareSeekForOrder",
        userId: input.userId,
        orderId: input.orderId,
        sentPages: manifestCount,
        serverPages: plan.frontPageCount,
        difficulty: plan.difficulty,
        itemCount: plan.items.length,
      }),
    );
    return fail(
      "The Seek & Find list for this book has changed. Please review your book again.",
      "SEEK_PAGES_CHANGED",
    );
  }
  if (plan.frontPageCount === 0) return { data: null, error: null };
  if (!input.orderId) return { data: { plan, qrUrl: null }, error: null };

  if (input.token) return { data: { plan, qrUrl: seekAnswerKeyUrl(input.token) }, error: null };
  const key = await createOrGetAnswerKey({ orderId: input.orderId, userId: input.userId, pages: input.pages, plan });
  if (key.error) return { data: null, error: key.error };
  return { data: { plan, qrUrl: seekAnswerKeyUrl(key.data!.token) }, error: null };
}

async function setRevoked(userId: string, orderId: string, revoked: boolean): Promise<ApiResult<AnswerKey>> {
  const db = getSupabaseAdmin();
  const { data: order, error } = await db
    .from("book_orders")
    .select("id")
    .eq("id", orderId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return fail(error.message);
  if (!order) return fail("Order not found", "NOT_FOUND");
  let key: AnswerKey | null;
  try {
    key = await getAnswerKeyForOrder(orderId);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not read the answer key.");
  }
  if (!key) return fail("No answer key for this order.", "NOT_FOUND");
  if (revoked === (key.revokedAt !== null)) return { data: key, error: null };
  const { data, error: updateError } = await db
    .from("seek_answer_keys")
    .update({ revoked_at: revoked ? new Date().toISOString() : null })
    .eq("id", key.id)
    .select(COLUMNS)
    .single();
  if (updateError) return fail(updateError.message);
  return { data: toKey(data as Row), error: null };
}

/** Turn an order's public answer link off (the customer's own order only). The printed QR then shows "turned off". */
export function revokeAnswerKey(userId: string, orderId: string): Promise<ApiResult<AnswerKey>> {
  return setRevoked(userId, orderId, true);
}

/** Turn it back on. */
export function restoreAnswerKey(userId: string, orderId: string): Promise<ApiResult<AnswerKey>> {
  return setRevoked(userId, orderId, false);
}
