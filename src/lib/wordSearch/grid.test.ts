import { describe, expect, it } from "vitest";
import { buildPuzzle, countOccurrences, normalizeWord, pickWords, puzzleTitle, seededRandom, usableWords } from "@/lib/wordSearch/grid";
import { largestWhiteRect } from "@/lib/wordSearch/board";
import { gradeRules, WORD_SEARCH_GRADES, wordKeyPageCount } from "@/lib/wordSearch/types";

const CHRISTMAS = [
  "Snowflake", "mistletoe", "REINDEER", "ornament", "stocking", "chimney", "garland", "present", "sleigh",
  "wreath", "candle", "cocoa", "elf", "star", "bells", "gift", "snow", "tree", "candy cane", "gingerbread",
  "holly", "angel", "carol", "cookies", "ribbon", "toys", "mittens", "scarf", "sled", "lights",
];

describe("word search grid", () => {
  it("normalizes words to capital letters only", () => {
    expect(normalizeWord("candy cane")).toBe("CANDYCANE");
    expect(normalizeWord("Piñata!")).toBe("PINATA");
  });

  it("keeps only words that suit the reading level", () => {
    const k = usableWords(CHRISTMAS, 0);
    expect(k.every((w) => w.length >= 3 && w.length <= 5)).toBe(true);
    expect(k).toContain("STAR");
    expect(k).not.toContain("SNOWFLAKE");
  });

  for (const grade of WORD_SEARCH_GRADES) {
    it(`builds a valid puzzle for grade ${grade}`, () => {
      const random = seededRandom(`photo-1|${grade}`);
      const words = pickWords({ bank: CHRISTMAS, grade, usedCounts: new Map(), random });
      const puzzle = buildPuzzle({ words, grade, title: "CHRISTMAS WORD SEARCH", settingsKey: "k", seed: `photo-1|${grade}` });
      const rules = gradeRules(grade);
      expect(puzzle.grid).toHaveLength(rules.size);
      expect(puzzle.grid.every((row) => row.length === rules.size && /^[A-Z]+$/.test(row))).toBe(true);
      expect(puzzle.words.length).toBeGreaterThanOrEqual(3);
      for (const word of puzzle.words) expect(countOccurrences(puzzle.grid, word)).toBe(1);
      // Every placement spells its word and runs in an allowed direction.
      for (const p of puzzle.placements) {
        const spelled = [...p.word].map((_, i) => puzzle.grid[p.row + p.dr * i][p.col + p.dc * i]).join("");
        expect(spelled).toBe(p.word);
        expect(rules.directions.some(([dr, dc]) => dr === p.dr && dc === p.dc)).toBe(true);
      }
    });
  }

  it("is the same puzzle for the same seed", () => {
    const make = () => {
      const random = seededRandom("same");
      const words = pickWords({ bank: CHRISTMAS, grade: 5, usedCounts: new Map(), random });
      return buildPuzzle({ words, grade: 5, title: "T", settingsKey: "k", seed: "same" });
    };
    expect(make()).toEqual(make());
  });

  it("prefers words other pages haven't used", () => {
    const random = seededRandom("x");
    const used = new Map([["REINDEER", 3], ["SLEIGH", 3]]);
    const words = pickWords({ bank: CHRISTMAS, grade: 5, usedCounts: used, random });
    expect(words).not.toContain("REINDEER");
    expect(words).not.toContain("SLEIGH");
  });

  it("never picks a word hidden inside another picked word", () => {
    const words = pickWords({ bank: ["SNOW", "SNOWMAN", "STAR", "STARS", "TREE", "BELL"], grade: 3, usedCounts: new Map(), random: seededRandom("y") });
    for (const a of words) for (const b of words) if (a !== b) expect(b.includes(a)).toBe(false);
  });

  it("makes a short title from the theme", () => {
    expect(puzzleTitle("Christmas")).toBe("CHRISTMAS WORD SEARCH");
    expect(puzzleTitle("a really very long theme about lots of things")).toBe("WORD SEARCH");
  });

  it("counts answer-key pages, six keys per page", () => {
    expect(wordKeyPageCount(0)).toBe(0);
    expect(wordKeyPageCount(6)).toBe(1);
    expect(wordKeyPageCount(7)).toBe(2);
  });
});

describe("blank board finder", () => {
  it("finds the largest all-white rectangle", () => {
    const w = 10;
    const h = 8;
    const white = new Uint8Array(w * h).fill(0);
    for (let y = 2; y < 7; y++) for (let x = 1; x < 9; x++) white[y * w + x] = 1;
    expect(largestWhiteRect(white, w, h)).toMatchObject({ l: 1, t: 2, r: 9, b: 7, area: 40 });
  });
});
