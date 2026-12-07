import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  type PDFRef,
  type Rotation,
  concatTransformationMatrix,
  degrees,
  drawImage as drawImageOperators,
  popGraphicsState,
  pushGraphicsState,
  rgb,
} from "pdf-lib";
import {
  NOTE_PAGE,
  POINTS_PER_INCH,
  bookPageBox,
  fullBleedBox,
  layoutImageOnPage,
  linedPageRules,
  paperSizePt,
  printableBox,
  pdfDrawOptions,
  pdfMirroredMatrix,
  type LayoutBox,
  type PageFit,
  type PageRotation,
} from "@/lib/print/pageLayout";
import { splitBase64DataUrl } from "@/lib/photo/dataUrlBlob";
import type { PrintPrefs } from "@/lib/print/settings";
import { embedNoteFont, embedStorybookFonts } from "@/lib/print/fonts/load";
import { layoutSeekFrontPage } from "@/lib/seek/frontLayout";

/**
 * A grayscale picture already compressed for the PDF: rows of `bitsPerComponent`
 * samples (0 black … max white), each row starting on a byte, Flate-deflated.
 * Line art kept this way is a fraction of the size of the same page as a JPEG.
 */
export type PdfGrayImage = {
  width: number;
  height: number;
  bitsPerComponent: 1 | 4 | 8;
  deflated: Uint8Array;
};

/** A sheet picture: a data URL (PNG or JPEG), or grayscale samples ready for the PDF. */
export type PdfSheetImage = string | PdfGrayImage;

/** An image placed in the PDF: where it lives, and its size in pixels. */
type EmbeddedImage = { ref: PDFRef; width: number; height: number };

/**
 * Put a ready-made DeviceGray image straight into the PDF, no re-encoding.
 * pdf-lib only embeds JPEG and PNG, so this registers the image stream itself.
 */
function embedGrayImage(pdf: PDFDocument, gray: PdfGrayImage): EmbeddedImage {
  const stream = pdf.context.stream(gray.deflated, {
    Type: "XObject",
    Subtype: "Image",
    Width: gray.width,
    Height: gray.height,
    ColorSpace: "DeviceGray",
    BitsPerComponent: gray.bitsPerComponent,
    Filter: "FlateDecode",
  });
  return { ref: pdf.context.register(stream), width: gray.width, height: gray.height };
}

async function embedSheetImage(pdf: PDFDocument, source: PdfSheetImage): Promise<EmbeddedImage> {
  if (typeof source !== "string") return embedGrayImage(pdf, source);
  const parts = splitBase64DataUrl(source);
  if (source.startsWith("data:image/svg+xml") && !parts) {
    throw new Error("Print this page in the browser for sample drawings.");
  }
  if (!parts) {
    throw new Error("Could not read the drawing.");
  }
  const bytes = Buffer.from(parts.base64, "base64");
  return parts.mime.includes("png") ? pdf.embedPng(bytes) : pdf.embedJpg(bytes);
}

/** `page.drawImage` for any embedded image, including ones pdf-lib didn't embed itself. */
function drawEmbeddedImage(
  page: PDFPage,
  image: EmbeddedImage,
  at: { x: number; y: number; width: number; height: number; rotate?: Rotation },
) {
  const name = page.node.newXObject("Image", image.ref);
  page.pushOperators(
    ...drawImageOperators(name, { ...at, rotate: at.rotate ?? degrees(0), xSkew: degrees(0), ySkew: degrees(0) }),
  );
}

type SheetDrawOptions = {
  rotation?: PageRotation;
  mirrored?: boolean;
  /** Framed pages: fit into this area instead of the default printable box. */
  box?: LayoutBox;
  /** "full" scales the sheet to fill the page (and its bleed), cropping the overflow. */
  fit?: PageFit;
  /** Extra paper on every side that the printer trims away, in points. */
  bleed?: number;
};

/**
 * Draw one coloring page on a new PDF page. All placement comes from
 * `pageLayout`, the same engine the book preview uses, so every framed page
 * keeps the same equal margin on all sides. Placement is worked out on the
 * trimmed page and then shifted by the bleed, so a page with bleed and one
 * without lay out identically once cut.
 */
async function drawSheetOnPdf(
  pdf: PDFDocument,
  source: PdfSheetImage,
  prefs: PrintPrefs,
  options: SheetDrawOptions = {},
) {
  const image = await embedSheetImage(pdf, source);
  const [width, height] = paperSizePt(prefs);
  const bleed = options.bleed ?? 0;
  const pageHeight = height + bleed * 2;
  const page = pdf.addPage([width + bleed * 2, pageHeight]);

  const full = options.fit === "full";
  const onTrim = layoutImageOnPage({
    pageWidth: width,
    pageHeight: height,
    imageWidth: image.width,
    imageHeight: image.height,
    rotationDeg: options.rotation ?? 0,
    box: full ? fullBleedBox(width, height, bleed) : options.box,
    fit: full ? "cover" : "contain",
  });
  const placement = { ...onTrim, centerX: onTrim.centerX + bleed, centerY: onTrim.centerY + bleed };
  if (options.mirrored) {
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(...pdfMirroredMatrix(placement, pageHeight)),
    );
    drawEmbeddedImage(page, image, {
      x: 0,
      y: 0,
      width: placement.drawWidth,
      height: placement.drawHeight,
    });
    page.pushOperators(popGraphicsState());
    return;
  }
  const { x, y, rotateDeg, ...size } = pdfDrawOptions(placement, pageHeight);
  drawEmbeddedImage(page, image, { x, y, ...size, rotate: degrees(rotateDeg) });
}

/** An empty page, or a lined writing page ruled by the shared layout engine. */
function drawBlankPage(pdf: PDFDocument, page: PdfBlankPage, box?: LayoutBox, bleed = 0) {
  const [width, height] = paperSizePt(page.printPrefs);
  const pageHeight = height + bleed * 2;
  const pdfPage = pdf.addPage([width + bleed * 2, pageHeight]);
  if (page.pageKind !== "lined") return;
  const { x1, x2, ys } = linedPageRules(width, height, box);
  for (const y of ys) {
    pdfPage.drawLine({
      start: { x: x1 + bleed, y: pageHeight - (y + bleed) },
      end: { x: x2 + bleed, y: pageHeight - (y + bleed) },
      thickness: 0.6,
      color: rgb(0.6, 0.6, 0.6),
    });
  }
}

/** Break text into lines no wider than `maxWidth`, keeping the writer's own line breaks. */
function wrapToWidth(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/ +/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (!line || font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      lines.push(line);
      line = word;
    }
    lines.push(line);
  }
  return lines;
}

/** The gift note, centred on its own page. Characters the font can't draw are left out. */
function drawNotePage(pdf: PDFDocument, page: PdfNotePage, font: PDFFont, box?: LayoutBox, bleed = 0) {
  const [width, height] = paperSizePt(page.printPrefs);
  const pageHeight = height + bleed * 2;
  const pdfPage = pdf.addPage([width + bleed * 2, pageHeight]);
  const area = box ?? printableBox(width, height);
  const drawable = new Set(font.getCharacterSet());
  const text = Array.from(page.text)
    .filter((ch) => ch === "\n" || drawable.has(ch.codePointAt(0)!))
    .join("");

  const columnWidth = area.width * NOTE_PAGE.columnShare;
  // A long unbroken word still has to fit, so the size steps down until every line does.
  let size: number = NOTE_PAGE.fontSizePt;
  let lines = wrapToWidth(text, font, size, columnWidth);
  while (size > 10 && lines.some((l) => font.widthOfTextAtSize(l, size) > columnWidth)) {
    size -= 1;
    lines = wrapToWidth(text, font, size, columnWidth);
  }
  const leading = size * NOTE_PAGE.lineHeight;
  const centerX = area.x + area.width / 2 + bleed;
  // Top of the text block in top-down page coordinates, so the block is centred in the area.
  const top = area.y + bleed + (area.height - leading * lines.length) / 2;
  lines.forEach((line, i) => {
    const lineWidth = font.widthOfTextAtSize(line, size);
    // The baseline sits a little below the middle of its line, so the letters look centred in it.
    const baselineFromTop = top + leading * i + (leading + size * 0.6) / 2;
    pdfPage.drawText(line, {
      x: centerX - lineWidth / 2,
      y: pageHeight - baselineFromTop,
      size,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
  });
}

/** One item on a Seek & Find front page: its picture (line art, gray), name, and how many are hidden. */
export type PdfSeekItem = { name: string; count: number; image: PdfGrayImage | null };

export type PdfSeekPage = {
  pageKind: "seek";
  printPrefs: PrintPrefs;
  title: string;
  instruction: string;
  items: PdfSeekItem[];
  /** QR modules (true = dark). Null until the order has an answer key: the checkout preview shows a placeholder. */
  qr: boolean[][] | null;
  qrCaption: string;
  /** "Page 1 of 2" when the items spill onto more than one front page. */
  pageLabel: string | null;
};

/** Keep only characters the font can draw, so an odd title never fails the whole book. */
function drawableText(text: string, font: PDFFont): string {
  const drawable = new Set(font.getCharacterSet());
  return Array.from(text)
    .filter((ch) => drawable.has(ch.codePointAt(0)!))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A Seek & Find front page, drawn as vector shapes and embedded fonts so it prints crisp and the
 * printer finds every font inside the file. The layout is shared with the checkout preview.
 */
function drawSeekPage(
  pdf: PDFDocument,
  page: PdfSeekPage,
  fonts: { regular: PDFFont; bold: PDFFont },
  box?: LayoutBox,
  bleed = 0,
) {
  const [width, height] = paperSizePt(page.printPrefs);
  const pageHeight = height + bleed * 2;
  const pdfPage = pdf.addPage([width + bleed * 2, pageHeight]);
  const area = box ?? printableBox(width, height);
  const black = rgb(0, 0, 0);
  const ops = layoutSeekFrontPage({
    area: { x: area.x + bleed, y: area.y + bleed, width: area.width, height: area.height },
    title: page.title,
    instruction: page.instruction,
    items: page.items.map((item) => ({
      name: item.name,
      count: item.count,
      aspect: item.image ? item.image.width / item.image.height : null,
    })),
    qr: page.qr,
    qrCaption: page.qrCaption,
    pageLabel: page.pageLabel,
    measure: (text, font, size) => fonts[font].widthOfTextAtSize(text, size),
    sanitize: (text, font) => drawableText(text, fonts[font]),
  });
  // Page coordinates run bottom-up; the layout runs top-down.
  const flip = (y: number) => pageHeight - y;
  for (const op of ops) {
    if (op.op === "text") {
      pdfPage.drawText(op.text, { x: op.x, y: flip(op.baseline), size: op.size, font: fonts[op.font], color: black });
    } else if (op.op === "line") {
      pdfPage.drawLine({ start: { x: op.x1, y: flip(op.y1) }, end: { x: op.x2, y: flip(op.y2) }, thickness: op.width, color: black });
    } else if (op.op === "rect") {
      pdfPage.drawRectangle({
        x: op.x,
        y: flip(op.y + op.height),
        width: op.width,
        height: op.height,
        ...(op.mode === "fill"
          ? { color: black }
          : { borderColor: black, borderWidth: op.lineWidth ?? 1, ...(op.dash ? { borderDashArray: [...op.dash] } : {}) }),
      });
    } else {
      const image = page.items[op.item].image;
      if (!image) continue;
      drawEmbeddedImage(pdfPage, embedGrayImage(pdf, image), {
        x: op.x,
        y: flip(op.y + op.height),
        width: op.width,
        height: op.height,
      });
    }
  }
}

export async function sheetToPdf(
  imageDataUrl: string,
  prefs: PrintPrefs,
  rotation: PageRotation = 0,
) {
  const pdf = await PDFDocument.create();
  await drawSheetOnPdf(pdf, imageDataUrl, prefs, { rotation });
  return pdf.save();
}

export type PdfSheetPage = {
  image: PdfSheetImage;
  printPrefs: PrintPrefs;
  rotation?: PageRotation;
  /** Mirror left-to-right on the printed page. */
  mirrored?: boolean;
  /** "full" fills the page edge to edge; the default frames the sheet inside the margin. */
  fit?: PageFit;
};

export type PdfBlankPage = {
  pageKind: "blank" | "lined";
  printPrefs: PrintPrefs;
};

export type PdfNotePage = {
  pageKind: "note";
  text: string;
  printPrefs: PrintPrefs;
};

export async function sheetsToPdf(
  pages: Array<PdfSheetPage | PdfBlankPage | PdfNotePage | PdfSeekPage>,
  options: {
    /** Bound books: extra inside margin (inches) on the spine side of every framed page. */
    gutterIn?: number;
    /** Printed books that run to the edge: every page gets this much trim-off paper (inches) on all sides. */
    bleedIn?: number;
  } = {},
) {
  if (pages.length === 0) {
    throw new Error("Add at least one coloring page to the book.");
  }
  const gutter = (options.gutterIn ?? 0) * POINTS_PER_INCH;
  const bleed = (options.bleedIn ?? 0) * POINTS_PER_INCH;
  const pdf = await PDFDocument.create();
  const noteFont = pages.some((p) => "pageKind" in p && p.pageKind === "note")
    ? await embedNoteFont(pdf)
    : null;
  const seekFonts = pages.some((p) => "pageKind" in p && p.pageKind === "seek") ? await embedStorybookFonts(pdf) : null;
  for (const [index, page] of pages.entries()) {
    const box = gutter > 0 ? bookPageBox(...paperSizePt(page.printPrefs), index + 1, gutter) : undefined;
    if ("pageKind" in page && page.pageKind === "seek") {
      drawSeekPage(pdf, page, seekFonts!, box, bleed);
      continue;
    }
    if ("pageKind" in page && page.pageKind === "note") {
      drawNotePage(pdf, page, noteFont!, box, bleed);
      continue;
    }
    if ("pageKind" in page) {
      drawBlankPage(pdf, page, box, bleed);
      continue;
    }
    await drawSheetOnPdf(pdf, page.image, page.printPrefs, {
      rotation: page.rotation,
      mirrored: page.mirrored,
      box,
      fit: page.fit,
      bleed,
    });
  }
  return pdf.save();
}
