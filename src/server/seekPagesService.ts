import "server-only";
import { chooseSeekItemsForPage } from "@/lib/seek/assign";
import { sanitizeDesignTheme } from "@/lib/designTheme";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { isSeekDifficulty, SEEK_PAGE_RULES, type SeekCheck, type SeekDifficulty } from "@/lib/seek/types";
import { listApprovedSeekItems } from "@/server/seekItemsService";

/**
 * Seek & Find on the page-making side: which items a photo's page carries, and what the vision
 * check found on a version. Reads and writes the seek columns of library_projects, library_photos
 * and library_sheet_revisions directly (the library service does not own them).
 */

function db() {
  return getSupabaseAdmin();
}

export type AlbumSeek = {
  difficulty: SeekDifficulty | null;
  title: string | null;
  lockedAt: string | null;
};

/** The album's game settings; difficulty is null when it is not a game book (or the columns are not there yet). Throws on any other database error. */
export async function getAlbumSeek(projectId: string): Promise<AlbumSeek> {
  const { data, error } = await db()
    .from("library_projects")
    .select("seek_difficulty, seek_title, seek_locked_at")
    .eq("id", projectId)
    .maybeSingle();
  if (error) {
    // Only a database without the migration (no such column) means "not a game book". Any other
    // failure must stop the request: a seek album must never quietly be drawn as a normal one.
    if (error.code === "42703" || /column .* does not exist/i.test(error.message)) {
      return { difficulty: null, title: null, lockedAt: null };
    }
    throw new Error(`Could not read the book's Seek & Find settings: ${error.message}`);
  }
  if (!data) return { difficulty: null, title: null, lockedAt: null };
  return {
    difficulty: isSeekDifficulty(data.seek_difficulty) ? data.seek_difficulty : null,
    title: (data.seek_title as string | null) ?? null,
    lockedAt: (data.seek_locked_at as string | null) ?? null,
  };
}

/**
 * Parallel pages of one album are assigned one at a time so they do not pick the same items. This
 * is per server instance only: requests landing on two instances at once can still pick the same
 * items for two pages. That is accepted (best effort); the result is a repeated item, not a
 * broken page.
 */
const queues = new Map<string, Promise<unknown>>();

function inQueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).catch(() => undefined).then(task);
  const tail = run.catch(() => undefined);
  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

/** The page-making route could not offer the game yet: no approved items. Answered with a 503 before any work or charge. */
export class SeekNotReadyError extends Error {
  constructor() {
    super("Seek & Find isn't ready yet. Please try again later.");
    this.name = "SeekNotReadyError";
  }
}

/**
 * Stamp the album's lock when its first page has been stored (the game can only be chosen before
 * that). Only sets it when null, so the first page's time stays. Called after the version is
 * saved, so a failed first page leaves the book unlocked.
 */
export async function lockAlbumSeek(projectId: string): Promise<void> {
  const { error } = await db()
    .from("library_projects")
    .update({ seek_locked_at: new Date().toISOString() })
    .eq("id", projectId)
    .is("seek_locked_at", null);
  if (error) throw new Error(`Could not lock the book's difficulty: ${error.message}`);
}

/**
 * The items hidden on a photo's page.
 *
 * - Already decided (library_photos.seek_assigned_at set): returned as is. It is stored on the
 *   photo, so remakes, touch-ups and orientation changes keep the same items, and a challenging
 *   page that was deliberately given none stays empty.
 * - Otherwise, for an album with a difficulty, items are chosen from the approved pool using the
 *   album's other decided pages (used counts, how many were empty or crowded) and saved to
 *   library_photos.seek_item_ids together with seek_assigned_at. Nothing is saved, and
 *   SeekNotReadyError is thrown, when the pool cannot supply the page's items (no approved items):
 *   an easy or medium page is never made without items, and a challenging page is only empty when
 *   that was chosen. The album lock is set by the route once the page is stored.
 */
export async function ensurePhotoSeekItems(
  userId: string,
  photo: { id: string; projectId: string },
): Promise<string[]> {
  void userId;
  const album = await getAlbumSeek(photo.projectId);
  if (!album.difficulty) return [];
  const difficulty = album.difficulty;

  return inQueue(photo.projectId, async () => {
    const own = await readOwnAssignment(photo.id);
    if (own.assignedAt) return own.items;

    const [pool, others, design] = await Promise.all([
      listApprovedSeekItems(),
      readOtherPages(photo.projectId, photo.id),
      db().from("library_projects").select("design_theme").eq("id", photo.projectId).maybeSingle(),
    ]);
    if (pool.length === 0) throw new SeekNotReadyError();
    const themeText = sanitizeDesignTheme((design.data?.design_theme as string | null | undefined) ?? null);

    const usedCounts = new Map<string, number>();
    let empty = 0;
    let big = 0;
    let decidedPages = 0;
    for (const page of others) {
      for (const id of page.items) usedCounts.set(id, (usedCounts.get(id) ?? 0) + 1);
      if (!page.decided) continue;
      decidedPages += 1;
      if (page.items.length === 0) empty += 1;
      if (page.items.length >= 4) big += 1;
    }

    let chosen = chooseSeekItemsForPage({
      difficulty,
      pool,
      usedCounts,
      pagesSoFar: decidedPages,
      emptyPagesSoFar: empty,
      bigPagesSoFar: big,
      themeText,
    });
    if (chosen.length === 0 && difficulty !== "challenging") throw new SeekNotReadyError();

    // No page may hold every item of the book (its list would then say nothing): when this page
    // would, and the album already has pages with items, leave out the item shown most elsewhere.
    const bookItems = new Set([...usedCounts.keys(), ...chosen]);
    const floor = Math.max(SEEK_PAGE_RULES[difficulty].min, 1);
    if (
      usedCounts.size > 0 &&
      bookItems.size >= 2 &&
      chosen.length > floor &&
      chosen.length === bookItems.size
    ) {
      const mostUsed = [...chosen].sort((a, b) => (usedCounts.get(b) ?? 0) - (usedCounts.get(a) ?? 0))[0];
      chosen = chosen.filter((id) => id !== mostUsed);
    }

    // Compare-and-set: only decides a photo that is still undecided, so two requests for the same
    // photo cannot both assign; the loser reads what the winner saved. An empty list is saved too
    // (assigned_at marks it as a decision, so a remake does not roll again).
    const { data, error } = await db()
      .from("library_photos")
      .update({ seek_item_ids: chosen, seek_assigned_at: new Date().toISOString() })
      .eq("id", photo.id)
      .is("seek_assigned_at", null)
      .select("seek_item_ids");
    if (error) throw new Error(`Could not save the page's Seek & Find items: ${error.message}`);
    if (!data || data.length === 0) return (await readOwnAssignment(photo.id)).items;
    return chosen;
  });
}

async function readOwnAssignment(photoId: string): Promise<{ items: string[]; assignedAt: string | null }> {
  const { data, error } = await db()
    .from("library_photos")
    .select("seek_item_ids, seek_assigned_at")
    .eq("id", photoId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the page's Seek & Find items: ${error.message}`);
  return {
    items: ((data?.seek_item_ids as string[] | null) ?? []).filter(Boolean),
    assignedAt: (data?.seek_assigned_at as string | null) ?? null,
  };
}

/** The album's other pages: their items, and whether the page's items were decided (even if none). */
async function readOtherPages(
  projectId: string,
  photoId: string,
): Promise<{ items: string[]; decided: boolean }[]> {
  const { data, error } = await db()
    .from("library_photos")
    .select("id, seek_item_ids, seek_assigned_at")
    .eq("project_id", projectId)
    .neq("id", photoId);
  if (error) throw new Error(`Could not read the album's pages: ${error.message}`);
  const rows = (data ?? []) as { id: string; seek_item_ids: string[] | null; seek_assigned_at: string | null }[];
  return rows.map((row) => ({
    items: (row.seek_item_ids ?? []).filter(Boolean),
    decided: row.seek_assigned_at !== null,
  }));
}

/** A version's saved vision check, or null when it has none. */
export async function readRevisionSeekCheck(revisionId: string): Promise<SeekCheck | null> {
  const { data, error } = await db()
    .from("library_sheet_revisions")
    .select("seek_check")
    .eq("id", revisionId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the page's Seek & Find check: ${error.message}`);
  return Array.isArray(data?.seek_check) ? (data.seek_check as SeekCheck) : null;
}

/** The newest saved vision check among a photo's versions, or null. */
export async function readLatestPhotoSeekCheck(photoId: string): Promise<SeekCheck | null> {
  const { data, error } = await db()
    .from("library_sheet_revisions")
    .select("seek_check")
    .eq("photo_id", photoId)
    .not("seek_check", "is", null)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`Could not read the page's Seek & Find check: ${error.message}`);
  const check = data?.[0]?.seek_check;
  return Array.isArray(check) ? (check as SeekCheck) : null;
}

/** Save what the vision check found on a version later. The route now saves it in the version's own insert; this is only a fallback. */
export async function saveRevisionSeekCheck(revisionId: string, check: SeekCheck): Promise<void> {
  const { error } = await db().from("library_sheet_revisions").update({ seek_check: check }).eq("id", revisionId);
  if (error) throw new Error(`Could not save the page's Seek & Find check: ${error.message}`);
}
