import sharp, { type OverlayOptions } from "sharp";
import type { SeekCheckEntry, SeekItemWithImage } from "@/lib/seek/types";

/**
 * Last resort for a hidden item the image model would not draw: paste the item's own reference
 * drawing onto the finished sheet. Runs on the final line-art page, after the line-art cleanup,
 * so the pasted lines are never run through the speck and fill filters (which could eat a small
 * item) and stay exactly as crisp as the reference.
 */

/**
 * Item size as a share of the page width, per item (a little variety so pastes do not look
 * stamped). Kept small: a big paste in the emptiest spot is the first thing a player sees.
 */
const MIN_WIDTH_SHARE = 0.07;
const MAX_WIDTH_SHARE = 0.09;
/** Coarse grid the page is measured on. */
const GRID = 32;
/** Page margin kept clear, as a share of the page. */
const MARGIN = 0.04;
/** The middle of the page, where faces usually are; ink here counts extra so items go elsewhere. */
const CENTER = { x0: 0.22, x1: 0.78, y0: 0.12, y1: 0.7 };
const CENTER_PENALTY = 3;

type Placement = { gx: number; gy: number; gw: number; gh: number; score: number };

/** Ink per grid cell (0..1), measured on a small copy of the page. */
async function inkGrid(sheet: Buffer): Promise<Float32Array> {
  const { data } = await sharp(sheet)
    .flatten({ background: "#ffffff" })
    .greyscale()
    .resize(GRID * 8, GRID * 8, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const cells = new Float32Array(GRID * GRID);
  const side = GRID * 8;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (data[y * side + x] < 160) cells[Math.floor(y / 8) * GRID + Math.floor(x / 8)] += 1 / 64;
    }
  }
  return cells;
}

/** The emptiest window of gw x gh cells, weighing the page centre heavier. Cells in `taken` are off limits. */
function emptiestWindow(cells: Float32Array, gw: number, gh: number, taken: Uint8Array, random: () => number): Placement | null {
  const margin = Math.ceil(MARGIN * GRID);
  let best: Placement | null = null;
  for (let gy = margin; gy + gh <= GRID - margin; gy++) {
    for (let gx = margin; gx + gw <= GRID - margin; gx++) {
      let score = 0;
      let blocked = false;
      for (let y = gy; y < gy + gh && !blocked; y++) {
        for (let x = gx; x < gx + gw; x++) {
          if (taken[y * GRID + x]) {
            blocked = true;
            break;
          }
          const inCenter =
            (x + 0.5) / GRID >= CENTER.x0 &&
            (x + 0.5) / GRID <= CENTER.x1 &&
            (y + 0.5) / GRID >= CENTER.y0 &&
            (y + 0.5) / GRID <= CENTER.y1;
          score += cells[y * GRID + x] * (inCenter ? CENTER_PENALTY : 1);
        }
      }
      if (blocked) continue;
      score += random() * 0.05;
      if (!best || score < best.score) best = { gx, gy, gw, gh, score };
    }
  }
  return best;
}

/**
 * Paste each item onto the sheet. Returns the new PNG and one entry per item (method "composited",
 * with the box it was placed at); an item whose image cannot be used comes back found: false.
 */
export async function compositeSeekItems(input: {
  sheetBase64: string;
  items: SeekItemWithImage[];
  random?: () => number;
}): Promise<{ base64: string; entries: SeekCheckEntry[] }> {
  const random = input.random ?? Math.random;
  const sheet = Buffer.from(input.sheetBase64, "base64");
  const meta = await sharp(sheet).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) {
    return {
      base64: input.sheetBase64,
      entries: input.items.map((item) => ({ itemId: item.id, found: false, box: null, method: "composited" as const })),
    };
  }

  const cells = await inkGrid(sheet);
  const taken = new Uint8Array(GRID * GRID);
  const overlays: OverlayOptions[] = [];
  const entries: SeekCheckEntry[] = [];

  for (const item of input.items) {
    const failed: SeekCheckEntry = { itemId: item.id, found: false, box: null, method: "composited" };
    try {
      const target = Math.round(width * (MIN_WIDTH_SHARE + random() * (MAX_WIDTH_SHARE - MIN_WIDTH_SHARE)));
      const angle = (random() * 2 - 1) * 22;
      // Trim the reference's blank margin so the size is the object's, then set it on white.
      const trimmed = await sharp(Buffer.from(item.base64, "base64"))
        .flatten({ background: "#ffffff" })
        .trim({ background: "#ffffff", threshold: 40 })
        .toBuffer();
      const scaled = await sharp(trimmed)
        .resize({ width: target, height: target, fit: "inside", kernel: "lanczos3" })
        .greyscale()
        // Small copies of fine lines go pale; pull them back toward black ink.
        .linear(1.5, -70)
        .rotate(angle, { background: "#ffffff" })
        .png()
        .toBuffer({ resolveWithObject: true });

      const gw = Math.min(GRID, Math.ceil((scaled.info.width / width) * GRID) + 1);
      const gh = Math.min(GRID, Math.ceil((scaled.info.height / height) * GRID) + 1);
      const spot = emptiestWindow(cells, gw, gh, taken, random);
      if (!spot) {
        entries.push(failed);
        continue;
      }
      for (let y = spot.gy; y < spot.gy + gh; y++) for (let x = spot.gx; x < spot.gx + gw; x++) taken[y * GRID + x] = 1;

      // Centre the item in its window.
      const left = Math.round(((spot.gx + gw / 2) / GRID) * width - scaled.info.width / 2);
      const top = Math.round(((spot.gy + gh / 2) / GRID) * height - scaled.info.height / 2);
      overlays.push({
        input: scaled.data,
        left: Math.max(0, Math.min(width - scaled.info.width, left)),
        top: Math.max(0, Math.min(height - scaled.info.height, top)),
        // Multiply keeps the page's own lines and only adds the item's ink, so no white box.
        blend: "multiply",
      });
      const x = Math.max(0, Math.min(width - scaled.info.width, left));
      const y = Math.max(0, Math.min(height - scaled.info.height, top));
      entries.push({
        itemId: item.id,
        found: true,
        box: [x / width, y / height, scaled.info.width / width, scaled.info.height / height],
        method: "composited",
      });
    } catch {
      entries.push(failed);
    }
  }

  if (overlays.length === 0) return { base64: input.sheetBase64, entries };
  const out = await sharp(sheet).flatten({ background: "#ffffff" }).composite(overlays).png().toBuffer();
  return { base64: out.toString("base64"), entries };
}
