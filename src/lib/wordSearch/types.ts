/**
 * Word Search shared contract (spike). The album picks a word theme, a reading level and whether
 * the printed book gets answer-key pages; each photo's page gets its own puzzle, built in code
 * from the album's word bank and laid onto the blank board the image model draws.
 */

/** Reading level: 0 = kindergarten, 1..8 = grade. */
export type WordSearchGrade = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const WORD_SEARCH_GRADES: readonly WordSearchGrade[] = [0, 1, 2, 3, 4, 5, 6, 7, 8];

export function isWordSearchGrade(value: unknown): value is WordSearchGrade {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 8;
}

export function gradeLabel(grade: WordSearchGrade): string {
  return grade === 0 ? "Kindergarten" : `Grade ${grade}`;
}

/** The album's settings (library_projects.word_search). Null on the album means no word search. */
export type WordSearchSettings = {
  /** What the words are about. Null = reuse the album's design theme. */
  wordTheme: string | null;
  grade: WordSearchGrade;
  /** Add answer-key pages at the back of the printed book; they count as pages. */
  answerKey: boolean;
};

export const WORD_THEME_MAX_CHARS = 80;

/** Reads stored or sent settings; null when they aren't valid settings. */
export function parseWordSearchSettings(value: unknown): WordSearchSettings | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!isWordSearchGrade(v.grade)) return null;
  const wordTheme = typeof v.wordTheme === "string" && v.wordTheme.trim() ? v.wordTheme.trim() : null;
  return { wordTheme, grade: v.grade, answerKey: v.answerKey === true };
}

/** Directions a word may run: [rowStep, colStep]. */
export type Direction = [-1 | 0 | 1, -1 | 0 | 1];

const RIGHT: Direction = [0, 1];
const DOWN: Direction = [1, 0];
const DOWN_RIGHT: Direction = [1, 1];
const UP_RIGHT: Direction = [-1, 1];
const LEFT: Direction = [0, -1];
const UP: Direction = [-1, 0];
const UP_LEFT: Direction = [-1, -1];
const DOWN_LEFT: Direction = [1, -1];

/**
 * How hard a puzzle is, per reading level: grid size, how many words, how long they may be, and
 * which directions they run. Younger readers get small grids, forward words and no diagonals.
 */
export type GradeRules = {
  size: number;
  words: number;
  minLength: number;
  maxLength: number;
  directions: Direction[];
  /** Words for the model: what a reader at this level can read on their own. */
  readingNote: string;
};

export function gradeRules(grade: WordSearchGrade): GradeRules {
  if (grade <= 1) {
    return {
      size: 8,
      words: 5,
      minLength: 3,
      maxLength: 5,
      directions: [RIGHT, DOWN],
      readingNote: "very short, simple, concrete nouns a beginning reader can sound out (sight words and CVC words)",
    };
  }
  if (grade <= 3) {
    return {
      size: 10,
      words: 8,
      minLength: 3,
      maxLength: 7,
      directions: [RIGHT, DOWN],
      readingNote: "common, everyday words an early elementary reader knows well",
    };
  }
  if (grade <= 5) {
    return {
      size: 12,
      words: 10,
      minLength: 4,
      maxLength: 9,
      directions: [RIGHT, DOWN, DOWN_RIGHT],
      readingNote: "upper-elementary vocabulary: familiar words with a few longer, richer ones",
    };
  }
  return {
    size: 14,
    words: 12,
    minLength: 4,
    maxLength: 11,
    directions: [RIGHT, DOWN, DOWN_RIGHT, UP_RIGHT, LEFT, UP, UP_LEFT, DOWN_LEFT],
    readingNote: "middle-school vocabulary, including some longer and less common words",
  };
}

/** Where one word sits in the grid. */
export type WordPlacement = { word: string; row: number; col: number; dr: number; dc: number };

/** One page's puzzle (library_photos.word_search, and copied onto each version). */
export type WordSearchPuzzle = {
  version: 1;
  title: string;
  grade: WordSearchGrade;
  /** Grid rows, each a string of capital letters. */
  grid: string[];
  /** The words to find, in word-bank order (as printed). */
  words: string[];
  placements: WordPlacement[];
  /** The settings + bank it was made from; a page made under other settings gets a new puzzle. */
  settingsKey: string;
};

export function isWordSearchPuzzle(value: unknown): value is WordSearchPuzzle {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<WordSearchPuzzle>;
  return (
    v.version === 1 &&
    Array.isArray(v.grid) &&
    v.grid.every((row) => typeof row === "string") &&
    Array.isArray(v.words) &&
    Array.isArray(v.placements)
  );
}

/** Board box as fractions of the page: [x, y, width, height], top-left origin. */
export type BoardBox = [number, number, number, number];

/**
 * How the puzzle got onto a version: on the blank board the model drew, or on a panel drawn in
 * code when the model's board was missing or too small (last resort).
 */
export type WordSearchPlacementMethod = "board" | "panel";

/** What a version records (library_sheet_revisions.word_search). */
export type WordSearchRevision = {
  puzzle: WordSearchPuzzle;
  box: BoardBox;
  method: WordSearchPlacementMethod;
};

export function parseWordSearchRevision(value: unknown): WordSearchRevision | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<WordSearchRevision>;
  if (!isWordSearchPuzzle(v.puzzle)) return null;
  if (!Array.isArray(v.box) || v.box.length !== 4 || !v.box.every((n) => typeof n === "number")) return null;
  return { puzzle: v.puzzle, box: v.box as BoardBox, method: v.method === "panel" ? "panel" : "board" };
}

/** Album state as the client sees it. */
export type WordSearchAlbumState = WordSearchSettings | null;

/** Feature tag on vision_usage_events rows for word-search pages. */
export const WORD_SEARCH_COST_FEATURE = "wordSearch";

/** Answer keys per printed page (a 2 × 3 grid of small solved puzzles). */
export const WORD_KEYS_PER_PAGE = 6;

export function wordKeyPageCount(puzzles: number): number {
  return puzzles <= 0 ? 0 : Math.ceil(puzzles / WORD_KEYS_PER_PAGE);
}
