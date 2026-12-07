import "server-only";
import { generateWordBank } from "@/lib/ai/wordSearchWords";
import { checkDesignTheme, sanitizeDesignTheme } from "@/lib/designTheme";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { buildPuzzle, pickWords, puzzleTitle, seededRandom } from "@/lib/wordSearch/grid";
import {
  isWordSearchPuzzle,
  parseWordSearchRevision,
  parseWordSearchSettings,
  WORD_THEME_MAX_CHARS,
  type WordSearchPuzzle,
  type WordSearchRevision,
  type WordSearchSettings,
} from "@/lib/wordSearch/types";

/**
 * Word Search on the page-making side: the album's settings and word bank, and the puzzle each
 * photo's page carries. Reads and writes the word_search columns directly.
 */

function db() {
  return getSupabaseAdmin();
}

export type AlbumWordSearch = {
  settings: WordSearchSettings | null;
  /** The theme the words are about: the word theme, else the album's design theme. */
  theme: string | null;
};

function isMissingColumn(error: { code?: string; message: string }): boolean {
  return error.code === "42703" || /column .* does not exist/i.test(error.message);
}

/** The album's word-search settings; settings null when it has none (or the migration isn't there yet). */
export async function getAlbumWordSearch(projectId: string): Promise<AlbumWordSearch> {
  const { data, error } = await db()
    .from("library_projects")
    .select("word_search, design_theme")
    .eq("id", projectId)
    .maybeSingle();
  if (error) {
    if (isMissingColumn(error)) return { settings: null, theme: null };
    throw new Error(`Could not read the book's Word Search settings: ${error.message}`);
  }
  const settings = parseWordSearchSettings(data?.word_search);
  if (!settings) return { settings: null, theme: null };
  const theme = sanitizeDesignTheme(settings.wordTheme) ?? sanitizeDesignTheme(data?.design_theme ?? null);
  return { settings, theme };
}

/**
 * Validate settings sent by the owner. The word theme goes through the same family-friendly
 * check as the design theme; without one, the album must have a design theme to fall back on.
 */
export function checkWordSearchSettings(
  raw: unknown,
  designTheme: string | null,
): { data: WordSearchSettings | null; error: null } | { data: null; error: { message: string; code: string } } {
  if (raw === null) return { data: null, error: null };
  const settings = parseWordSearchSettings(raw);
  if (!settings) return { data: null, error: { message: "Those Word Search settings aren't valid.", code: "INVALID_INPUT" } };
  if (settings.wordTheme && settings.wordTheme.length > WORD_THEME_MAX_CHARS) {
    return { data: null, error: { message: `Please keep the word theme under ${WORD_THEME_MAX_CHARS} characters.`, code: "INVALID_INPUT" } };
  }
  const checked = checkDesignTheme(settings.wordTheme);
  if (checked.error) return { data: null, error: checked.error };
  if (!checked.data && !sanitizeDesignTheme(designTheme)) {
    return {
      data: null,
      error: { message: "Tell us what the words should be about, or add a theme to the album.", code: "WORD_THEME_REQUIRED" },
    };
  }
  return { data: { ...settings, wordTheme: checked.data }, error: null };
}

/**
 * Bumped when the word-list prompt changes, so albums get a fresh word list and new pages a fresh
 * puzzle. v2: names (characters, places) are allowed when the theme asks for them.
 */
const BANK_VERSION = "v2";

function settingsKey(settings: WordSearchSettings, theme: string): string {
  return `${BANK_VERSION}|${settings.grade}|${theme.toLowerCase()}`;
}

/** One album's pages are given puzzles one at a time, so the bank is made once and pages differ. */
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

/** The album's word bank for this theme and level: stored, or made with one text call and stored. */
async function ensureWordBank(projectId: string, key: string, settings: WordSearchSettings, theme: string): Promise<string[]> {
  const { data, error } = await db().from("library_projects").select("word_search_bank").eq("id", projectId).maybeSingle();
  if (error) throw new Error(`Could not read the book's word bank: ${error.message}`);
  const stored = data?.word_search_bank as { key?: string; words?: unknown } | null;
  if (stored?.key === key && Array.isArray(stored.words) && stored.words.length > 0) {
    return stored.words.filter((w): w is string => typeof w === "string");
  }
  const words = await generateWordBank({ theme, grade: settings.grade });
  const { error: saveError } = await db().from("library_projects").update({ word_search_bank: { key, words } }).eq("id", projectId);
  if (saveError) throw new Error(`Could not save the book's word bank: ${saveError.message}`);
  return words;
}

/**
 * The puzzle on a photo's page, or null when the album has no word search.
 *
 * Kept on the photo, so remakes, touch-ups and orientation changes keep the same puzzle. A puzzle
 * made under other settings (a new theme or level) is replaced on the next new page.
 */
export async function ensurePhotoPuzzle(photo: { id: string; projectId: string }): Promise<WordSearchPuzzle | null> {
  const album = await getAlbumWordSearch(photo.projectId);
  if (!album.settings || !album.theme) return null;
  const settings = album.settings;
  const theme = album.theme;
  const key = settingsKey(settings, theme);

  return inQueue(photo.projectId, async () => {
    const { data: rows, error } = await db()
      .from("library_photos")
      .select("id, word_search")
      .eq("project_id", photo.projectId);
    if (error) throw new Error(`Could not read the album's pages: ${error.message}`);
    const own = (rows ?? []).find((row) => row.id === photo.id)?.word_search;
    if (isWordSearchPuzzle(own) && own.settingsKey === key) return own;

    const bank = await ensureWordBank(photo.projectId, key, settings, theme);
    // Words already used on the album's other pages are picked last, so pages differ.
    const usedCounts = new Map<string, number>();
    for (const row of rows ?? []) {
      if (row.id === photo.id || !isWordSearchPuzzle(row.word_search)) continue;
      for (const word of row.word_search.words) usedCounts.set(word, (usedCounts.get(word) ?? 0) + 1);
    }
    const seed = `${photo.id}|${key}`;
    const words = pickWords({ bank, grade: settings.grade, usedCounts, random: seededRandom(seed) });
    if (words.length < 3) throw new Error("Not enough words for this theme. Try a different word theme.");
    const puzzle = buildPuzzle({ words, grade: settings.grade, title: puzzleTitle(theme), settingsKey: key, seed });

    const { error: saveError } = await db().from("library_photos").update({ word_search: puzzle }).eq("id", photo.id);
    if (saveError) throw new Error(`Could not save the page's puzzle: ${saveError.message}`);
    return puzzle;
  });
}

/** What a version recorded about its puzzle, or null. */
export async function readRevisionWordSearch(revisionId: string): Promise<WordSearchRevision | null> {
  const { data, error } = await db().from("library_sheet_revisions").select("word_search").eq("id", revisionId).maybeSingle();
  if (error) {
    if (isMissingColumn(error)) return null;
    throw new Error(`Could not read the page's puzzle: ${error.message}`);
  }
  return parseWordSearchRevision(data?.word_search);
}
