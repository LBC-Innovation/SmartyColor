import { gradeRules, type WordPlacement, type WordSearchGrade, type WordSearchPuzzle } from "@/lib/wordSearch/types";

/**
 * Builds a page's puzzle in code: picks words from the album's bank, places them, fills the rest,
 * and checks that every word can be found exactly once. Pure and seeded, so the same photo and
 * bank always give the same puzzle.
 */

/** Filler letters: common ones, so no word stands out; J, Q, X and Z never appear as filler. */
const FILLER = "AAABCDEEEEFGHIIILLMNNOOOPRRSSSTTTUUWY";

/** mulberry32: a small seeded random number generator. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Capital letters only; anything else ("ice cream", "elf's") is dropped or squeezed. */
export function normalizeWord(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
}

/** Words from the bank that suit the grade, distinct, and none hiding inside another. */
export function usableWords(bank: readonly string[], grade: WordSearchGrade): string[] {
  const rules = gradeRules(grade);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of bank) {
    const word = normalizeWord(raw);
    if (word.length < rules.minLength || word.length > Math.min(rules.maxLength, rules.size)) continue;
    if (seen.has(word)) continue;
    seen.add(word);
    out.push(word);
  }
  return out;
}

function shuffle<T>(values: T[], random: () => number): T[] {
  const a = [...values];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Picks a page's words: least-used first (so pages of one album differ), then shuffled. */
export function pickWords(input: {
  bank: readonly string[];
  grade: WordSearchGrade;
  usedCounts: ReadonlyMap<string, number>;
  random: () => number;
}): string[] {
  const rules = gradeRules(input.grade);
  const candidates = shuffle(usableWords(input.bank, input.grade), input.random).sort(
    (a, b) => (input.usedCounts.get(a) ?? 0) - (input.usedCounts.get(b) ?? 0),
  );
  const chosen: string[] = [];
  for (const word of candidates) {
    if (chosen.length >= rules.words) break;
    // A word inside another chosen word (CAT in CATERPILLAR) would be found twice.
    if (chosen.some((other) => other.includes(word) || word.includes(other))) continue;
    chosen.push(word);
  }
  return chosen;
}

const ALL_DIRECTIONS: [number, number][] = [
  [0, 1], [1, 0], [1, 1], [-1, 1], [0, -1], [-1, 0], [-1, -1], [1, -1],
];

/** How many times a word can be read in the grid, in any of the 8 directions. */
export function countOccurrences(grid: readonly string[], word: string): number {
  const n = grid.length;
  let count = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (grid[r][c] !== word[0]) continue;
      for (const [dr, dc] of ALL_DIRECTIONS) {
        let ok = true;
        for (let i = 1; i < word.length; i++) {
          const rr = r + dr * i;
          const cc = c + dc * i;
          if (rr < 0 || cc < 0 || rr >= n || cc >= n || grid[rr][cc] !== word[i]) {
            ok = false;
            break;
          }
        }
        if (ok) count++;
      }
    }
  }
  // A one-letter-symmetric word (a palindrome) reads twice from the same cells; count it once.
  const reversed = [...word].reverse().join("");
  return reversed === word ? count / 2 : count;
}

function tryBuild(words: string[], grade: WordSearchGrade, random: () => number): { grid: string[]; placements: WordPlacement[] } | null {
  const rules = gradeRules(grade);
  const n = rules.size;
  const cells: (string | null)[][] = Array.from({ length: n }, () => Array<string | null>(n).fill(null));
  const placements: WordPlacement[] = [];
  // Longest first: they are hardest to fit.
  for (const word of [...words].sort((a, b) => b.length - a.length)) {
    const options: WordPlacement[] = [];
    for (const [dr, dc] of rules.directions) {
      for (let row = 0; row < n; row++) {
        for (let col = 0; col < n; col++) {
          const endR = row + dr * (word.length - 1);
          const endC = col + dc * (word.length - 1);
          if (endR < 0 || endC < 0 || endR >= n || endC >= n) continue;
          let fits = true;
          for (let i = 0; i < word.length; i++) {
            const at = cells[row + dr * i][col + dc * i];
            if (at !== null && at !== word[i]) {
              fits = false;
              break;
            }
          }
          if (fits) options.push({ word, row, col, dr, dc });
        }
      }
    }
    if (options.length === 0) return null;
    const pick = options[Math.floor(random() * options.length)];
    for (let i = 0; i < word.length; i++) cells[pick.row + pick.dr * i][pick.col + pick.dc * i] = word[i];
    placements.push(pick);
  }
  const grid = cells.map((row) => row.map((ch) => ch ?? FILLER[Math.floor(random() * FILLER.length)]).join(""));
  // Filler can spell a word by accident; such a grid is thrown away.
  if (!words.every((word) => countOccurrences(grid, word) === 1)) return null;
  return { grid, placements };
}

/**
 * The puzzle for one page. Throws when the words can't be placed (the caller asks the bank for
 * other words), which in practice only happens with very long words in a small grid.
 */
export function buildPuzzle(input: {
  words: string[];
  grade: WordSearchGrade;
  title: string;
  settingsKey: string;
  seed: string;
}): WordSearchPuzzle {
  const random = seededRandom(input.seed);
  let words = [...input.words];
  for (let attempt = 0; attempt < 200; attempt++) {
    const built = tryBuild(words, input.grade, random);
    if (built) {
      // The word bank prints in the order the words were picked; placements follow it.
      const placements = words.map((w) => built.placements.find((p) => p.word === w)!);
      return {
        version: 1,
        title: input.title,
        grade: input.grade,
        grid: built.grid,
        words,
        placements,
        settingsKey: input.settingsKey,
      };
    }
    // Every 40 failed tries, drop the longest word: the grid is too crowded for this set.
    if (attempt % 40 === 39 && words.length > 3) {
      const longest = words.reduce((a, b) => (b.length > a.length ? b : a));
      words = words.filter((w) => w !== longest);
    }
  }
  throw new Error("Could not fit the words into the puzzle.");
}

/** Short page title from the theme: "Christmas" → "CHRISTMAS WORD SEARCH". */
export function puzzleTitle(theme: string): string {
  const words = theme
    .replace(/[^A-Za-z0-9 '&-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  // Only a short theme ("Christmas", "Under the sea") becomes the title; a sentence would be cut mid-thought.
  const short = words.join(" ").toUpperCase();
  return short && words.length <= 3 && short.length <= 18 ? `${short} WORD SEARCH` : "WORD SEARCH";
}
