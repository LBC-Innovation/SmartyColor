import "server-only";
import sharp from "sharp";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { seekItemImagePath, type SeekItem, type SeekItemStatus, type SeekItemWithImage } from "@/lib/seek/types";
import { getObjectBytes, putObject, signedReadUrls } from "@/server/storage/libraryFiles";

/**
 * Seek & Find item library: read access shared by page generation, the front page and the answer
 * key. Admin writes (create, approve, retire, upload the reference image) are added below by the
 * item-library work and must keep these read functions' contracts.
 */

type Row = {
  id: string;
  slug: string;
  name: string;
  tags: string[] | null;
  status: SeekItemStatus;
  storage_path: string | null;
};

const COLUMNS = "id, slug, name, tags, status, storage_path";

function db() {
  return getSupabaseAdmin();
}

function toItem(row: Row): SeekItem {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    tags: row.tags ?? [],
    status: row.status,
    storagePath: row.storage_path,
  };
}

/** Approved items that have a reference image: the pool pages draw from. */
export async function listApprovedSeekItems(): Promise<SeekItem[]> {
  const { data, error } = await db()
    .from("seek_items")
    .select(COLUMNS)
    .eq("status", "approved")
    .not("storage_path", "is", null)
    .order("slug");
  if (error) throw new Error(`Could not load Seek & Find items: ${error.message}`);
  return (data as Row[]).map(toItem);
}

/** Items by id, in the order asked, whatever their status (a retired item stays on old pages). */
export async function getSeekItems(ids: readonly string[]): Promise<SeekItem[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  const { data, error } = await db().from("seek_items").select(COLUMNS).in("id", unique);
  if (error) throw new Error(`Could not load Seek & Find items: ${error.message}`);
  const byId = new Map((data as Row[]).map((row) => [row.id, toItem(row)]));
  return ids.map((id) => byId.get(id)).filter((item): item is SeekItem => Boolean(item));
}

/**
 * Items with their reference images loaded (PNG, base64), in the order asked. An item whose image
 * cannot be loaded throws: a page must never be made or checked with an item silently missing.
 */
export async function getSeekItemsWithImages(ids: readonly string[]): Promise<SeekItemWithImage[]> {
  return getSeekItemsWithImagesAtPaths(ids, new Map());
}

/**
 * Like getSeekItemsWithImages, but an item with an entry in `paths` is loaded from that storage
 * path (the drawing a page was made with) instead of its current one. `onlyIfNotApproved` limits
 * the overrides to items that are no longer approved (a redraw is waiting for review, or the item
 * was retired), so a remake uses the current approved drawing and falls back to the page's own
 * only when there is none. The returned item's storagePath is the path actually loaded.
 */
export async function getSeekItemsWithImagesAtPaths(
  ids: readonly string[],
  paths: ReadonlyMap<string, string | null | undefined>,
  options: { onlyIfNotApproved?: boolean } = {},
): Promise<SeekItemWithImage[]> {
  const items = await getSeekItems(ids);
  const wanted = new Set(ids);
  if (items.length !== wanted.size) throw new Error("A Seek & Find item for this page is no longer in the library.");
  return Promise.all(
    items.map(async (item) => {
      const override = paths.get(item.id);
      const useOverride = Boolean(override) && (!options.onlyIfNotApproved || item.status !== "approved");
      const storagePath = useOverride ? (override as string) : item.storagePath;
      if (!storagePath) throw new Error(`The Seek & Find item "${item.name}" has no picture.`);
      try {
        const { bytes, mime } = await getObjectBytes(storagePath);
        return { ...item, storagePath, base64: bytes.toString("base64"), mediaType: mime || "image/png" };
      } catch (error) {
        throw new Error(
          `Could not load the picture of the Seek & Find item "${item.name}": ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }),
  );
}

// ---- Admin writes ------------------------------------------------------------------------------

export type AdminSeekItemRow = SeekItem & {
  prompt: string | null;
  reviewedAt: string | null;
  updatedAt: string;
  /** Signed link to the reference image, null when there is none. */
  imageUrl: string | null;
};

type AdminRow = Row & {
  prompt: string | null;
  reviewed_at: string | null;
  updated_at: string;
};

const ADMIN_COLUMNS = `${COLUMNS}, prompt, reviewed_at, updated_at`;

const SLUG_RE = /^[a-z0-9-]{2,60}$/;

function normalizeTags(tags: readonly string[]): string[] {
  return [
    ...new Set(
      tags
        .map((tag) => tag.trim().toLowerCase().replace(/\s+/g, "-"))
        .filter((tag) => /^[a-z0-9-]{1,30}$/.test(tag)),
    ),
  ].slice(0, 12);
}

function checkName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 40) throw new Error("The name must be 2 to 40 characters.");
  return trimmed;
}

async function withPreviews(rows: AdminRow[]): Promise<AdminSeekItemRow[]> {
  const paths = rows.map((row) => row.storage_path).filter((path): path is string => Boolean(path));
  const urls = await signedReadUrls(paths);
  return rows.map((row) => ({
    ...toItem(row),
    prompt: row.prompt,
    reviewedAt: row.reviewed_at,
    updatedAt: row.updated_at,
    imageUrl: row.storage_path ? (urls.get(row.storage_path) ?? null) : null,
  }));
}

/** Every item, whatever its status, with a preview link for its image. */
export async function listAllSeekItemsForAdmin(): Promise<AdminSeekItemRow[]> {
  const { data, error } = await db().from("seek_items").select(ADMIN_COLUMNS).order("name");
  if (error) throw new Error(`Could not load Seek & Find items: ${error.message}`);
  return withPreviews(data as AdminRow[]);
}

export async function getSeekItemForAdmin(id: string): Promise<AdminSeekItemRow | null> {
  const { data, error } = await db().from("seek_items").select(ADMIN_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not load the item: ${error.message}`);
  if (!data) return null;
  return (await withPreviews([data as AdminRow]))[0];
}

/** A new draft item. Fails when the slug is taken. */
export async function createSeekItemDraft(input: {
  slug: string;
  name: string;
  tags?: readonly string[];
  prompt?: string | null;
}): Promise<SeekItem> {
  if (!SLUG_RE.test(input.slug)) throw new Error("The slug must be 2 to 60 lowercase letters, numbers or dashes.");
  const { data, error } = await db()
    .from("seek_items")
    .insert({
      slug: input.slug,
      name: checkName(input.name),
      tags: normalizeTags(input.tags ?? []),
      prompt: input.prompt?.trim() || null,
      status: "draft",
    })
    .select(COLUMNS)
    .single();
  if (error) throw new Error(`Could not create the item: ${error.message}`);
  return toItem(data as Row);
}

/** Adds the seed entries whose slug is not in the library yet, as drafts. Returns the new count. */
export async function insertMissingSeekItems(
  entries: readonly { slug: string; name: string; tags: readonly string[]; prompt?: string }[],
): Promise<{ added: number; existing: number }> {
  const { data, error } = await db().from("seek_items").select("slug");
  if (error) throw new Error(`Could not load Seek & Find items: ${error.message}`);
  const have = new Set((data as { slug: string }[]).map((row) => row.slug));
  const fresh = entries.filter((entry) => !have.has(entry.slug));
  if (fresh.length > 0) {
    const { error: insertError } = await db()
      .from("seek_items")
      .upsert(
        fresh.map((entry) => ({
          slug: entry.slug,
          name: entry.name,
          tags: normalizeTags(entry.tags),
          prompt: entry.prompt?.trim() || null,
          status: "draft",
        })),
        { onConflict: "slug", ignoreDuplicates: true },
      );
    if (insertError) throw new Error(`Could not add the seed items: ${insertError.message}`);
  }
  return { added: fresh.length, existing: entries.length - fresh.length };
}

/** Rename or retag an item. */
export async function updateSeekItem(
  id: string,
  patch: { name?: string; tags?: readonly string[] },
): Promise<SeekItem> {
  const update: Record<string, unknown> = {};
  if (patch.name !== undefined) update.name = checkName(patch.name);
  if (patch.tags !== undefined) update.tags = normalizeTags(patch.tags);
  if (Object.keys(update).length === 0) throw new Error("Nothing to change.");
  const { data, error } = await db().from("seek_items").update(update).eq("id", id).select(COLUMNS).maybeSingle();
  if (error) throw new Error(`Could not update the item: ${error.message}`);
  if (!data) throw new Error("Item not found.");
  return toItem(data as Row);
}

/** Most items one bulk approval takes. */
export const SEEK_BULK_APPROVE_MAX = 200;

/**
 * Approves many items at once, in one statement. Only items with a drawing that aren't approved
 * yet are changed; the rest (no drawing, already approved, unknown id) are skipped.
 */
export async function approveSeekItems(
  ids: readonly string[],
  adminId: string,
): Promise<{ approved: string[]; skipped: number }> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return { approved: [], skipped: 0 };
  if (unique.length > SEEK_BULK_APPROVE_MAX) throw new Error(`Approve at most ${SEEK_BULK_APPROVE_MAX} items at a time.`);
  const { data, error } = await db()
    .from("seek_items")
    .update({ status: "approved", reviewed_by: adminId, reviewed_at: new Date().toISOString() })
    .in("id", unique)
    .neq("status", "approved")
    .not("storage_path", "is", null)
    .select("id");
  if (error) throw new Error(`Could not approve the items: ${error.message}`);
  const approved = (data as { id: string }[]).map((row) => row.id);
  return { approved, skipped: unique.length - approved.length };
}

/** Approve, retire or send back to draft. Approving needs a reference image and records who and when. */
export async function setSeekItemStatus(id: string, status: SeekItemStatus, adminId: string): Promise<SeekItem> {
  const { data: current, error: readError } = await db()
    .from("seek_items")
    .select(COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (readError) throw new Error(`Could not load the item: ${readError.message}`);
  if (!current) throw new Error("Item not found.");
  if (status === "approved" && !(current as Row).storage_path) {
    throw new Error("Draw a reference image before approving this item.");
  }
  const update: Record<string, unknown> = { status };
  if (status === "approved") {
    update.reviewed_by = adminId;
    update.reviewed_at = new Date().toISOString();
  }
  const { data, error } = await db().from("seek_items").update(update).eq("id", id).select(COLUMNS).single();
  if (error) throw new Error(`Could not update the item: ${error.message}`);
  return toItem(data as Row);
}

/** Square 1024 grayscale PNG: flattened on white, trimmed to the drawing, centered with padding. */
export async function normalizeSeekReferencePng(png: Buffer): Promise<Buffer> {
  const size = 1024;
  const padding = 96;
  const flat = await sharp(png).flatten({ background: "#ffffff" }).grayscale().png().toBuffer();
  let trimmed = flat;
  try {
    trimmed = await sharp(flat).trim({ background: "#ffffff", threshold: 40 }).png().toBuffer();
  } catch {
    // A blank image has nothing to trim; keep it as is.
  }
  const inner = size - padding * 2;
  const fitted = await sharp(trimmed)
    .resize(inner, inner, { fit: "inside", background: "#ffffff" })
    .png()
    .toBuffer();
  return sharp({ create: { width: size, height: size, channels: 3, background: "#ffffff" } })
    .composite([{ input: fitted, gravity: "centre" }])
    .grayscale()
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/**
 * Stores an item's reference image (any PNG bytes; normalized first) and points the item at it.
 * Every drawing gets its own path and the earlier files are kept, so pages, front pages and answer
 * keys made with an earlier drawing still show it. A redraw of an approved item goes back to
 * draft in the same update that points at the new picture: unreviewed art is never served.
 */
export async function storeSeekItemImage(id: string, png: Buffer, adminId: string | null): Promise<SeekItem> {
  const normalized = await normalizeSeekReferencePng(png);
  const path = seekItemImagePath(id, Date.now());
  await putObject(path, normalized, "image/png", { actorId: adminId, source: "generated" });
  // An approved item is demoted together with the new path; others only get the path. Each update
  // is guarded on the status it assumed, so an approval landing in between cannot slip new art through.
  for (let attempt = 0; attempt < 2; attempt++) {
    const demote = await db()
      .from("seek_items")
      .update({ storage_path: path, status: "draft" })
      .eq("id", id)
      .eq("status", "approved")
      .select(COLUMNS);
    if (demote.error) throw new Error(`Could not save the image: ${demote.error.message}`);
    if (demote.data && demote.data.length > 0) return toItem(demote.data[0] as Row);
    const keep = await db()
      .from("seek_items")
      .update({ storage_path: path })
      .eq("id", id)
      .neq("status", "approved")
      .select(COLUMNS);
    if (keep.error) throw new Error(`Could not save the image: ${keep.error.message}`);
    if (keep.data && keep.data.length > 0) return toItem(keep.data[0] as Row);
  }
  throw new Error("Item not found.");
}

/** A signed link to an item's reference image, or null when it has none. */
export async function seekItemPreviewUrl(storagePath: string | null): Promise<string | null> {
  if (!storagePath) return null;
  return (await signedReadUrls([storagePath])).get(storagePath) ?? null;
}
