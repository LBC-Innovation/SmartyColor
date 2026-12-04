import "server-only";
import { splitBase64DataUrl } from "@/lib/photo/dataUrlBlob";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import type { ApiResult } from "@/lib/api/types";
import type { GeneratedSheet } from "@/lib/session/types";
import type { PrintPrefs } from "@/lib/print/settings";
import { defaultPrintPrefs } from "@/lib/print/settings";
import {
  type LibraryPhoto,
  type LibraryProjectRole,
  type LibraryPhotoPatch,
  type LibraryProject,
  type LibraryProjectPatch,
  type LibraryRevision,
  type RegisterPhotoInput,
  type SignedUpload,
} from "@/lib/library/types";
import {
  createSignedUpload,
  getObjectBytes,
  libraryPaths,
  objectSize,
  putObject,
  removeObjects,
  removePrefix,
  signedReadUrls,
} from "@/server/storage/libraryFiles";
import { scheduleImageCopies, scheduleThumbnails, type ImageCopyKind } from "@/server/storage/libraryThumbs";
import { copyPhoto, revisionsByPhoto } from "@/server/photoCopy";
import { quoted, recordActivity } from "@/server/activityService";
import { failSignedUpload, finishSignedUpload, startSignedUpload } from "@/server/storage/fileAudit";
import { claimPendingShares, photoAccess, projectAccess, type ProjectAccess } from "@/server/libraryAccess";
import { mirrorImageBytes } from "@/lib/photo/mirrorImageServer";
import { mirrorPhotoCrop, type PhotoCropRect } from "@/lib/v2/storybookTypes";
import { isSeekDifficulty, type SeekCheck } from "@/lib/seek/types";
import { parseWordSearchRevision, parseWordSearchSettings } from "@/lib/wordSearch/types";
import { checkWordSearchSettings } from "@/server/wordSearchService";
import { checkDesignTheme, sanitizeDesignTheme } from "@/lib/designTheme";
import { deleteCartsForAlbum } from "@/server/cartsService";

type Row = Record<string, unknown>;
const err = (message: string, code?: string): ApiResult<never> => ({ data: null, error: { message, ...(code ? { code } : {}) } });
const NOT_FOUND = err("Not found", "NOT_FOUND");

function db() {
  return getSupabaseAdmin();
}

/** Access lookups throw on database errors; fold those into the ApiResult shape. */
async function accessFor(userId: string, projectId: string): Promise<ApiResult<ProjectAccess>> {
  try {
    const access = await projectAccess(userId, projectId);
    return access ? { data: access, error: null } : NOT_FOUND;
  } catch (e) {
    return err(e instanceof Error ? e.message : "Could not check album access");
  }
}

async function photoContext(
  userId: string,
  photoId: string,
): Promise<ApiResult<{ row: Row; access: ProjectAccess }>> {
  try {
    const found = await photoAccess(userId, photoId);
    return found ? { data: found, error: null } : NOT_FOUND;
  } catch (e) {
    return err(e instanceof Error ? e.message : "Could not check album access");
  }
}

/** Who is looking: decides per-photo permissions in the wire shape. */
type Viewer = { userId: string; role: LibraryProjectRole };

// ---------------------------------------------------------------- projects

type ProjectExtras = {
  role?: LibraryProjectRole;
  ownerName?: string | null;
  sharedCount?: number;
  /** Contributor's own view state, which replaces the owner's. */
  share?: Row | null;
  previewUrls?: string[];
};

function projectFromRow(row: Row, photoCount: number, extras: ProjectExtras = {}): LibraryProject {
  const base = baseProjectFromRow(row, photoCount);
  const share = extras.share;
  return {
    ...base,
    ...(share
      ? {
          selectedPhotoId: (share.selected_photo_id as string | null) ?? null,
          studioLayout: (share.studio_layout as string | null) ?? "both",
        }
      : {}),
    role: extras.role ?? "owner",
    ownerName: extras.ownerName ?? null,
    sharedCount: extras.sharedCount ?? 0,
    ...(extras.previewUrls ? { previewUrls: extras.previewUrls } : {}),
  };
}

/** Photos shown in an album's collage on the home page. */
const ALBUM_PREVIEW_COUNT = 4;

/**
 * The first few photo thumbnails of each album, in album order. Best effort: a thumbnail that
 * isn't made yet is skipped (and queued), and a signing failure only leaves the collages empty.
 */
async function albumPreviews(photoRows: Row[]): Promise<Map<string, string[]>> {
  const picked = new Map<string, string[]>();
  for (const row of photoRows) {
    const pid = row.project_id as string;
    const path = row.storage_path as string | null;
    if (!path) continue;
    const list = picked.get(pid) ?? [];
    // A few spares, so a missing thumbnail doesn't leave a gap.
    if (list.length < ALBUM_PREVIEW_COUNT + 2) list.push(path);
    picked.set(pid, list);
  }
  const paths = [...picked.values()].flat();
  const out = new Map<string, string[]>();
  if (paths.length === 0) return out;
  let signed: Map<string, string>;
  try {
    signed = await signedReadUrls(paths.map(libraryPaths.thumb));
  } catch {
    return out;
  }
  const missing: string[] = [];
  for (const [pid, list] of picked) {
    const urls: string[] = [];
    for (const path of list) {
      const url = signed.get(libraryPaths.thumb(path));
      if (!url) missing.push(path);
      else if (urls.length < ALBUM_PREVIEW_COUNT) urls.push(url);
    }
    out.set(pid, urls);
  }
  if (missing.length > 0) scheduleThumbnails(missing);
  return out;
}

export const SEEK_LOCKED_CODE = "SEEK_LOCKED";
const SEEK_TITLE_MAX_CHARS = 60;

/** Clean a typed Seek & Find title: null when empty, false when too long. */
function sanitizeSeekTitle(raw: unknown): string | null | false {
  if (typeof raw !== "string") return null;
  if (raw.trim().length > SEEK_TITLE_MAX_CHARS) return false;
  const cleaned = sanitizeDesignTheme(raw);
  return cleaned ? cleaned.slice(0, SEEK_TITLE_MAX_CHARS) : null;
}

function baseProjectFromRow(row: Row, photoCount: number): Omit<LibraryProject, "role" | "ownerName" | "sharedCount"> {
  return {
    id: row.id as string,
    name: row.name as string,
    photoCount,
    selectedPhotoId: (row.selected_photo_id as string | null) ?? null,
    studioLayout: (row.studio_layout as string) ?? "both",
    tripNarrative: (row.trip_narrative as string) ?? "",
    familyContext: (row.family_context as string) ?? "",
    generatedStory: row.generated_story ?? null,
    printArtMode: (row.print_art_mode as string | null) ?? null,
    storyPhase: (row.story_phase as string | null) ?? null,
    designTheme: (row.design_theme as string | null) ?? null,
    seek: {
      difficulty: isSeekDifficulty(row.seek_difficulty) ? row.seek_difficulty : null,
      title: (row.seek_title as string | null) ?? null,
      locked: Boolean(row.seek_locked_at),
    },
    wordSearch: parseWordSearchSettings(row.word_search),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export async function listProjects(
  userId: string,
  /** Pass the caller's address to pick up albums shared with it before they had an account. */
  claim?: { email: string; emailVerified: boolean },
  /** Also sign a few photo thumbnails per album, for the home page's album collages. */
  options: { previews?: boolean } = {},
): Promise<ApiResult<LibraryProject[]>> {
  // Each step below runs its independent queries together; only real dependencies wait.
  const claiming = claim?.emailVerified && claim.email ? claimPendingShares(userId, claim.email) : null;
  const ownedQuery = Promise.resolve(
    db().from("library_projects").select("*").eq("user_id", userId).order("created_at", { ascending: true }),
  );
  // Memberships must be read after the claim, which may have just activated some.
  const membershipsQuery = (claiming ?? Promise.resolve()).then(() =>
    db()
      .from("library_project_shares")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "active")
      .order("accepted_at", { ascending: true }),
  );
  const [{ data: owned, error }, { data: memberships, error: mErr }] = await Promise.all([
    ownedQuery,
    membershipsQuery,
  ]);
  if (error) return err(error.message);
  if (mErr) return err(mErr.message);

  const shareByProject = new Map<string, Row>();
  for (const m of memberships ?? []) shareByProject.set(m.project_id as string, m);

  const ownedIds = (owned ?? []).map((r) => r.id as string);
  const sharedIds = [...shareByProject.keys()];
  const ids = [...ownedIds, ...sharedIds];

  const [sharedRes, photosRes, invitesRes] = await Promise.all([
    sharedIds.length > 0 ? db().from("library_projects").select("*").in("id", sharedIds) : null,
    ids.length > 0
      ? db()
          .from("library_photos")
          .select("project_id, storage_path")
          .in("project_id", ids)
          .order("position", { ascending: true })
      : null,
    ownedIds.length > 0
      ? db().from("library_project_shares").select("project_id").in("project_id", ownedIds)
      : null,
  ]);
  if (sharedRes?.error) return err(sharedRes.error.message);
  if (photosRes?.error) return err(photosRes.error.message);
  if (invitesRes?.error) return err(invitesRes.error.message);

  let shared: Row[] = [];
  if (sharedRes) {
    const byId = new Map((sharedRes.data ?? []).map((r) => [r.id as string, r as Row]));
    // Keep the order in which the albums were joined; skip any the caller owns.
    shared = sharedIds
      .map((id) => byId.get(id))
      .filter((r): r is Row => Boolean(r) && r!.user_id !== userId);
  }

  const counts = new Map<string, number>();
  for (const p of photosRes?.data ?? []) {
    const pid = p.project_id as string;
    counts.set(pid, (counts.get(pid) ?? 0) + 1);
  }
  const sharedCounts = new Map<string, number>();
  for (const i of invitesRes?.data ?? []) {
    const pid = i.project_id as string;
    sharedCounts.set(pid, (sharedCounts.get(pid) ?? 0) + 1);
  }
  const previews = options.previews ? await albumPreviews((photosRes?.data ?? []) as Row[]) : null;
  const ownerNames = new Map<string, string>();
  if (shared.length > 0) {
    const ownerIds = [...new Set(shared.map((r) => r.user_id as string))];
    const { data: profiles } = await db().from("profiles").select("id, display_name").in("id", ownerIds);
    for (const p of profiles ?? []) {
      if (p.display_name) ownerNames.set(p.id as string, p.display_name as string);
    }
  }

  return {
    data: [
      ...(owned ?? []).map((r) =>
        projectFromRow(r, counts.get(r.id as string) ?? 0, {
          sharedCount: sharedCounts.get(r.id as string) ?? 0,
          previewUrls: previews?.get(r.id as string),
        }),
      ),
      ...shared.map((r) =>
        projectFromRow(r, counts.get(r.id as string) ?? 0, {
          role: "contributor",
          ownerName: ownerNames.get(r.user_id as string) ?? null,
          share: shareByProject.get(r.id as string) ?? null,
          previewUrls: previews?.get(r.id as string),
        }),
      ),
    ],
    error: null,
  };
}

export async function createProject(userId: string, name: string): Promise<ApiResult<LibraryProject>> {
  const { data, error } = await db()
    .from("library_projects")
    .insert({ user_id: userId, name: name.trim() || "Untitled album" })
    .select("*")
    .single();
  if (error) return err(error.message);
  await recordActivity({
    userId,
    category: "albums",
    type: "album_created",
    description: `Created album ${quoted(data.name as string, "Untitled album")}`,
    referenceType: "library_project",
    referenceId: data.id as string,
  });
  return { data: projectFromRow(data, 0), error: null };
}

/** The album's design theme for drawing a new page; null when there is none. Server-side only. */
export async function getAlbumDesignTheme(projectId: string): Promise<string | null> {
  const { data, error } = await db()
    .from("library_projects")
    .select("design_theme")
    .eq("id", projectId)
    .maybeSingle();
  if (error || !data) return null;
  return sanitizeDesignTheme(data.design_theme);
}

/** True when any photo of the album already has a coloring page (a sheet version). */
async function albumHasSheets(projectId: string): Promise<boolean> {
  const { data: photos, error } = await db().from("library_photos").select("id").eq("project_id", projectId);
  if (error) throw new Error(error.message);
  const ids = (photos ?? []).map((row) => row.id as string);
  if (ids.length === 0) return false;
  const { data, error: revisionError } = await db()
    .from("library_sheet_revisions")
    .select("id")
    .in("photo_id", ids)
    .or("kind.is.null,kind.neq.photo")
    .limit(1);
  if (revisionError) throw new Error(revisionError.message);
  return (data?.length ?? 0) > 0;
}

export async function updateProject(
  userId: string,
  projectId: string,
  patch: LibraryProjectPatch,
): Promise<ApiResult<LibraryProject>> {
  const found = await accessFor(userId, projectId);
  if (found.error) return found;
  const access = found.data!;
  if (access.role === "contributor") return updateContributorView(access, patch);

  const update: Row = {};
  let requireUnlocked = false;
  if (patch.seekDifficulty !== undefined) {
    if (patch.seekDifficulty !== null && !isSeekDifficulty(patch.seekDifficulty)) {
      return err("That isn't a Seek & Find difficulty.", "INVALID_INPUT");
    }
    const { data: current, error: curErr } = await db()
      .from("library_projects")
      .select("seek_difficulty, seek_locked_at")
      .eq("id", projectId)
      .eq("user_id", userId)
      .maybeSingle();
    if (curErr) return err(curErr.message);
    if (!current) return NOT_FOUND;
    const currentDifficulty = (current.seek_difficulty ?? null) as string | null;
    // Turning the game off is always allowed, even once pages exist: pages already drawn keep their
    // hidden items until the owner redraws them, and the front page is no longer added to the book.
    // It cannot be turned back on (the rule below refuses a game for a book that has pages).
    const turningOff = patch.seekDifficulty === null && currentDifficulty !== null;
    if (currentDifficulty !== patch.seekDifficulty && !turningOff) {
      if (current.seek_locked_at) {
        return err("The difficulty is set once your first page is made.", SEEK_LOCKED_CODE);
      }
      // The update below only goes through while the album is still unlocked (checked in the same
      // statement), so a page being generated at this moment cannot be overtaken.
      requireUnlocked = true;
      // The game cannot be turned on for a book that already has pages, locked or not.
      if (currentDifficulty === null && (await albumHasSheets(projectId))) {
        return err("The difficulty is set once your first page is made.", SEEK_LOCKED_CODE);
      }
      // The first page is being drawn right now: its items were picked for the current difficulty,
      // and the lock lands only once it is stored.
      const { count: assigned, error: assignedErr } = await db()
        .from("library_photos")
        .select("id", { count: "exact", head: true })
        .eq("project_id", projectId)
        .not("seek_assigned_at", "is", null);
      if (assignedErr) return err(assignedErr.message);
      if ((assigned ?? 0) > 0) {
        return err("The difficulty is set once your first page is made.", SEEK_LOCKED_CODE);
      }
    }
    update.seek_difficulty = patch.seekDifficulty;
  }
  if (patch.seekTitle !== undefined) {
    const title = sanitizeSeekTitle(patch.seekTitle);
    if (title === false) return err("Please keep the title under 60 characters.", "INVALID_INPUT");
    update.seek_title = title;
  }
  if (patch.wordSearch !== undefined) {
    // Without its own word theme, a word search uses the album's design theme, so one must exist
    // (the one being saved in this same patch, or the one already stored).
    let designTheme: string | null = null;
    if (patch.designTheme !== undefined) {
      designTheme = typeof patch.designTheme === "string" ? patch.designTheme : null;
    } else {
      const { data: current, error: curErr } = await db()
        .from("library_projects")
        .select("design_theme")
        .eq("id", projectId)
        .eq("user_id", userId)
        .maybeSingle();
      if (curErr) return err(curErr.message);
      if (!current) return NOT_FOUND;
      designTheme = (current.design_theme as string | null) ?? null;
    }
    const checked = checkWordSearchSettings(patch.wordSearch, designTheme);
    if (checked.error) return err(checked.error.message, checked.error.code === "WORD_THEME_REQUIRED" ? "INVALID_INPUT" : checked.error.code);
    update.word_search = checked.data;
  }
  if (patch.name !== undefined) update.name = patch.name.trim() || "Untitled album";
  if (patch.selectedPhotoId !== undefined) update.selected_photo_id = patch.selectedPhotoId;
  if (patch.studioLayout !== undefined) update.studio_layout = patch.studioLayout;
  if (patch.tripNarrative !== undefined) update.trip_narrative = patch.tripNarrative;
  if (patch.familyContext !== undefined) update.family_context = patch.familyContext;
  if (patch.generatedStory !== undefined) update.generated_story = patch.generatedStory;
  if (patch.printArtMode !== undefined) update.print_art_mode = patch.printArtMode;
  if (patch.storyPhase !== undefined) update.story_phase = patch.storyPhase;
  if (patch.designTheme !== undefined) {
    const checked = checkDesignTheme(patch.designTheme);
    if (checked.error) return checked;
    update.design_theme = checked.data;
  }

  let updateQuery = db().from("library_projects").update(update).eq("id", projectId).eq("user_id", userId);
  if (requireUnlocked) updateQuery = updateQuery.is("seek_locked_at", null);
  const { data, error } = await updateQuery.select("*").maybeSingle();
  if (error) return err(error.message);
  if (!data) {
    // The project was checked above, so no row here means the album got locked in the meantime.
    return requireUnlocked
      ? err("The difficulty is set once your first page is made.", SEEK_LOCKED_CODE)
      : NOT_FOUND;
  }
  const [{ count }, { count: sharedCount }] = await Promise.all([
    db().from("library_photos").select("id", { count: "exact", head: true }).eq("project_id", projectId),
    db().from("library_project_shares").select("id", { count: "exact", head: true }).eq("project_id", projectId),
  ]);
  return { data: projectFromRow(data, count ?? 0, { sharedCount: sharedCount ?? 0 }), error: null };
}

/**
 * Contributors keep their own selection and layout on their share row; the
 * album's name and story belong to its owner and are left alone.
 */
async function updateContributorView(
  access: ProjectAccess,
  patch: LibraryProjectPatch,
): Promise<ApiResult<LibraryProject>> {
  const update: Row = {};
  if (patch.selectedPhotoId !== undefined) update.selected_photo_id = patch.selectedPhotoId;
  if (patch.studioLayout !== undefined) update.studio_layout = patch.studioLayout;

  let share = access.share!;
  if (Object.keys(update).length > 0) {
    const { data, error } = await db()
      .from("library_project_shares")
      .update(update)
      .eq("id", share.id as string)
      .select("*")
      .maybeSingle();
    if (error) return err(error.message);
    if (!data) return NOT_FOUND;
    share = data;
  }
  const projectId = access.project.id as string;
  const { count } = await db()
    .from("library_photos")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId);
  const { data: owner } = await db()
    .from("profiles")
    .select("display_name")
    .eq("id", access.ownerId)
    .maybeSingle();
  return {
    data: projectFromRow(access.project, count ?? 0, {
      role: "contributor",
      ownerName: (owner?.display_name as string | null) ?? null,
      share,
    }),
    error: null,
  };
}

/** Deletes the project row (cascades photos/revisions/shares) and every file under it. Owner only. */
export async function deleteProject(userId: string, projectId: string): Promise<ApiResult<{ id: string }>> {
  // A paid book package lives on its album. A plain delete would strand what the customer paid for
  // (project_id goes null), so it is refused; the app cancels the package first, which refunds its
  // unused value to the wallet and voids it (POST /api/library/projects/[id]/package-refund).
  const { data: pkg, error: pkgError } = await db()
    .from("purchase_codes")
    .select("id")
    .eq("project_id", projectId)
    .eq("source", "package")
    .eq("status", "active")
    .is("book_order_id", null)
    .maybeSingle();
  if (pkgError) return err(pkgError.message);
  if (pkg) {
    return err(
      "This album holds your book package. Cancel the package to get its unused value back, then the album can be deleted.",
      "PACKAGE_ALBUM",
    );
  }
  const { count: photoCount } = await db()
    .from("library_photos")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId);
  const { data, error } = await db()
    .from("library_projects")
    .delete()
    .eq("id", projectId)
    .eq("user_id", userId)
    .select("id, name")
    .maybeSingle();
  if (error) return err(error.message);
  if (!data) return NOT_FOUND;
  // Books started from this album (by the owner or a contributor) can't be finished any more.
  await deleteCartsForAlbum(projectId);
  const photos = photoCount ?? 0;
  await recordActivity({
    userId,
    category: "albums",
    type: "album_deleted",
    description:
      `Deleted album ${quoted(data.name as string, "Untitled album")}` +
      (photos > 0 ? ` and its ${photos} ${photos === 1 ? "photo" : "photos"}` : ""),
    referenceType: "library_project",
    referenceId: projectId,
    metadata: { photoCount: photos },
  });
  try {
    await removePrefix(libraryPaths.project(userId, projectId), {
      actorId: userId,
      source: "album_delete",
      photoCount: photos,
    });
  } catch (e) {
    // Row is gone; orphaned files are harmless and can be swept later.
    console.error(JSON.stringify({ level: "warn", message: "library: file cleanup failed", projectId, error: String(e) }));
  }
  return { data: { id: projectId }, error: null };
}

// ------------------------------------------------------------------ photos

function revisionFromRow(row: Row, url: string): LibraryRevision {
  return {
    id: row.id as string,
    storagePath: row.storage_path as string,
    mimeType: row.mime_type as string,
    title: (row.title as string) ?? "",
    kind: row.kind === "photo" ? "photo" : "sheet",
    orientation: (row.orientation as string | null) ?? null,
    sourceRevisionId: (row.source_revision_id as string | null) ?? null,
    seekCheck: Array.isArray(row.seek_check) ? (row.seek_check as SeekCheck) : null,
    wordSearch: parseWordSearchRevision(row.word_search),
    createdAt: row.created_at as string,
    url,
  };
}

/** What sets a version apart from a plain sheet of the uploaded photo. */
export type RevisionMeta = Partial<Pick<LibraryRevision, "kind" | "orientation" | "sourceRevisionId" | "seekCheck" | "wordSearch">>;

function revisionMetaColumns(meta: RevisionMeta | undefined): Row {
  return {
    ...(meta?.kind ? { kind: meta.kind } : {}),
    ...(meta?.orientation ? { orientation: meta.orientation } : {}),
    ...(meta?.sourceRevisionId ? { source_revision_id: meta.sourceRevisionId } : {}),
    // Saved in the same insert as the version, so the response that carries it has the check ([] for a page with no items).
    ...(meta?.seekCheck ? { seek_check: meta.seekCheck } : {}),
    ...(meta?.wordSearch ? { word_search: meta.wordSearch } : {}),
  };
}

function photoFromRow(row: Row, revisions: LibraryRevision[], url: string, viewer: Viewer): LibraryPhoto {
  return {
    id: row.id as string,
    projectId: row.project_id as string,
    position: row.position as number,
    storagePath: row.storage_path as string,
    mimeType: row.mime_type as string,
    width: (row.width as number | null) ?? null,
    height: (row.height as number | null) ?? null,
    orientation: (row.orientation as string | null) ?? null,
    aspectRatio: (row.aspect_ratio as string | null) ?? null,
    fileName: (row.file_name as string | null) ?? null,
    capturedAt: (row.captured_at as string | null) ?? null,
    printPrefs: { ...defaultPrintPrefs, ...((row.print_prefs as Partial<PrintPrefs>) ?? {}) },
    userCaption: (row.user_caption as string) ?? "",
    chatMessages: (row.chat_messages as LibraryPhoto["chatMessages"]) ?? [],
    photoSummary: (row.photo_summary as string | null) ?? null,
    crop: (row.crop as LibraryPhoto["crop"]) ?? null,
    activeRevisionId: (row.active_revision_id as string | null) ?? null,
    editCount: (row.edit_count as number | null) ?? 0,
    revisions,
    seekItemIds: Array.isArray(row.seek_item_ids) ? (row.seek_item_ids as string[]) : [],
    canDelete: viewer.role === "owner" || row.uploaded_by === viewer.userId,
    url,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

async function hydratePhotos(rows: Row[], viewer: Viewer): Promise<ApiResult<LibraryPhoto[]>> {
  if (rows.length === 0) return { data: [], error: null };
  const photoIds = rows.map((r) => r.id as string);
  const { data: revRows, error } = await db()
    .from("library_sheet_revisions")
    .select("*")
    .in("photo_id", photoIds)
    .order("created_at", { ascending: true });
  if (error) return err(error.message);

  const paths = [
    ...rows.map((r) => r.storage_path as string),
    ...(revRows ?? []).map((r) => r.storage_path as string),
  ];
  // Resized copies are signed in one call, best effort: some may not have been made yet (signing
  // leaves out paths with no file), and a failure only means the app falls back to full size.
  const copiesSigning = signedReadUrls([
    ...paths.map(libraryPaths.thumb),
    ...paths.map(libraryPaths.display),
  ]).catch(() => null);
  let urls: Map<string, string>;
  try {
    urls = await signedReadUrls(paths);
  } catch (e) {
    return err(e instanceof Error ? e.message : "Could not sign image URLs");
  }
  const signedCopies = await copiesSigning;
  const thumbs = new Map<string, string>();
  const displays = new Map<string, string>();
  if (signedCopies) {
    const missing = new Map<string, ImageCopyKind[]>();
    for (const path of paths) {
      const thumb = signedCopies.get(libraryPaths.thumb(path));
      const display = signedCopies.get(libraryPaths.display(path));
      if (thumb) thumbs.set(path, thumb);
      if (display) displays.set(path, display);
      const lacking: ImageCopyKind[] = [];
      if (!thumb) lacking.push("thumb");
      if (!display) lacking.push("display");
      if (lacking.length > 0) missing.set(path, lacking);
    }
    scheduleImageCopies(missing);
  }

  const revsByPhoto = new Map<string, LibraryRevision[]>();
  for (const r of revRows ?? []) {
    const pid = r.photo_id as string;
    const list = revsByPhoto.get(pid) ?? [];
    const path = r.storage_path as string;
    list.push({
      ...revisionFromRow(r, urls.get(path) ?? ""),
      thumbUrl: thumbs.get(path),
      displayUrl: displays.get(path),
    });
    revsByPhoto.set(pid, list);
  }
  return {
    data: rows.map((r) => ({
      ...photoFromRow(r, revsByPhoto.get(r.id as string) ?? [], urls.get(r.storage_path as string) ?? "", viewer),
      thumbUrl: thumbs.get(r.storage_path as string),
      displayUrl: displays.get(r.storage_path as string),
    })),
    error: null,
  };
}

export async function listPhotos(userId: string, projectId: string): Promise<ApiResult<LibraryPhoto[]>> {
  const found = await accessFor(userId, projectId);
  if (found.error) return found;
  const access = found.data!;
  const { data, error } = await db()
    .from("library_photos")
    .select("*")
    .eq("project_id", projectId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) return err(error.message);
  return hydratePhotos(applyContributorOrder(data ?? [], access), { userId, role: access.role });
}

/** A contributor's saved arrangement first; photos added since then keep album order at the end. */
function applyContributorOrder(rows: Row[], access: ProjectAccess): Row[] {
  const order = access.share?.photo_order;
  if (!Array.isArray(order) || order.length === 0) return rows;
  const rank = new Map<string, number>(order.map((id, i) => [String(id), i]));
  const arranged = rows.filter((r) => rank.has(r.id as string));
  const rest = rows.filter((r) => !rank.has(r.id as string));
  arranged.sort((x, y) => rank.get(x.id as string)! - rank.get(y.id as string)!);
  return [...arranged, ...rest];
}

export async function getPhoto(userId: string, photoId: string): Promise<ApiResult<LibraryPhoto>> {
  const found = await photoContext(userId, photoId);
  if (found.error) return found;
  const { row, access } = found.data!;
  const hydrated = await hydratePhotos([row], { userId, role: access.role });
  if (hydrated.error) return hydrated;
  return { data: hydrated.data![0], error: null };
}

/** Step 1 of adding a photo: the client gets a signed PUT for the original. */
export async function createPhotoUpload(
  userId: string,
  projectId: string,
  mimeType: string,
): Promise<ApiResult<SignedUpload & { photoId: string }>> {
  const found = await accessFor(userId, projectId);
  if (found.error) return found;
  const photoId = crypto.randomUUID();
  const path = libraryPaths.original(found.data!.ownerId, projectId, photoId, mimeType);
  try {
    const upload = await createSignedUpload(path);
    await startSignedUpload({ path, uploadId: photoId, actorId: userId });
    return { data: { ...upload, photoId }, error: null };
  } catch (e) {
    await failSignedUpload({ path, actorId: userId, error: e });
    return err(e instanceof Error ? e.message : "Could not create upload URL");
  }
}

/** Step 2: after the PUT succeeds, record the photo. Verifies the object exists. */
export async function registerPhoto(
  userId: string,
  projectId: string,
  input: RegisterPhotoInput,
): Promise<ApiResult<LibraryPhoto>> {
  const found = await accessFor(userId, projectId);
  if (found.error) return found;
  const access = found.data!;
  const path = libraryPaths.original(access.ownerId, projectId, input.id, input.mimeType);
  const finish = (ok: boolean, bytes: number | null, error?: unknown) =>
    finishSignedUpload({ uploadId: input.id, path, actorId: userId, ok, bytes, error });
  let size: number | null;
  try {
    size = await objectSize(path);
  } catch (e) {
    await finish(false, null, e);
    return err(e instanceof Error ? e.message : "Could not verify upload");
  }
  if (size == null) {
    await finish(false, null, "The file never reached storage");
    return err("Upload not found — try again.", "UPLOAD_MISSING");
  }

  let position = input.position;
  if (position == null) {
    const { data: last } = await db()
      .from("library_photos")
      .select("position")
      .eq("project_id", projectId)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    position = ((last?.position as number | undefined) ?? -1) + 1;
  }

  const { data, error } = await db()
    .from("library_photos")
    .insert({
      id: input.id,
      project_id: projectId,
      user_id: access.ownerId,
      uploaded_by: userId,
      position,
      storage_path: path,
      mime_type: input.mimeType,
      width: input.width,
      height: input.height,
      orientation: input.orientation,
      aspect_ratio: input.aspectRatio,
      file_name: input.fileName ?? null,
      captured_at: input.capturedAt ?? null,
      print_prefs: input.printPrefs,
    })
    .select("*")
    .single();
  if (error) {
    await finish(false, size, error.message);
    return err(error.message);
  }
  await finish(true, size);
  const album = quoted(access.project.name as string, "an album");
  await recordActivity({
    userId,
    category: "photos",
    type: "photo_uploaded",
    description: `Uploaded ${quoted(input.fileName, "a photo")} to ${album}`,
    referenceType: "library_photo",
    referenceId: input.id,
  });
  const hydrated = await hydratePhotos([data], { userId, role: access.role });
  if (hydrated.error) return hydrated;
  return { data: hydrated.data![0], error: null };
}

/** Where "Add this photo to" puts the copy: an album the caller can add to, or a new one. */
export type PhotoCopyDestination = { projectId: string } | { newAlbumName: string };

/**
 * Copy a photo (with every version and coloring page) into another album. The original stays put.
 * The destination is one the caller owns or contributes to, or a new album of their own.
 */
export async function copyPhotoToAlbum(
  userId: string,
  photoId: string,
  destination: PhotoCopyDestination,
): Promise<ApiResult<{ project: LibraryProject; photoId: string }>> {
  const found = await photoContext(userId, photoId);
  if (found.error) return found;
  const source = found.data!.row;

  let target: { project: Row; ownerId: string; role: LibraryProjectRole; created: boolean };
  if ("projectId" in destination) {
    if (destination.projectId === source.project_id) return err("This photo is already in that album.", "INVALID");
    const access = await accessFor(userId, destination.projectId);
    if (access.error) return access;
    const a = access.data!;
    target = { project: a.project, ownerId: a.ownerId, role: a.role, created: false };
  } else {
    const created = await createProject(userId, destination.newAlbumName);
    if (created.error) return created;
    const { data: row, error } = await db().from("library_projects").select("*").eq("id", created.data!.id).single();
    if (error) return err(error.message);
    target = { project: row, ownerId: userId, role: "owner", created: true };
  }
  const projectId = target.project.id as string;

  try {
    const { data: last } = await db()
      .from("library_photos")
      .select("position")
      .eq("project_id", projectId)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    const position = ((last?.position as number | undefined) ?? -1) + 1;
    const revisions = (await revisionsByPhoto([photoId])).get(photoId) ?? [];
    const newPhotoId = await copyPhoto(source, revisions, {
      projectId,
      ownerId: target.ownerId,
      position,
      uploadedBy: userId,
    });
    const { count } = await db()
      .from("library_photos")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId);
    const project = projectFromRow(target.project, count ?? position + 1, {
      role: target.role,
      ownerName: null,
    });
    return { data: { project, photoId: newPhotoId }, error: null };
  } catch (e) {
    console.error(JSON.stringify({ level: "error", message: "library: photo copy failed", photoId, projectId, error: String(e) }));
    // Don't leave an empty album behind when the photo never made it in.
    if (target.created) await deleteProject(userId, projectId).catch(() => undefined);
    return err("Couldn't add the photo to that album. Try again.");
  }
}

/**
 * Flip a photo left-to-right, along with every version made from it so they
 * still line up. Mirrored files get new paths; the old ones are removed.
 */
export async function mirrorPhoto(userId: string, photoId: string): Promise<ApiResult<LibraryPhoto>> {
  const found = await photoContext(userId, photoId);
  if (found.error) return found;
  const { row, access } = found.data!;
  const projectId = row.project_id as string;

  const { data: revRows, error: rErr } = await db()
    .from("library_sheet_revisions")
    .select("id, storage_path, mime_type")
    .eq("photo_id", photoId);
  if (rErr) return err(rErr.message);

  type Flipped = { oldPath: string; path: string; mime: string };
  const written: string[] = [];
  const flip = async (oldPath: string, mime: string, pathFor: (mime: string) => string): Promise<Flipped> => {
    const source = await getObjectBytes(oldPath);
    const mirrored = await mirrorImageBytes(source.bytes, mime);
    const path = pathFor(mirrored.mime);
    await putObject(path, mirrored.bytes, mirrored.mime, { actorId: userId, source: "mirrored" });
    written.push(path);
    return { oldPath, path, mime: mirrored.mime };
  };

  let original: Flipped;
  const sheets = new Map<string, Flipped>();
  try {
    original = await flip(row.storage_path as string, row.mime_type as string, (mime) =>
      libraryPaths.originalVersion(access.ownerId, projectId, photoId, crypto.randomUUID(), mime),
    );
    for (const rev of revRows ?? []) {
      sheets.set(
        rev.id as string,
        await flip(rev.storage_path as string, rev.mime_type as string, (mime) =>
          libraryPaths.sheet(access.ownerId, projectId, photoId, crypto.randomUUID(), mime),
        ),
      );
    }
  } catch (e) {
    await removeObjects(written, { actorId: userId, source: "cleanup" }).catch(() => undefined);
    return err(e instanceof Error ? e.message : "Could not mirror photo");
  }

  for (const [revisionId, sheet] of sheets) {
    const { error } = await db()
      .from("library_sheet_revisions")
      .update({ storage_path: sheet.path, mime_type: sheet.mime })
      .eq("id", revisionId);
    if (error) return err(error.message);
  }
  const crop = row.crop as PhotoCropRect | null;
  const { data, error } = await db()
    .from("library_photos")
    .update({
      storage_path: original.path,
      mime_type: original.mime,
      ...(crop ? { crop: mirrorPhotoCrop(crop) } : {}),
    })
    .eq("id", photoId)
    .select("*")
    .maybeSingle();
  if (error) return err(error.message);
  if (!data) return NOT_FOUND;

  try {
    const oldPaths = [original.oldPath, ...[...sheets.values()].map((s) => s.oldPath)];
    await removeObjects(
      [...oldPaths, ...oldPaths.map(libraryPaths.thumb), ...oldPaths.map(libraryPaths.display)],
      { actorId: userId, source: "replaced" },
    );
  } catch (e) {
    // Rows already point at the mirrored files; orphans are harmless.
    console.error(JSON.stringify({ level: "warn", message: "library: mirror cleanup failed", photoId, error: String(e) }));
  }
  const hydrated = await hydratePhotos([data], { userId, role: access.role });
  if (hydrated.error) return hydrated;
  return { data: hydrated.data![0], error: null };
}

export async function updatePhoto(
  userId: string,
  photoId: string,
  patch: LibraryPhotoPatch,
): Promise<ApiResult<LibraryPhoto>> {
  const found = await photoContext(userId, photoId);
  if (found.error) return found;
  const viewer: Viewer = { userId, role: found.data!.access.role };

  const update: Row = {};
  if (patch.printPrefs !== undefined) update.print_prefs = patch.printPrefs;
  if (patch.userCaption !== undefined) update.user_caption = patch.userCaption;
  if (patch.chatMessages !== undefined) update.chat_messages = patch.chatMessages;
  if (patch.photoSummary !== undefined) update.photo_summary = patch.photoSummary;
  if (patch.crop !== undefined) update.crop = patch.crop;
  if (patch.activeRevisionId !== undefined) update.active_revision_id = patch.activeRevisionId;

  const { data, error } = await db()
    .from("library_photos")
    .update(update)
    .eq("id", photoId)
    .select("*")
    .maybeSingle();
  if (error) return err(error.message);
  if (!data) return NOT_FOUND;
  const hydrated = await hydratePhotos([data], viewer);
  if (hydrated.error) return hydrated;
  return { data: hydrated.data![0], error: null };
}

export async function reorderPhotos(
  userId: string,
  projectId: string,
  orderedIds: string[],
): Promise<ApiResult<{ ok: true }>> {
  const found = await accessFor(userId, projectId);
  if (found.error) return found;
  const access = found.data!;

  // A contributor's arrangement is theirs alone, so it never moves the owner's pages.
  if (access.role === "contributor") {
    const { error } = await db()
      .from("library_project_shares")
      .update({ photo_order: orderedIds })
      .eq("id", access.share!.id as string);
    if (error) return err(error.message);
    return { data: { ok: true }, error: null };
  }

  // One update per row; libraries are small and this keeps RLS semantics simple.
  for (let i = 0; i < orderedIds.length; i++) {
    const { error } = await db()
      .from("library_photos")
      .update({ position: i })
      .eq("id", orderedIds[i])
      .eq("project_id", projectId);
    if (error) return err(error.message);
  }
  return { data: { ok: true }, error: null };
}

/** Owners can delete any photo in their albums; contributors only the ones they added. */
export async function deletePhotos(userId: string, photoIds: string[]): Promise<ApiResult<{ deleted: string[] }>> {
  if (photoIds.length === 0) return { data: { deleted: [] }, error: null };
  const { data: rows, error: rErr } = await db()
    .from("library_photos")
    .select("id, project_id, user_id, uploaded_by, file_name")
    .in("id", photoIds);
  if (rErr) return err(rErr.message);

  const roles = new Map<string, LibraryProjectRole | null>();
  const albumNames = new Map<string, string>();
  const allowed: Row[] = [];
  for (const row of rows ?? []) {
    const projectId = row.project_id as string;
    if (!roles.has(projectId)) {
      const found = await accessFor(userId, projectId);
      if (found.error && found.error.code !== "NOT_FOUND") return found;
      roles.set(projectId, found.data?.role ?? null);
      if (found.data) albumNames.set(projectId, found.data.project.name as string);
    }
    const role = roles.get(projectId);
    if (role === "owner" || (role === "contributor" && row.uploaded_by === userId)) allowed.push(row);
  }
  if (allowed.length === 0) return { data: { deleted: [] }, error: null };

  const { data, error } = await db()
    .from("library_photos")
    .delete()
    .in("id", allowed.map((r) => r.id as string))
    .select("id, project_id, user_id");
  if (error) return err(error.message);
  for (const row of data ?? []) {
    try {
      // Files live under the album owner's folder, whoever uploaded them.
      await removePrefix(libraryPaths.photoDir(row.user_id as string, row.project_id as string, row.id as string), {
        actorId: userId,
        source: "photo_delete",
        photoCount: 1,
      });
    } catch (e) {
      console.error(JSON.stringify({ level: "warn", message: "library: photo file cleanup failed", photoId: row.id, error: String(e) }));
    }
  }
  // One history entry per album, however many photos went.
  const deletedIds = new Set((data ?? []).map((r) => r.id as string));
  const byProject = new Map<string, Row[]>();
  for (const row of allowed) {
    if (!deletedIds.has(row.id as string)) continue;
    const projectId = row.project_id as string;
    byProject.set(projectId, [...(byProject.get(projectId) ?? []), row]);
  }
  for (const [projectId, gone] of byProject) {
    const album = quoted(albumNames.get(projectId), "an album");
    await recordActivity({
      userId,
      category: "photos",
      type: "photo_deleted",
      description:
        gone.length === 1
          ? `Deleted ${quoted(gone[0].file_name as string | null, "a photo")} from ${album}`
          : `Deleted ${gone.length} photos from ${album}`,
      referenceType: "library_project",
      referenceId: projectId,
      metadata: { photoCount: gone.length, fileNames: gone.map((r) => r.file_name ?? null) },
    });
  }
  return { data: { deleted: [...deletedIds] }, error: null };
}

// --------------------------------------------------------------- revisions

/** Read a photo's original bytes (for generation) and its ownership context. */
export async function loadPhotoBytes(
  userId: string,
  photoId: string,
): Promise<ApiResult<{ photo: LibraryPhoto; bytes: Buffer; mime: string }>> {
  const photo = await getPhoto(userId, photoId);
  if (photo.error) return photo;
  try {
    const obj = await getObjectBytes(photo.data!.storagePath);
    return { data: { photo: photo.data!, bytes: obj.bytes, mime: obj.mime || photo.data!.mimeType }, error: null };
  } catch (e) {
    return err(e instanceof Error ? e.message : "Could not read photo");
  }
}

export async function loadRevisionBytes(
  userId: string,
  revisionId: string,
): Promise<ApiResult<{ bytes: Buffer; mime: string; title: string; photoId: string } & Required<RevisionMeta>>> {
  const { data, error } = await db()
    .from("library_sheet_revisions")
    .select("*")
    .eq("id", revisionId)
    .maybeSingle();
  if (error) return err(error.message);
  if (!data) return NOT_FOUND;
  const found = await photoContext(userId, data.photo_id as string);
  if (found.error) return found;
  try {
    const obj = await getObjectBytes(data.storage_path as string);
    return {
      data: {
        bytes: obj.bytes,
        mime: obj.mime || (data.mime_type as string),
        title: (data.title as string) ?? "",
        photoId: data.photo_id as string,
        kind: data.kind === "photo" ? "photo" : "sheet",
        orientation: (data.orientation as string | null) ?? null,
        sourceRevisionId: (data.source_revision_id as string | null) ?? null,
        seekCheck: Array.isArray(data.seek_check) ? (data.seek_check as SeekCheck) : null,
        wordSearch: parseWordSearchRevision(data.word_search),
      },
      error: null,
    };
  } catch (e) {
    return err(e instanceof Error ? e.message : "Could not read page");
  }
}

/** Store a generated sheet as a new revision and make it active. */
export async function addRevisionFromSheet(
  userId: string,
  photo: Pick<LibraryPhoto, "id" | "projectId">,
  sheet: GeneratedSheet,
  meta?: RevisionMeta,
): Promise<ApiResult<LibraryPhoto>> {
  const parts = splitBase64DataUrl(sheet.imageDataUrl);
  if (!parts) return err("Generated page was not an image");
  const mime = parts.mime;
  const bytes = Buffer.from(parts.base64, "base64");
  return addRevisionFromBytes(userId, photo, { bytes, mime, title: sheet.title, ...meta });
}

export async function addRevisionFromBytes(
  userId: string,
  photo: Pick<LibraryPhoto, "id" | "projectId">,
  input: { bytes: Buffer | Uint8Array; mime: string; title: string } & RevisionMeta,
): Promise<ApiResult<LibraryPhoto>> {
  const found = await accessFor(userId, photo.projectId);
  if (found.error) return found;
  const ownerId = found.data!.ownerId;
  const revisionId = crypto.randomUUID();
  const path = libraryPaths.sheet(ownerId, photo.projectId, photo.id, revisionId, input.mime);
  try {
    await putObject(path, input.bytes, input.mime, {
      actorId: userId,
      source: input.sourceRevisionId ? "edited" : "generated",
    });
  } catch (e) {
    return err(e instanceof Error ? e.message : "Could not store page");
  }
  const { error } = await db().from("library_sheet_revisions").insert({
    id: revisionId,
    photo_id: photo.id,
    user_id: ownerId,
    created_by: userId,
    storage_path: path,
    mime_type: input.mime,
    title: input.title,
    ...revisionMetaColumns(input),
  });
  if (error) return err(error.message);
  return updatePhoto(userId, photo.id, { activeRevisionId: revisionId });
}

/** For migrating a locally generated sheet: signed PUT for a revision file, then register. */
export async function createRevisionUpload(
  userId: string,
  photoId: string,
  mimeType: string,
): Promise<ApiResult<SignedUpload & { revisionId: string }>> {
  const found = await photoContext(userId, photoId);
  if (found.error) return found;
  const { row, access } = found.data!;
  const revisionId = crypto.randomUUID();
  const path = libraryPaths.sheet(access.ownerId, row.project_id as string, photoId, revisionId, mimeType);
  try {
    const upload = await createSignedUpload(path);
    await startSignedUpload({ path, uploadId: revisionId, actorId: userId, source: "migration" });
    return { data: { ...upload, revisionId }, error: null };
  } catch (e) {
    await failSignedUpload({ path, actorId: userId, error: e, source: "migration" });
    return err(e instanceof Error ? e.message : "Could not create upload URL");
  }
}

export async function registerRevision(
  userId: string,
  photoId: string,
  input: { revisionId: string; mimeType: string; title: string; makeActive: boolean } & RevisionMeta,
): Promise<ApiResult<LibraryPhoto>> {
  const found = await photoContext(userId, photoId);
  if (found.error) return found;
  const { row, access } = found.data!;
  const path = libraryPaths.sheet(access.ownerId, row.project_id as string, photoId, input.revisionId, input.mimeType);
  const finish = (ok: boolean, bytes: number | null, error?: unknown) =>
    finishSignedUpload({ uploadId: input.revisionId, path, actorId: userId, ok, bytes, error, source: "migration" });
  let size: number | null;
  try {
    size = await objectSize(path);
  } catch (e) {
    await finish(false, null, e);
    return err(e instanceof Error ? e.message : "Could not verify upload");
  }
  if (size == null) {
    await finish(false, null, "The file never reached storage");
    return err("Upload not found — try again.", "UPLOAD_MISSING");
  }
  const { error } = await db().from("library_sheet_revisions").insert({
    id: input.revisionId,
    photo_id: photoId,
    user_id: access.ownerId,
    created_by: userId,
    storage_path: path,
    mime_type: input.mimeType,
    title: input.title,
    ...revisionMetaColumns(input),
  });
  if (error) {
    await finish(false, size, error.message);
    return err(error.message);
  }
  await finish(true, size);
  if (input.makeActive) return updatePhoto(userId, photoId, { activeRevisionId: input.revisionId });
  return getPhoto(userId, photoId);
}
