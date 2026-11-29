import { generateText, Output } from "ai";
import { google } from "@ai-sdk/google";
import sharp from "sharp";
import { z } from "zod";
import { googleSafety } from "@/lib/ai/image/gemini";
import { trackVisionGenerateText } from "@/lib/visionCost/trackGenerateText";
import type { SeekCheckEntry, SeekItemWithImage } from "@/lib/seek/types";

/**
 * Seek & Find vision check: is each hidden item really on the finished page, and does it look
 * like its reference design? Uses the same Gemini text+vision path as the other helpers, with
 * its cost logged as "seekVerify".
 */

const verifyModel = process.env.GEMINI_MODEL?.trim() || "gemini-3.6-flash";

/** Longest edge sent to the checker: enough to see small items, cheap on tokens. */
const SHEET_EDGE = 1280;
const ITEM_EDGE = 384;
/** Largest share of the page a single item's box may cover before it is not believed. */
const MAX_BOX_AREA = 0.25;

const verifySchema = z.object({
  items: z.array(
    z.object({
      index: z.number().int(),
      found: z.boolean(),
      matchesReference: z.boolean(),
      /** [ymin, xmin, ymax, xmax] on a 0-1000 scale, the box format Gemini returns most reliably. */
      box_2d: z.array(z.number()),
    }),
  ),
});

/** Same rule as createColoringAI: the stub is used when asked for or when there is no key. */
function usingStubProvider(): boolean {
  const provider = (process.env.AI_PROVIDER ?? "gemini").toLowerCase();
  return provider === "stub" || !process.env.GOOGLE_GENERATIVE_AI_API_KEY;
}

function notFound(item: SeekItemWithImage): SeekCheckEntry {
  return { itemId: item.id, found: false, box: null, method: "drawn" };
}

async function shrink(base64: string, edge: number, mediaType: string): Promise<{ data: string; mediaType: string }> {
  try {
    const bytes = await sharp(Buffer.from(base64, "base64"))
      .flatten({ background: "#ffffff" })
      .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
      .png({ compressionLevel: 6 })
      .toBuffer();
    return { data: bytes.toString("base64"), mediaType: "image/png" };
  } catch {
    return { data: base64, mediaType };
  }
}

/** [ymin, xmin, ymax, xmax] on 0..1000 to [x, y, w, h] on 0..1; null when it is not a usable box. */
function toBox(raw: number[]): [number, number, number, number] | null {
  if (raw.length !== 4 || raw.some((n) => !Number.isFinite(n))) return null;
  const clamp = (n: number) => Math.min(1, Math.max(0, n / 1000));
  const [ymin, xmin, ymax, xmax] = raw.map(clamp);
  const w = xmax - xmin;
  const h = ymax - ymin;
  if (w <= 0.005 || h <= 0.005) return null;
  // An item is a small object; a box over a quarter of the page is the model boxing the scene.
  if (w * h > MAX_BOX_AREA) return null;
  return [xmin, ymin, w, h];
}

/**
 * What the check says. `ok: false` means the check itself could not run or be read (API error,
 * safety block, unparseable answer): every entry is then "not found" but that says nothing about
 * the page, so the caller must not spend a redraw on it. `ok: true` means the model answered, and
 * a "not found" is a genuine miss.
 */
export type SeekVerifyResult = { ok: boolean; entries: SeekCheckEntry[] };

/**
 * One entry per item, in the order given. An item counts as found only when it is visible AND
 * matches its reference design, with a believable box; anything the model answers as missing is a
 * genuine miss (the caller redraws or composites it).
 */
export async function verifySeekItems(input: {
  sheetBase64: string;
  items: SeekItemWithImage[];
}): Promise<SeekVerifyResult> {
  const { items } = input;
  if (items.length === 0) return { ok: true, entries: [] };
  // Nothing to check against in the stub: report every item as found.
  if (usingStubProvider()) {
    return {
      ok: true,
      entries: items.map((item) => ({
        itemId: item.id,
        found: true,
        box: [0.1, 0.1, 0.12, 0.12] as [number, number, number, number],
        method: "drawn" as const,
      })),
    };
  }
  const failed: SeekVerifyResult = { ok: false, entries: items.map(notFound) };

  try {
    const sheet = await shrink(input.sheetBase64, SHEET_EDGE, "image/png");
    const content: Array<
      { type: "text"; text: string } | { type: "file"; data: string; mediaType: string }
    > = [
      {
        type: "text",
        text: `You check a children's coloring page for a search-and-find game. First comes the PAGE, then one REFERENCE image per hidden item. For each item decide:
- found: true only if that object is clearly drawn on the PAGE as a separate, fully visible object (not a stray scribble, not part of something else).
- matchesReference: true only if what is drawn on the PAGE is the same design as the item's REFERENCE image (same kind of object and the same distinctive features; size and angle may differ).
- box_2d: where it is on the PAGE as [ymin, xmin, ymax, xmax] on a 0 to 1000 scale. Use [0,0,0,0] when it is not found.
Answer for every item number, even when it is missing.`,
      },
      { type: "text", text: "PAGE:" },
      { type: "file", data: sheet.data, mediaType: sheet.mediaType },
    ];
    for (const [i, item] of items.entries()) {
      const ref = await shrink(item.base64, ITEM_EDGE, item.mediaType);
      content.push({ type: "text", text: `REFERENCE for item #${i + 1} (${item.name}):` });
      content.push({ type: "file", data: ref.data, mediaType: ref.mediaType });
    }

    const result = await trackVisionGenerateText("seekVerify", {
      model: google(verifyModel),
      messages: [{ role: "user", content }],
      output: Output.object({ schema: verifySchema }),
      providerOptions: googleSafety,
    } as Parameters<typeof generateText>[0]);

    // A safety block or an answer that could not be read says nothing about the page.
    if (result.finishReason === "content-filter") return failed;
    const output = result.output as z.infer<typeof verifySchema> | undefined;
    if (!output || output.items.length === 0) return failed;
    const byIndex = new Map(output.items.map((entry) => [entry.index, entry]));
    const entries = items.map((item, i): SeekCheckEntry => {
      const answer = byIndex.get(i + 1);
      const box = answer ? toBox(answer.box_2d) : null;
      if (!answer || !answer.found || !answer.matchesReference || !box) return notFound(item);
      return { itemId: item.id, found: true, box, method: "drawn" };
    });
    return { ok: true, entries };
  } catch (error) {
    // A check that cannot run is reported as failed, never silently trusted.
    console.warn(JSON.stringify({ level: "warn", message: "seek verify failed", error: error instanceof Error ? error.message : String(error) }));
    return failed;
  }
}
