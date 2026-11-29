import type { SeekDifficulty } from "@/lib/seek/types";

/** Customer copy for the Seek & Find game book: the wizard step, the album settings and the page row. */
export const SEEK_WIZARD = {
  heading: "Make it a Seek & Find game",
  intro: "Hide little things in every page. Kids color and hunt.",
  groupLabel: "Seek & Find difficulty",
  note: "Free for now. Every item is hidden in your pages, and a page at the front lists what to find.",
  none: { title: "No game", sub: "Just coloring pages." },
  options: {
    easy: { title: "Easy", sub: "Exactly 1 hidden item on every page." },
    medium: { title: "Medium", sub: "1 to 3 hidden items on every page." },
    challenging: {
      title: "Challenging",
      sub: "Up to 3 on most pages, a few with none, and a few with up to 6.",
    },
  } satisfies Record<SeekDifficulty, { title: string; sub: string }>,
  saveFailed: "We couldn't save the game. Please try again.",
} as const;

export const SEEK_STUDIO = {
  eyebrow: "Seek & Find",
  label: "Seek & Find",
  off: "No game",
  locked: "Difficulty is set once your first page is made.",
  saved: "Game saved.",
  hiddenHere: "Hidden here:",
  notFound: "Not found on this version",
  save: "Save game",
} as const;

export function seekDifficultyLabel(difficulty: SeekDifficulty | null): string {
  return difficulty ? SEEK_WIZARD.options[difficulty].title : SEEK_WIZARD.none.title;
}
