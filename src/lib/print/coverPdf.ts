import { PDFDocument, rgb, type PDFPage } from "pdf-lib";
import type { BookBindingId } from "@/lib/print/bookBindings";
import {
  COVER_BLEED_IN,
  COVER_FRONT_HEIGHT_IN,
  COVER_FRONT_WIDTH_IN,
  coverSpread,
  hexToRgb,
} from "@/lib/print/bookCover";
import {
  COVER_CREDIT,
  COVER_CREDIT_DARK,
  COVER_CREDIT_LIGHT,
  coverCreditOnDark,
  coverCreditOrigin,
} from "@/lib/print/coverCredit";
import { COVER_PHOTOS_NOTE, qrPanelPath, roundedSquarePath } from "@/lib/print/coverPhotosNote";
import { BOOK_TRIM_HEIGHT_IN, BOOK_TRIM_WIDTH_IN, POINTS_PER_INCH } from "@/lib/print/pageLayout";

/**
 * Lulu's cover file: one page holding back cover, spine and front cover side by
 * side, with bleed and no trim or margin marks. The front is the image the
 * customer designed; the back cover and spine are the design's background
 * color, which keeps the spine the same color as the rest of the cover as the
 * guide asks. The back carries the "Made with / ♥ / By ColorfulMemories.Net" credit
 * at the bottom centre, on the safety margin, drawn as outlines so no font has
 * to be embedded. With `photosQrUrl`, the middle of the back carries "Scan below to view the
 * photos this book was made from" and a QR code to the book's photos page. No spine text: Lulu
 * forbids it at 80 pages or fewer and it drifts with trim variance above that.
 */
export async function buildCoverPdf(input: {
  frontJpeg: Uint8Array;
  bindingId: BookBindingId;
  pageCount: number;
  backgroundColor: string;
  /** The book's photos page; null prints the back without the note and QR code. */
  photosQrUrl?: string | null;
}): Promise<Uint8Array> {
  const spread = coverSpread(input.bindingId, input.pageCount);
  const pt = (inches: number) => inches * POINTS_PER_INCH;
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([pt(spread.widthIn), pt(spread.heightIn)]);

  const front = await pdf.embedJpg(input.frontJpeg);
  page.drawImage(front, {
    x: pt(spread.frontTrimXIn - COVER_BLEED_IN),
    y: 0,
    width: pt(COVER_FRONT_WIDTH_IN),
    height: pt(COVER_FRONT_HEIGHT_IN),
  });

  // Painted after the front so the fold is a clean edge: the front's own
  // binding-side bleed would otherwise wrap onto the spine or back cover.
  const { r, g, b } = hexToRgb(input.backgroundColor);
  page.drawRectangle({
    x: 0,
    y: 0,
    width: pt(spread.frontTrimXIn),
    height: pt(spread.heightIn),
    color: rgb(r, g, b),
  });

  // The credit line, on the back cover's safety margin.
  const origin = coverCreditOrigin();
  drawCoverCredit(page, { backgroundColor: input.backgroundColor, leftPt: pt(origin.xIn), topPt: pt(spread.heightIn - origin.yIn) });

  if (input.photosQrUrl) {
    // The back cover is the left panel: its trimmed top-left is one bleed in from the file's.
    drawPhotosNote(page, {
      backgroundColor: input.backgroundColor,
      url: input.photosQrUrl,
      leftPt: pt(COVER_BLEED_IN),
      topPt: pt(spread.heightIn - COVER_BLEED_IN),
    });
  }

  return pdf.save();
}

/**
 * The photos note and its QR code, centred on the back cover. `leftPt`/`topPt` are the trimmed back
 * cover's top-left in page points (pdf-lib's y up). The note uses the credit's ink; the QR code is
 * dark on a white panel so it scans on any cover.
 */
export function drawPhotosNote(page: PDFPage, input: { backgroundColor: string; url: string; leftPt: number; topPt: number }) {
  const ink = hexToRgb(coverCreditOnDark(input.backgroundColor) ? COVER_CREDIT_LIGHT : COVER_CREDIT_DARK);
  const { note, panel, unitIn } = COVER_PHOTOS_NOTE;
  page.drawSvgPath(note.d, {
    x: input.leftPt + note.xIn * POINTS_PER_INCH,
    y: input.topPt - note.yIn * POINTS_PER_INCH,
    scale: unitIn * POINTS_PER_INCH,
    color: rgb(ink.r, ink.g, ink.b),
  });
  const size = panel.sizeIn * POINTS_PER_INCH;
  const at = { x: input.leftPt + panel.xIn * POINTS_PER_INCH, y: input.topPt - panel.yIn * POINTS_PER_INCH };
  page.drawSvgPath(roundedSquarePath(size, panel.radiusIn * POINTS_PER_INCH), { ...at, color: rgb(1, 1, 1) });
  page.drawSvgPath(qrPanelPath(input.url, size), { ...at, color: rgb(0, 0, 0) });
}

/**
 * The "Made with / ♥ / By ColorfulMemories.Net" credit, drawn as outlines at a top-left origin in
 * page points (drawSvgPath takes the path's top-left origin and flips y itself).
 */
export function drawCoverCredit(page: PDFPage, input: { backgroundColor: string; leftPt: number; topPt: number }) {
  const onDark = coverCreditOnDark(input.backgroundColor);
  const ink = hexToRgb(onDark ? COVER_CREDIT_LIGHT : COVER_CREDIT_DARK);
  const unit = COVER_CREDIT.unitIn * POINTS_PER_INCH;
  const left = input.leftPt;
  const top = input.topPt;
  const lettering = { scale: unit, color: rgb(ink.r, ink.g, ink.b) };
  for (const row of [COVER_CREDIT.before, COVER_CREDIT.after]) {
    page.drawSvgPath(row.d, { x: left + row.x * unit, y: top - row.y * unit, ...lettering });
  }

  const { heart } = COVER_CREDIT;
  const heartAt = { x: left + heart.x * unit, y: top - heart.y * unit, scale: heart.scale * unit };
  if (onDark) {
    // A white rim keeps the heart's darker petals from sinking into a dark cover.
    for (const petal of heart.paths) {
      page.drawSvgPath(petal.d, {
        ...heartAt,
        color: rgb(1, 1, 1),
        borderColor: rgb(1, 1, 1),
        borderWidth: heart.rim,
      });
    }
  }
  for (const petal of heart.paths) {
    const c = hexToRgb(petal.fill);
    page.drawSvgPath(petal.d, { ...heartAt, color: rgb(c.r, c.g, c.b) });
  }
}

/**
 * The cover spread as two letter pages (8.5 × 11″, trimmed, no bleed): page 1 the front cover,
 * page 2 the back. Cut from the saved Lulu cover file, so it matches what was sent to the printer
 * exactly. The spread is [bleed | back | spine | front | bleed] and the front sits one bleed in from
 * the right edge, so the cut needs only the page's own size, not the binding or page count.
 */
export async function splitCoverPdf(coverPdf: Uint8Array): Promise<Uint8Array> {
  const source = await PDFDocument.load(coverPdf);
  const spread = source.getPage(0);
  const { width, height } = spread.getSize();
  const bleed = COVER_BLEED_IN * POINTS_PER_INCH;
  const trimW = BOOK_TRIM_WIDTH_IN * POINTS_PER_INCH;
  const trimH = BOOK_TRIM_HEIGHT_IN * POINTS_PER_INCH;
  const bottom = bleed;
  const top = Math.min(height, bleed + trimH);
  const frontLeft = width - bleed - trimW;

  const pdf = await PDFDocument.create();
  const [front, back] = await pdf.embedPages(
    [spread, spread],
    [
      { left: frontLeft, bottom, right: frontLeft + trimW, top },
      { left: bleed, bottom, right: bleed + trimW, top },
    ],
  );
  for (const panel of [front, back]) {
    const page = pdf.addPage([trimW, trimH]);
    page.drawPage(panel, { x: 0, y: 0, width: trimW, height: trimH });
  }
  return pdf.save();
}
