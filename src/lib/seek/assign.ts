import { SEEK_PAGE_RULES, type SeekDifficulty, type SeekItem } from "@/lib/seek/types";

/**
 * Which items go on a page. Pure: no IO, so the pacing rules can be tested on their own.
 *
 * Every item appears once per book until the pool runs out, then repeats; the page's item count
 * follows the difficulty's rules (SEEK_PAGE_RULES), and for challenging books the running counts
 * keep about 1 page in 8 empty and about 1 in 10 crowded (4–6 items) however many pages there are.
 */

export type ChooseSeekItemsInput = {
  difficulty: SeekDifficulty;
  /** Approved items; may be sorted by tag, so ties are shuffled here. */
  pool: readonly SeekItem[];
  /** How many pages of this album already carry each item. */
  usedCounts: ReadonlyMap<string, number>;
  /** Pages of this album that already have their items decided (empty ones included). */
  pagesSoFar: number;
  emptyPagesSoFar: number;
  /** Pages so far with 4 or more items. */
  bigPagesSoFar: number;
  /** The album's design theme; items whose tags match its words are preferred. */
  themeText?: string | null;
  random?: () => number;
};

function pickWeighted(weights: readonly [number, number][], random: () => number): number {
  const total = weights.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [value, weight] of weights) {
    roll -= weight;
    if (roll < 0) return value;
  }
  return weights[weights.length - 1][0];
}

/** Probability of taking a "rare kind" of page (empty or crowded) now, from how far behind its share the book is. */
function catchUpChance(share: number, rareSoFar: number, pagesSoFar: number): number {
  if (share <= 0) return 0;
  const pagesAfter = pagesSoFar + 1;
  const deficit = share * pagesAfter - rareSoFar;
  // Never run ahead of the share by more than half a page; once a whole page behind, it is due.
  if (rareSoFar + 1 > share * pagesAfter + 0.5) return 0;
  return Math.min(1, Math.max(0, deficit));
}

/** How many items this page gets. */
function pageItemCount(input: ChooseSeekItemsInput, random: () => number): number {
  const rules = SEEK_PAGE_RULES[input.difficulty];
  if (input.difficulty === "easy") return rules.min;
  if (input.difficulty === "medium") {
    return pickWeighted(
      [
        [1, 45],
        [2, 40],
        [3, 15],
      ],
      random,
    );
  }
  // Challenging. The first page is never empty, so the book never opens on a blank game.
  if (input.pagesSoFar > 0) {
    if (random() < catchUpChance(rules.emptyShare, input.emptyPagesSoFar, input.pagesSoFar)) return 0;
    if (random() < catchUpChance(rules.bigShare, input.bigPagesSoFar, input.pagesSoFar)) {
      return pickWeighted(
        [
          [4, 50],
          [5, 30],
          [6, 20],
        ],
        random,
      );
    }
  }
  return pickWeighted(
    [
      [1, 35],
      [2, 40],
      [3, 25],
    ],
    random,
  );
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3);
}

function stem(word: string): string {
  return word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word;
}

/** True when one of the item's tags (or its name) shares a word with the theme. */
export function itemMatchesTheme(item: SeekItem, themeText: string | null | undefined): boolean {
  if (!themeText) return false;
  const theme = new Set(words(themeText).map(stem));
  if (theme.size === 0) return false;
  return [...item.tags, item.name].some((phrase) => words(phrase).some((word) => theme.has(stem(word))));
}

/** Ids of the items for one page, in the order they should be listed. May be empty (challenging only). */
export function chooseSeekItemsForPage(input: ChooseSeekItemsInput): string[] {
  const random = input.random ?? Math.random;
  const pool = input.pool.filter((item, index, all) => all.findIndex((other) => other.id === item.id) === index);
  if (pool.length === 0) return [];

  const wanted = Math.min(pageItemCount(input, random), pool.length);
  if (wanted <= 0) return [];

  // Lowest used count first (so each item shows once before any repeats), a theme match breaking
  // ties inside a count, and a little noise so a tag-sorted pool is not walked in order.
  const ranked = pool
    .map((item) => ({
      id: item.id,
      key:
        (input.usedCounts.get(item.id) ?? 0) -
        (itemMatchesTheme(item, input.themeText) ? 0.5 : 0) +
        random() * 0.3,
    }))
    .sort((a, b) => a.key - b.key);
  return ranked.slice(0, wanted).map((entry) => entry.id);
}

/**
 * The index of a page that holds every distinct item in the book, or null. This should not happen
 * when more than one page has items (a page with everything makes the book's list pointless).
 */
export function pageHoldingEveryItem(pages: readonly (readonly string[])[]): number | null {
  const withItems = pages.filter((items) => items.length > 0);
  if (withItems.length < 2) return null;
  const all = new Set(withItems.flat());
  if (all.size < 2) return null;
  const index = pages.findIndex((items) => new Set(items).size === all.size);
  return index >= 0 ? index : null;
}
