import { describe, expect, it } from "vitest";
import { buildPhotoColoringPrompt } from "@/lib/ai/prompts";
import { inferPhotoLayout } from "@/lib/photo/orientation";
import { defaultPrintPrefs } from "@/lib/print/settings";

// The word theme only picks the puzzle's words. The drawing follows the album's design theme alone,
// so a Word Search page in an album with no design theme is an unthemed scene.
const layout = inferPhotoLayout(3000, 4000);
const seekItems = [{ index: 1, name: "teapot" }];

describe("Word Search page prompts", () => {
  it("draw an unthemed scene when the album has no design theme", () => {
    const prompt = buildPhotoColoringPrompt(defaultPrintPrefs, layout, undefined, null, undefined, null, true);
    expect(prompt).toContain("THE PUZZLE BOARD");
    expect(prompt).toContain("THE WORLD: grown from the photo's own setting.");
    expect(prompt).not.toContain("Theme:");
    expect(prompt).not.toMatch(/words are about/i);
  });

  it("draw the design theme's world when the album has one", () => {
    const prompt = buildPhotoColoringPrompt(defaultPrintPrefs, layout, undefined, "pirates", undefined, null, true);
    expect(prompt).toContain('Theme: "pirates"');
    expect(prompt).not.toMatch(/words are about/i);
  });

  it("keep a Seek & Find page with a puzzle board free of any word theme", () => {
    const prompt = buildPhotoColoringPrompt(defaultPrintPrefs, layout, undefined, null, seekItems, "medium", true);
    expect(prompt).toContain("THE PUZZLE BOARD");
    expect(prompt).toContain("THE WORLD: grow it from the photo's own setting.");
    expect(prompt).not.toMatch(/words are about/i);
  });
});
