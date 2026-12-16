/**
 * The note in the middle of every printed back cover: "Scan below to view the photos this book was
 * made from", and under it a QR code that opens the book's photos page (/photos/TOKEN). Pure
 * geometry, shared by the print PDF and the wizard preview, like the credit at the bottom. The
 * lettering matches the credit (same outlines, size and ink); the QR code sits on a white panel
 * with its quiet zone, so it scans on any cover color.
 */
import QRCode from "qrcode";
import { COVER_CREDIT } from "@/lib/print/coverCredit";
import { COVER_CREDIT_ART } from "@/lib/print/coverCreditArt";
import { BOOK_TRIM_HEIGHT_IN, BOOK_TRIM_WIDTH_IN } from "@/lib/print/pageLayout";

/** Room under the note's baseline for descenders ("p"), in font units. */
const NOTE_DESCENT = 260;
/** Between the note and the QR panel, in inches. */
const GAP_IN = 0.18;
/** The white panel the QR code sits on, quiet zone included: just over 1 mm a module for a photos link. */
const PANEL_IN = 1.7;
/** Quiet zone on each side, in modules (the QR standard asks for 4). */
const QUIET_MODULES = 4;

const unit = COVER_CREDIT.unitIn;
const { note, ascent } = COVER_CREDIT_ART;
const noteWidthIn = note.width * unit;
const noteHeightIn = (ascent + NOTE_DESCENT) * unit;

/** Everything in inches from the top-left of the trimmed back cover; the block is centred both ways. */
export const COVER_PHOTOS_NOTE = (() => {
  const heightIn = noteHeightIn + GAP_IN + PANEL_IN;
  const topIn = (BOOK_TRIM_HEIGHT_IN - heightIn) / 2;
  return {
    unitIn: unit,
    heightIn,
    note: {
      d: note.d,
      xIn: (BOOK_TRIM_WIDTH_IN - noteWidthIn) / 2,
      yIn: topIn,
      widthIn: noteWidthIn,
      heightIn: noteHeightIn,
    },
    panel: {
      xIn: (BOOK_TRIM_WIDTH_IN - PANEL_IN) / 2,
      yIn: topIn + noteHeightIn + GAP_IN,
      sizeIn: PANEL_IN,
      radiusIn: 0.08,
    },
  } as const;
})();

/** QR modules for `url` (true = dark), error correction M. */
export function qrModules(url: string): boolean[][] {
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  return Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => Boolean(qr.modules.get(r, c))));
}

/**
 * The dark modules of `url` as one SVG path, y down, in units of `panelSize` (the whole white
 * panel, quiet zone included). Runs of dark modules in a row are merged into one rectangle.
 */
export function qrPanelPath(url: string, panelSize: number): string {
  const modules = qrModules(url);
  const count = modules.length + QUIET_MODULES * 2;
  const m = panelSize / count;
  const parts: string[] = [];
  const n = (v: number) => Number(v.toFixed(4));
  modules.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      if (!row[c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < row.length && row[c]) c++;
      const x = (start + QUIET_MODULES) * m;
      const y = (r + QUIET_MODULES) * m;
      parts.push(`M${n(x)} ${n(y)}h${n((c - start) * m)}v${n(m)}h${n(-(c - start) * m)}Z`);
    }
  });
  return parts.join("");
}

/** A rounded square of side `size` with corner radius `r`, as an SVG path, y down, from 0,0. */
export function roundedSquarePath(size: number, r: number): string {
  const s = size;
  return `M${r} 0H${s - r}Q${s} 0 ${s} ${r}V${s - r}Q${s} ${s} ${s - r} ${s}H${r}Q0 ${s} 0 ${s - r}V${r}Q0 0 ${r} 0Z`;
}

/** Path of a book's photos page. */
export function bookPhotosPath(token: string): string {
  return `/photos/${encodeURIComponent(token)}`;
}

/** What the wizard preview encodes: the same length as a real link, so the preview looks like the print. */
export const SAMPLE_PHOTOS_QR_URL = "https://colorfulmemories.net/photos/sample-sample-sample-0";
