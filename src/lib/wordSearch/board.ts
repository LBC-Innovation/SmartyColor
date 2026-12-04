import sharp from "sharp";
import type { BoardBox } from "@/lib/wordSearch/types";

/**
 * Finds the blank board the image model drew: the largest all-white rectangle on the page, which
 * must be big enough and roughly centred to hold a puzzle. Measured on a small copy of the page.
 */

const MEASURE_WIDTH = 400;
/** Brighter than this counts as white paper. */
const WHITE = 200;

/** What a usable board must be, as shares of the page. */
const MIN_AREA = 0.15;
const MIN_WIDTH = 0.45;
const MIN_HEIGHT = 0.22;
/** Inset from the found edges, so letters never touch the board's border. */
const INSET = 0.012;

export type BoardFind = { box: BoardBox; area: number } | null;

/** Largest all-white axis-aligned rectangle (histogram-of-heights method). */
export function largestWhiteRect(
  white: Uint8Array,
  w: number,
  h: number,
): { l: number; t: number; r: number; b: number; area: number } {
  const heights = new Int32Array(w);
  let best = { l: 0, t: 0, r: 0, b: 0, area: 0 };
  const stack: [number, number][] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) heights[x] = white[y * w + x] ? heights[x] + 1 : 0;
    stack.length = 0;
    for (let x = 0; x <= w; x++) {
      const v = x < w ? heights[x] : 0;
      let start = x;
      while (stack.length && stack[stack.length - 1][1] >= v) {
        const [sx, sh] = stack.pop()!;
        const area = sh * (x - sx);
        if (area > best.area) best = { l: sx, t: y - sh + 1, r: x, b: y + 1, area };
        start = sx;
      }
      stack.push([start, v]);
    }
  }
  return best;
}

/** The board on a finished sheet, or null when there is no usable blank board. */
export async function findBlankBoard(sheetBase64: string): Promise<BoardFind> {
  const { data, info } = await sharp(Buffer.from(sheetBase64, "base64"))
    .flatten({ background: "#ffffff" })
    .greyscale()
    .resize({ width: MEASURE_WIDTH })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const white = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) white[i] = data[i] > WHITE ? 1 : 0;
  const rect = largestWhiteRect(white, w, h);
  const bw = (rect.r - rect.l) / w;
  const bh = (rect.b - rect.t) / h;
  const area = bw * bh;
  const centerX = (rect.l + rect.r) / 2 / w;
  if (area < MIN_AREA || bw < MIN_WIDTH || bh < MIN_HEIGHT || centerX < 0.3 || centerX > 0.7) return null;
  return {
    box: [rect.l / w + INSET, rect.t / h + INSET, bw - INSET * 2, bh - INSET * 2],
    area,
  };
}

/** Where the code-drawn panel goes when the model's board can't be used. */
export function fallbackPanel(orientation: "portrait" | "landscape"): BoardBox {
  return orientation === "landscape" ? [0.2, 0.4, 0.6, 0.56] : [0.07, 0.5, 0.86, 0.46];
}
