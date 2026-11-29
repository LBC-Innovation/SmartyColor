import "server-only";
import { createImageGenerator } from "@/lib/ai/image";
import type { PhotoLayout } from "@/lib/photo/orientation";
import { toLineArtPng } from "@/lib/print/lineArt";
import { withVisionUser } from "@/lib/visionCost/context";

/**
 * Draws one Seek & Find library item: a single black-outline coloring-book object on white. The
 * result is the item's reference image (what every page and the book's front page copy), so the
 * prompt asks for plain, closed shapes that survive being hidden in a busy scene.
 */

const SQUARE_LAYOUT: PhotoLayout = { orientation: "portrait", aspectRatio: "1:1", width: 1024, height: 1024 };

export type SeekItemDrawing = { name: string; prompt?: string | null };

export function seekItemPrompt(item: SeekItemDrawing): string {
  const extra = item.prompt?.trim();
  return [
    `Draw a children's coloring-book illustration of one object: ${item.name}.`,
    extra ? `Details: ${extra}` : null,
    "Show exactly one single object, large and centered on the page, drawn in its most recognizable simple side or front view. Nothing else: no ground, no shadow, no background, no scenery, no hands, no people, no decorations around it.",
    "Style: pure black outlines on a pure white background. Medium-weight, clean, even line, the thickness of a classic children's coloring book. Every shape is a closed outline with a plain white interior so it can be colored in. No filled black areas, no gray, no shading, no hatching, no gradients, no color.",
    "Keep it simple and friendly, with a few clear inner shapes at most, so a child can recognize it at a glance even when it is small. No text, letters, numbers or logos.",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Asks the image model for the item and cleans the result to pure black on white. Returns PNG
 * bytes; the caller stores them (which also centers and pads them). Cost is attributed to
 * `adminUserId` by the image generator.
 */
export async function drawSeekItemReference(item: SeekItemDrawing, adminUserId: string | null): Promise<Buffer> {
  return withVisionUser(adminUserId, async () => {
    const generator = createImageGenerator();
    const result = await generator.generate({
      operation: "seekLibraryGenerate",
      prompt: seekItemPrompt(item),
      references: [],
      layout: SQUARE_LAYOUT,
      purpose: "lineArt",
    });
    const clean = await toLineArtPng(result.base64);
    return Buffer.from(clean, "base64");
  });
}
