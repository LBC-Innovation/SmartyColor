import type { SeekDifficulty } from "@/lib/seek/types";

/** Customer copy for the Seek & Find game book: the wizard step, the album settings and the page row. */
export const SEEK_WIZARD = {
  heading: "Make it a Seek & Find game",
  intro: "Every page becomes a busy hidden-picture scene starring your people. Kids color and hunt.",
  groupLabel: "Seek & Find difficulty",
  note: "Free for now. Every item is hidden in your pages, and a page at the front lists what to find.",
  none: { title: "No game", sub: "Just coloring pages." },
  options: {
    easy: { title: "Easy", sub: "1 hidden item on every page, tucked in for little hunters." },
    medium: { title: "Medium", sub: "2 hidden items on every page, blended into the scene." },
    challenging: {
      title: "Challenging",
      sub: "3 hidden items on every page, cleverly camouflaged.",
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
