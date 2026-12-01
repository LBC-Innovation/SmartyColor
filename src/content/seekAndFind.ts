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
  turnOff: "Turn off the game",
  turnOffConfirmTitle: "Turn off Seek & Find?",
  turnOffConfirmBody:
    "Your book will no longer have the list of things to find. Pages you've already made keep their hidden items until you redraw them. Once it's off, the game can't be turned back on for this album.",
  turnOffConfirm: "Yes, turn it off",
  turnOffCancel: "Keep the game",
  turnedOff: "Game turned off. New pages won't hide anything.",
  offNote: "The game is off for this album.",
} as const;

/** "Redraw all pages": makes a fresh version of every page with the album's current settings. */
export const REDRAW_ALL = {
  heading: "Redraw all pages",
  intro: "Make a new version of every page with this album's current settings.",
  afterGameOff: (pages: number) =>
    `${pages} ${pages === 1 ? "page still has" : "pages still have"} hidden items. Redraw to get plain coloring pages.`,
  afterThemeOff: "Theme removed. Pages you've already made are still in the old theme until you redraw them.",
  button: (pages: number) => `Redraw ${pages} ${pages === 1 ? "page" : "pages"}…`,
  confirmTitle: "Redraw every page?",
  confirmCharge: (pages: number, cost: string) =>
    `We'll redraw ${pages} ${pages === 1 ? "page" : "pages"} and take ${cost} from your wallet.`,
  confirmIncluded: (pages: number) =>
    `We'll redraw ${pages} ${pages === 1 ? "page" : "pages"}. They're included with your code, so nothing comes out of your wallet.`,
  confirmBalance: (balance: string) => `Your wallet has ${balance}.`,
  confirmKeep: "Your current pages stay as earlier versions you can switch back to.",
  confirm: (cost: string) => `Redraw and pay ${cost}`,
  confirmFree: "Redraw pages",
  cancel: "Not now",
  short: (shortfall: string) => `Your wallet is ${shortfall} short for this.`,
  addCredit: "Add to wallet",
  started: (pages: number) => `Redrawing ${pages} ${pages === 1 ? "page" : "pages"}. They'll appear as they finish.`,
  busy: "Pages are being made right now. Try again once they're done.",
  openAlbum: "Open the album to redraw its pages.",
} as const;

export function seekDifficultyLabel(difficulty: SeekDifficulty | null): string {
  return difficulty ? SEEK_WIZARD.options[difficulty].title : SEEK_WIZARD.none.title;
}
