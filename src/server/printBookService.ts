import "server-only";
import sharp from "sharp";
import type { ApiResult } from "@/lib/api/types";
import type { DigitalBookPage } from "@/lib/orders/types";
import { getBookBinding, type BookBindingId } from "@/lib/print/bookBindings";
import {
  COVER_FRONT_HEIGHT_IN,
  COVER_FRONT_WIDTH_IN,
  COVER_PRINT_PPI,
  type BookCoverDesign,
} from "@/lib/print/bookCover";
import { buildCoverPdf } from "@/lib/print/coverPdf";
import { findUnembeddedFonts } from "@/lib/print/pdfFonts";
import { BOOK_BLEED_IN, bookGutterIn } from "@/lib/print/pageLayout";
import { buildPdf, parsePages } from "@/server/digitalBookService";
import { preparePhotoLinkForOrder } from "@/server/bookPhotoLinksService";
import { prepareInteriorSheet } from "@/server/printSheets";
import { prepareSeekForOrder } from "@/server/seekAnswerKeysService";
import { createSignedUpload, getObjectBytes, libraryPaths, putObject, removeObjects } from "@/server/storage/libraryFiles";
import { failSignedUpload, startSignedUpload } from "@/server/storage/fileAudit";
import { makeThumbnail } from "@/server/storage/libraryThumbs";

/** Everything for one print order lives under the customer's own folder. */
export const printOrderPaths = {
  coverFront: (userId: string, orderId: string) => `${userId}/_orders/${orderId}/cover-front.jpg`,
  interiorPdf: (userId: string, orderId: string) => `${userId}/_orders/${orderId}/interior.pdf`,
  coverPdf: (userId: string, orderId: string) => `${userId}/_orders/${orderId}/cover.pdf`,
};

/** A page manifest that satisfies the binding's page rules, or why it doesn't. */
export function parsePrintPages(input: unknown, bindingId: BookBindingId): ApiResult<DigitalBookPage[]> {
  const binding = getBookBinding(bindingId);
  const pages = parsePages(input, binding.maxPages);
  if (!pages) {
    return { data: null, error: { message: "Add at least one coloring page to the book.", code: "INVALID_PAGES" } };
  }
  if (pages.length < binding.minPages || pages.length % binding.pageMultiple !== 0) {
    return {
      data: null,
      error: { message: `A ${binding.shortLabel.toLowerCase()} book can't have ${pages.length} pages.`, code: "INVALID_PAGES" },
    };
  }
  return { data: pages, error: null };
}

export async function createCoverFrontUpload(userId: string, orderId: string) {
  const cover = printOrderPaths.coverFront(userId, orderId);
  // A new cover is on its way: drop the old one's thumbnail so the order list makes a fresh one.
  await removeObjects([libraryPaths.thumb(cover)], { actorId: userId, source: "replaced" }).catch(() => {});
  try {
    const upload = await createSignedUpload(cover);
    // No register step follows: the admin report counts it done once the file is in storage.
    await startSignedUpload({ path: cover, uploadId: orderId, actorId: userId });
    return upload;
  } catch (e) {
    await failSignedUpload({ path: cover, actorId: userId, error: e });
    throw e;
  }
}

/** The uploaded front cover, checked and re-encoded as a plain sRGB JPEG at print size. */
async function loadCoverFront(userId: string, orderId: string): Promise<ApiResult<Uint8Array>> {
  let bytes: Buffer;
  try {
    bytes = (await getObjectBytes(printOrderPaths.coverFront(userId, orderId))).bytes;
  } catch {
    return { data: null, error: { message: "This book doesn't have a cover yet.", code: "COVER_REQUIRED" } };
  }
  // The cover is final now: make the order list's thumbnail while the bytes are in hand.
  const coverPath = printOrderPaths.coverFront(userId, orderId);
  void makeThumbnail(bytes)
    .then((thumb) => putObject(libraryPaths.thumb(coverPath), thumb, "image/webp"))
    .catch(() => {});
  try {
    const meta = await sharp(bytes).metadata();
    const ratio = (meta.width ?? 0) / (meta.height ?? 1);
    if (Math.abs(ratio - COVER_FRONT_WIDTH_IN / COVER_FRONT_HEIGHT_IN) > 0.01) {
      return { data: null, error: { message: "The cover image is the wrong shape. Please design the cover again.", code: "COVER_INVALID" } };
    }
    const jpeg = await sharp(bytes)
      .resize(COVER_FRONT_WIDTH_IN * COVER_PRINT_PPI, COVER_FRONT_HEIGHT_IN * COVER_PRINT_PPI, { fit: "fill" })
      .flatten({ background: "#ffffff" })
      .toColorspace("srgb")
      .jpeg({ quality: 92 })
      .toBuffer();
    return { data: jpeg, error: null };
  } catch {
    return { data: null, error: { message: "The cover image couldn't be read. Please design the cover again.", code: "COVER_INVALID" } };
  }
}

/**
 * Build and store the two files the printer needs: the interior (one PDF page
 * per printed side) and the cover spread. A framed book never reaches the page
 * edge, so its interior is at trim size and Lulu adds the bleed itself; an
 * edge-to-edge book is 8.75 × 11.25″ with the bleed drawn in, as Lulu requires.
 */
export async function buildPrintFiles(input: {
  userId: string;
  orderId: string;
  bindingId: BookBindingId;
  pages: DigitalBookPage[];
  cover: BookCoverDesign;
}): Promise<ApiResult<{ interiorPdfPath: string; coverPdfPath: string }>> {
  const gutterIn = bookGutterIn(input.bindingId, input.pages.length);
  const bleedIn = input.pages.some((p) => p.kind === "photo" && p.fit === "full") ? BOOK_BLEED_IN : 0;
  // Seek & Find: the front pages are built here from the order's own frozen pages (never from the
  // browser), and the order's answer key is made or found so the printed QR code is the final one.
  const seek = await prepareSeekForOrder({ userId: input.userId, orderId: input.orderId, pages: input.pages });
  if (seek.error) return { data: null, error: seek.error };
  const [front, interior, photosQrUrl] = await Promise.all([
    loadCoverFront(input.userId, input.orderId),
    buildPdf(input.userId, input.pages, {
      gutterIn,
      bleedIn,
      seek: seek.data,
      prepareSheet: (dataUrl, page) =>
        prepareInteriorSheet(dataUrl, { rotation: page.rotation, fit: page.fit, gutterIn, bleedIn }),
    }),
    // The back cover's QR code to the book's photos page; null prints the back without it.
    preparePhotoLinkForOrder({ userId: input.userId, orderId: input.orderId, pages: input.pages }),
  ]);
  if (front.error) return { data: null, error: front.error };
  if (interior.error) return { data: null, error: interior.error };

  try {
    const cover = await buildCoverPdf({
      frontJpeg: front.data!,
      bindingId: input.bindingId,
      pageCount: input.pages.length,
      backgroundColor: input.cover.backgroundColor,
      photosQrUrl,
    });
    // Lulu rejects any file with a font that isn't embedded, so catch that here, before upload.
    for (const [label, bytes] of [["interior", interior.data!], ["cover", cover]] as const) {
      const unembedded = await findUnembeddedFonts(bytes);
      if (unembedded.length > 0) {
        console.error(`[print] ${label} PDF has unembedded fonts: ${unembedded.join(", ")}`);
        return {
          data: null,
          error: {
            message: "The print files couldn't be prepared because of a font problem. Please contact support.",
            code: "PRINT_FONTS_NOT_EMBEDDED",
          },
        };
      }
    }
    const interiorPdfPath = printOrderPaths.interiorPdf(input.userId, input.orderId);
    const coverPdfPath = printOrderPaths.coverPdf(input.userId, input.orderId);
    await Promise.all([
      putObject(interiorPdfPath, interior.data!, "application/pdf", { actorId: input.userId, source: "book_order" }),
      putObject(coverPdfPath, cover, "application/pdf", { actorId: input.userId, source: "book_order" }),
    ]);
    return { data: { interiorPdfPath, coverPdfPath }, error: null };
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Could not prepare the print files." } };
  }
}
