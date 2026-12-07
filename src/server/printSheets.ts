import "server-only";
import { promisify } from "node:util";
import { deflate } from "node:zlib";
import sharp from "sharp";
import { crispInkEdges } from "@/lib/print/lineArt";
import {
  BOOK_PRINT_PPI,
  BOOK_TRIM_HEIGHT_IN,
  bookSheetPpi,
  type PageFit,
  type PageRotation,
} from "@/lib/print/pageLayout";
import type { PdfGrayImage } from "@/lib/print/pdf";

const deflateAsync = promisify(deflate);

/** Never build a page image longer than this, however oddly a sheet is fitted (two page heights at print resolution). */
const INTERIOR_MAX_PX = BOOK_TRIM_HEIGHT_IN * 2 * BOOK_PRINT_PPI;

/** At or above this gray a 1-bit pixel is paper; below it, ink. */
const INK_THRESHOLD = 128;

/**
 * Line art packed as 16 gray levels, two samples a byte, each row on its own
 * bytes. Ink and paper stay pure black and white and the soft edge between them
 * keeps 16 steps, more than a black-and-white press resolves. Mostly-white rows
 * deflate to almost nothing, so a page is about a tenth of the same page as a
 * JPEG, which had books outgrowing the storage upload limit at 16 pages.
 */
async function packGray4(pixels: Uint8Array | Buffer, width: number, height: number): Promise<PdfGrayImage> {
  const rowBytes = Math.ceil(width / 2);
  const packed = Buffer.alloc(rowBytes * height, 0xff);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const out = y * rowBytes;
    for (let x = 0; x < width; x += 2) {
      const hi = Math.round(pixels[row + x] / 17);
      const lo = x + 1 < width ? Math.round(pixels[row + x + 1] / 17) : 15;
      packed[out + (x >> 1)] = (hi << 4) | lo;
    }
  }
  // Async so pages being prepared together compress on the thread pool instead of blocking in turn.
  return { width, height, bitsPerComponent: 4, deflated: await deflateAsync(packed, { level: 9 }) };
}

/**
 * Line art as pure ink and paper, eight pixels a byte (0 ink, 1 paper), each row on its own bytes.
 * At 300 PPI a coloring page looks the same as the 16-level version and is under half its size,
 * which keeps a whole book inside the upload limit of a store's document printing.
 */
export async function packBits1(pixels: Uint8Array | Buffer, width: number, height: number): Promise<PdfGrayImage> {
  const rowBytes = Math.ceil(width / 8);
  // Start all paper (the padding bits at a row's end stay paper too) and clear the ink bits.
  const packed = Buffer.alloc(rowBytes * height, 0xff);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const out = y * rowBytes;
    for (let x = 0; x < width; x++) {
      if (pixels[row + x] < INK_THRESHOLD) packed[out + (x >> 3)] &= ~(0x80 >> (x & 7));
    }
  }
  return { width, height, bitsPerComponent: 1, deflated: await deflateAsync(packed, { level: 9 }) };
}

/**
 * An interior page as the printer wants it: grayscale (the interior prints in
 * black and white) and exactly 300 PPI at the size it is printed. A sheet with
 * fewer pixels is enlarged here with a high-quality kernel and its ink edges
 * sharpened again, which prints far cleaner than leaving the press to stretch
 * it; a larger one is reduced so the book file stays small. `bits: 1` keeps only
 * ink and paper, for files with a hard size limit.
 */
export async function prepareInteriorSheet(
  dataUrl: string,
  placement: { rotation: PageRotation; fit?: PageFit; gutterIn: number; bleedIn: number },
  options: { bits?: 1 | 4 } = {},
): Promise<PdfGrayImage> {
  const pack = options.bits === 1 ? packBits1 : packGray4;
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const upright = await sharp(Buffer.from(base64, "base64"))
    .rotate()
    .flatten({ background: "#ffffff" })
    .grayscale()
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = upright.info;
  const ppi = bookSheetPpi({
    imageWidth: width,
    imageHeight: height,
    rotationDeg: placement.rotation,
    fit: placement.fit,
    gutterIn: placement.gutterIn,
    bleedIn: placement.bleedIn,
  });
  const scale = Math.min(BOOK_PRINT_PPI / ppi, INTERIOR_MAX_PX / Math.max(width, height));

  if (Math.abs(scale - 1) <= 0.01) return pack(upright.data, width, height);
  const resized = await sharp(upright.data, { raw: { width, height, channels: 1 } })
    .resize(Math.round(width * scale), Math.round(height * scale), { kernel: "lanczos3" })
    // Resizing hands raw single-channel input back as three-channel sRGB; keep it one gray channel.
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pixels = scale > 1 ? crispInkEdges(new Uint8Array(resized.data)) : resized.data;
  return pack(pixels, resized.info.width, resized.info.height);
}

/**
 * A sheet for a home-printed PDF (an email attachment): gray, no more than `maxPx` on its long
 * side, packed like the interior pages so a whole album stays a small attachment.
 */
export async function compactGraySheet(dataUrl: string, maxPx: number): Promise<PdfGrayImage> {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const out = await sharp(Buffer.from(base64, "base64"))
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize(maxPx, maxPx, { fit: "inside", withoutEnlargement: true, kernel: "lanczos3" })
    .grayscale()
    // Resizing can hand back three channels; keep it one gray channel for packGray4.
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });
  return packGray4(out.data, out.info.width, out.info.height);
}

/**
 * A color cover re-encoded for a size-limited file: same pixels, a JPEG quality a store print
 * can't tell from the original. Kept only when it is actually smaller.
 */
export async function compactCoverJpeg(jpeg: Uint8Array): Promise<Uint8Array> {
  const out = await sharp(jpeg)
    .flatten({ background: "#ffffff" })
    .toColorspace("srgb")
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
  return out.length < jpeg.length ? new Uint8Array(out) : jpeg;
}
