import { PDFDocument, rgb } from "pdf-lib";
import { COVER_BLEED_IN, COVER_FRONT_HEIGHT_IN, COVER_FRONT_WIDTH_IN, hexToRgb } from "@/lib/print/bookCover";
import { coverCreditOrigin } from "@/lib/print/coverCredit";
import { drawCoverCredit, drawPhotosNote } from "@/lib/print/coverPdf";
import { BOOK_TRIM_HEIGHT_IN, BOOK_TRIM_WIDTH_IN, POINTS_PER_INCH } from "@/lib/print/pageLayout";

const pt = (inches: number) => inches * POINTS_PER_INCH;

/**
 * Same Day Print with Walgreens: one US Letter PDF to upload to Walgreens Document Printing,
 * single-sided and wirebound. Page 1 is the color front cover (it shows through the clear front),
 * then the black and white inside pages, then a color back cover in the design's background color
 * with the Colorful Memories credit and, given `photosQrUrl`, the "Scan below to view the photos"
 * note and QR code, like the printed books' back cover.
 *
 * The front cover image is the print cover (bleed included); the bleed is trimmed off so the
 * trim area fills the page. Store printers leave their own small white edge.
 */
export async function wrapWithCovers(
  interior: Uint8Array,
  cover: { frontJpeg: Uint8Array; backgroundColor: string; photosQrUrl?: string | null },
): Promise<Uint8Array> {
  const inside = await PDFDocument.load(interior);
  const pdf = await PDFDocument.create();
  const size: [number, number] = [pt(BOOK_TRIM_WIDTH_IN), pt(BOOK_TRIM_HEIGHT_IN)];

  const front = pdf.addPage(size);
  const image = await pdf.embedJpg(cover.frontJpeg);
  front.drawImage(image, {
    x: -pt(COVER_BLEED_IN),
    y: -pt(COVER_BLEED_IN),
    width: pt(COVER_FRONT_WIDTH_IN),
    height: pt(COVER_FRONT_HEIGHT_IN),
  });

  const copied = await pdf.copyPages(inside, inside.getPageIndices());
  for (const page of copied) pdf.addPage(page);

  const back = pdf.addPage(size);
  const { r, g, b } = hexToRgb(cover.backgroundColor);
  back.drawRectangle({ x: 0, y: 0, width: size[0], height: size[1], color: rgb(r, g, b) });
  // The credit's origin is given on the bleed-inclusive cover; this page has no bleed.
  const origin = coverCreditOrigin();
  drawCoverCredit(back, {
    backgroundColor: cover.backgroundColor,
    leftPt: pt(origin.xIn - COVER_BLEED_IN),
    topPt: size[1] - pt(origin.yIn - COVER_BLEED_IN),
  });
  // The note's geometry is given on the trimmed back cover, which is this whole page.
  if (cover.photosQrUrl) {
    drawPhotosNote(back, { backgroundColor: cover.backgroundColor, url: cover.photosQrUrl, leftPt: 0, topPt: size[1] });
  }

  return pdf.save();
}

/** A JPEG's first bytes. The cover comes from the browser, so it is checked before use. */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}
