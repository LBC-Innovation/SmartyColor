import "server-only";
import type { ApiResult } from "@/lib/api/types";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { renderAnswerKeyPages } from "@/lib/wordSearch/render";
import {
  WORD_KEYS_PER_PAGE,
  parseWordSearchRevision,
  parseWordSearchSettings,
  wordKeyPageCount,
  type WordSearchPuzzle,
} from "@/lib/wordSearch/types";
import { projectAccess } from "@/server/libraryAccess";

/**
 * Word Search answer-key pages (spike). They sit at the back of the book and count as pages. What
 * they show is read on the server from the exact sheet versions being printed, so the key always
 * matches the puzzles in the book; the order only says how many key pages there are.
 */

export type WordKeyEntry = { pageNumber: number; puzzle: WordSearchPuzzle };
export type WordKeyPlan = { entries: WordKeyEntry[]; pageCount: number };

const IN_CHUNK = 100;

function chunked<T>(values: readonly T[], size = IN_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

/**
 * The puzzles to answer, in print order. `pages` are the book's photo pages with the page number
 * each prints on. Only versions that carry a puzzle, from albums with the answer key turned on,
 * are listed. Every version must belong to an album the user may use.
 */
export async function wordKeyPlanForPages(
  userId: string,
  pages: readonly { revisionId: string; pageNumber: number }[],
): Promise<ApiResult<WordKeyPlan>> {
  const empty: ApiResult<WordKeyPlan> = { data: { entries: [], pageCount: 0 }, error: null };
  const revisionIds = [...new Set(pages.map((p) => p.revisionId))];
  if (revisionIds.length === 0) return empty;
  const db = getSupabaseAdmin();
  const gone: ApiResult<WordKeyPlan> = {
    data: null,
    error: { message: "One of the pages in this book is no longer available.", code: "NOT_FOUND" },
  };

  const revRows: { id: string; photo_id: string; word_search: unknown }[] = [];
  for (const ids of chunked(revisionIds)) {
    const { data, error } = await db.from("library_sheet_revisions").select("id, photo_id, word_search").in("id", ids);
    if (error) {
      // No migration yet: no book has a puzzle.
      if (error.code === "42703") return empty;
      return { data: null, error: { message: error.message } };
    }
    revRows.push(...((data ?? []) as typeof revRows));
  }
  if (revRows.length !== revisionIds.length) return gone;
  const withPuzzle = revRows.filter((r) => parseWordSearchRevision(r.word_search));
  if (withPuzzle.length === 0) return empty;

  const photoIds = [...new Set(withPuzzle.map((r) => r.photo_id))];
  const photoRows: { id: string; project_id: string }[] = [];
  for (const ids of chunked(photoIds)) {
    const { data, error } = await db.from("library_photos").select("id, project_id").in("id", ids);
    if (error) return { data: null, error: { message: error.message } };
    photoRows.push(...((data ?? []) as typeof photoRows));
  }
  const projectOfPhoto = new Map(photoRows.map((p) => [p.id, p.project_id]));

  // Same access rule as reading the sheet itself; and only albums that asked for the key.
  const wantsKey = new Map<string, boolean>();
  for (const projectId of new Set(projectOfPhoto.values())) {
    const access = await projectAccess(userId, projectId);
    if (!access) return gone;
    wantsKey.set(projectId, parseWordSearchSettings(access.project.word_search)?.answerKey === true);
  }

  const byRevision = new Map(withPuzzle.map((r) => [r.id, r]));
  const entries: WordKeyEntry[] = [];
  for (const page of pages) {
    const row = byRevision.get(page.revisionId);
    if (!row) continue;
    const projectId = projectOfPhoto.get(row.photo_id);
    if (!projectId || !wantsKey.get(projectId)) continue;
    entries.push({ pageNumber: page.pageNumber, puzzle: parseWordSearchRevision(row.word_search)!.puzzle });
  }
  return { data: { entries, pageCount: wordKeyPageCount(entries.length) }, error: null };
}

/** The key pages as PNG data URLs (print resolution; `scale` < 1 for the checkout preview). */
export function renderWordKeyPages(plan: WordKeyPlan, scale = 1): Promise<string[]> {
  return renderAnswerKeyPages(plan.entries, WORD_KEYS_PER_PAGE, scale);
}
