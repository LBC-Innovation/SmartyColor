import { COVER_CREDIT_DARK, COVER_CREDIT_LIGHT, coverCreditOnDark } from "@/lib/print/coverCredit";
import { COVER_PHOTOS_NOTE, SAMPLE_PHOTOS_QR_URL, qrPanelPath } from "@/lib/print/coverPhotosNote";
import { BOOK_TRIM_HEIGHT_IN, BOOK_TRIM_WIDTH_IN } from "@/lib/print/pageLayout";

// The book's own link is made when the order is placed, so the preview shows a sample code of the same size.
const SAMPLE_QR_PATH = qrPanelPath(SAMPLE_PHOTOS_QR_URL, COVER_PHOTOS_NOTE.panel.sizeIn);

/**
 * "Scan below to view the photos this book was made from" and its QR code, centred on a trimmed
 * back cover exactly where the print file puts them. The parent must be positioned and have the
 * back cover's 8.5 × 11 shape.
 */
export function BookCoverPhotosNote({ backgroundColor }: { backgroundColor: string }) {
  const fill = coverCreditOnDark(backgroundColor) ? COVER_CREDIT_LIGHT : COVER_CREDIT_DARK;
  const { note, panel, unitIn } = COVER_PHOTOS_NOTE;
  return (
    <svg
      viewBox={`0 0 ${BOOK_TRIM_WIDTH_IN} ${BOOK_TRIM_HEIGHT_IN}`}
      className="pointer-events-none absolute inset-0 h-full w-full"
      role="img"
      aria-label="Scan below to view the photos this book was made from, with a QR code"
    >
      <path d={note.d} fill={fill} transform={`translate(${note.xIn} ${note.yIn}) scale(${unitIn})`} />
      <g transform={`translate(${panel.xIn} ${panel.yIn})`}>
        <rect width={panel.sizeIn} height={panel.sizeIn} rx={panel.radiusIn} fill="#ffffff" />
        <path d={SAMPLE_QR_PATH} fill="#000000" />
      </g>
    </svg>
  );
}
