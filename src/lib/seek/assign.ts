import { SEEK_PAGE_RULES, type SeekDifficulty, type SeekItem } from "@/lib/seek/types";

/**
 * Which items go on a page. Pure: no IO, so the pacing rules can be tested on their own.
 *
 * Every page of a book gets the same number of items (SEEK_PAGE_RULES), so the game is spread
 * evenly through the book: no crowded pages and no empty ones. Each item appears once per book
 * until the pool runs out, then the least-used items repeat. A page never holds the same item twice.
 */

export type ChooseSeekItemsInput = {
  difficulty: SeekDifficulty;
  /** Approved items; may be sorted by tag, so ties are shuffled here. */
  pool: readonly SeekItem[];
  /** How many pages of this album already carry each item. */
  usedCounts: ReadonlyMap<string, number>;
  /** The album's design theme; items whose tags match its words are preferred. */
  themeText?: string | null;
  random?: () => number;
};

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

/** Ids of the items for one page, in the order they should be listed. Distinct; empty only when the pool is. */
export function chooseSeekItemsForPage(input: ChooseSeekItemsInput): string[] {
  const random = input.random ?? Math.random;
  // One entry per item, so a page can never be given the same item twice.
  const pool = input.pool.filter((item, index, all) => all.findIndex((other) => other.id === item.id) === index);
  if (pool.length === 0) return [];

  const wanted = Math.min(SEEK_PAGE_RULES[input.difficulty].perPage, pool.length);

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
