/**
 * Layout of a Seek & Find front page, as a flat list of drawing steps in points, top-down from the
 * page's top-left. One layout feeds two painters (the print PDF and the checkout preview), so what
 * the customer reviews is what prints. Pure black on white; only the item pictures are raster.
 * No page numbers or locations are ever drawn: finding the items is the game.
 */

export type SeekFontKey = "regular" | "bold";

export type SeekFrontOp =
  | { op: "text"; text: string; font: SeekFontKey; size: number; x: number; baseline: number }
  | {
      op: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      /** "fill" paints the rectangle solid; "stroke" draws its outline. */
      mode: "fill" | "stroke";
      lineWidth?: number;
      dash?: [number, number];
    }
  | { op: "line"; x1: number; y1: number; x2: number; y2: number; width: number }
  /** Item `item`'s picture, already fitted: the box is the size to draw it at. */
  | { op: "image"; item: number; x: number; y: number; width: number; height: number };

export type SeekFrontLayoutInput = {
  /** The page's printable area, top-down, already shifted by any bleed. */
  area: { x: number; y: number; width: number; height: number };
  title: string;
  instruction: string;
  items: { name: string; count: number; /** width / height of the picture; null when there is none. */ aspect: number | null }[];
  /** QR modules (true = dark); null draws a placeholder until the order has an answer key. */
  qr: boolean[][] | null;
  qrCaption: string;
  pageLabel: string | null;
  /** Width of `text` in points; the painter's own font decides, so layout matches what is drawn. */
  measure: (text: string, font: SeekFontKey, size: number) => number;
  /** `text` with the characters the font cannot draw taken out. */
  sanitize: (text: string, font: SeekFontKey) => string;
};

const FALLBACK_TITLE = "Can You Find Them All?";
/** Side of the QR square including its quiet zone: big enough for a phone to read at arm's length. */
export const SEEK_QR_PT = 90;
/** Blank modules kept around the code on every side (the QR standard asks for four). */
const QR_QUIET_MODULES = 4;
/** Cells keep a side strip this wide free of pictures, for the checkbox and the "×2" count. */
const CELL_STRIP_PT = 20;
const IMAGE_MAX_PT = 150;
const LABEL_BAND_PT = 26;
/**
 * Past this many items a page switches to its dense grid: more columns, a narrower checkbox strip,
 * a smaller title, and names that may take two short lines. Up to SEEK_ITEMS_PER_FRONT_PAGE fit.
 */
const DENSE_FROM = 25;
const DENSE_STRIP_PT = 12;
/** Room under a dense picture for two lines of name. */
const DENSE_LABEL_BAND_PT = 21;
const DENSE_LABEL_MAX = 8.5;
const DENSE_LABEL_MIN = 6.5;

type Grid = { columns: number; rows: number; cellW: number; cellH: number; imageSide: number; strip: number; labelBand: number };

function gridFor(count: number, columns: number, width: number, height: number, dense: boolean): Grid {
  const rows = Math.ceil(count / columns);
  const cellW = width / columns;
  const cellH = Math.min(height / rows, cellW * 1.05);
  const strip = dense ? DENSE_STRIP_PT : CELL_STRIP_PT;
  const labelBand = dense ? DENSE_LABEL_BAND_PT : LABEL_BAND_PT;
  const imageSide = Math.max(20, Math.min(IMAGE_MAX_PT, cellW - strip * 2, cellH - labelBand));
  return { columns, rows, cellW, cellH, imageSide, strip, labelBand };
}

/**
 * The grid for a front page. Up to 24 items keep the familiar 2, 3 or 4 columns; a fuller page
 * tries 5 to 8 columns and takes whichever gives the biggest pictures.
 */
function chooseGrid(count: number, width: number, height: number): Grid {
  if (count < DENSE_FROM) {
    const columns = count <= 4 ? 2 : count <= 9 ? 3 : 4;
    return gridFor(count, columns, width, height, false);
  }
  let best = gridFor(count, 5, width, height, true);
  for (let columns = 6; columns <= 8; columns++) {
    const next = gridFor(count, columns, width, height, true);
    if (next.imageSide > best.imageSide + 0.5) best = next;
  }
  return best;
}

/** Break text into lines no wider than `maxWidth`; a single word wider than that is cut by letters. */
function wrap(text: string, font: SeekFontKey, size: number, maxWidth: number, measure: SeekFrontLayoutInput["measure"]): string[] {
  const lines: string[] = [];
  let line = "";
  const push = (word: string) => {
    const candidate = line ? `${line} ${word}` : word;
    if (!line || measure(candidate, font, size) <= maxWidth) {
      line = candidate;
      return;
    }
    lines.push(line);
    line = word;
  };
  for (const word of text.split(/ +/).filter(Boolean)) {
    if (measure(word, font, size) <= maxWidth) {
      push(word);
      continue;
    }
    // One long word (no spaces to break at): fill lines letter by letter so it never leaves the page.
    if (line) {
      lines.push(line);
      line = "";
    }
    let piece = "";
    for (const ch of Array.from(word)) {
      if (piece && measure(piece + ch, font, size) > maxWidth) {
        lines.push(piece);
        piece = ch;
      } else {
        piece += ch;
      }
    }
    line = piece;
  }
  if (line) lines.push(line);
  return lines;
}

export function layoutSeekFrontPage(input: SeekFrontLayoutInput): SeekFrontOp[] {
  const { area, measure } = input;
  const ops: SeekFrontOp[] = [];
  const left = area.x;
  const top = area.y;
  const bottom = top + area.height;
  const centerX = left + area.width / 2;

  const centered = (text: string, font: SeekFontKey, size: number, baseline: number, cx = centerX) => {
    ops.push({ op: "text", text, font, size, x: cx - measure(text, font, size) / 2, baseline });
  };

  // Title: as large as fits on one or two lines. If it still doesn't at the smallest size, long
  // words are cut by letters (wrap), so no line is ever wider than the page.
  const title = input.sanitize(input.title, "bold") || FALLBACK_TITLE;
  const dense = input.items.length >= DENSE_FROM;
  // A full page gives the grid the room: a smaller title, and the instruction closer under it.
  let titleSize = dense ? 30 : 40;
  let titleLines = wrap(title, "bold", titleSize, area.width, measure);
  while (titleSize > 22 && titleLines.length > (dense ? 1 : 2)) {
    titleSize -= 2;
    titleLines = wrap(title, "bold", titleSize, area.width, measure);
  }
  const titleLeading = titleSize * 1.12;
  let cursor = top;
  titleLines.forEach((line, i) => centered(line, "bold", titleSize, cursor + titleSize * 0.86 + titleLeading * i));
  cursor += titleLeading * titleLines.length + 6;
  ops.push({ op: "line", x1: centerX - 54, y1: cursor, x2: centerX + 54, y2: cursor, width: 2.5 });
  cursor += dense ? 10 : 14;

  const instructionSize = dense ? 11.5 : 13;
  const instructionLeading = dense ? 15 : 17;
  const instructionLines = wrap(input.sanitize(input.instruction, "regular"), "regular", instructionSize, area.width * (dense ? 0.94 : 0.86), measure);
  instructionLines.forEach((line, i) => centered(line, "regular", instructionSize, cursor + instructionSize * 0.85 + i * instructionLeading));
  cursor += instructionLines.length * instructionLeading + (dense ? 8 : 14);

  // Footer: the answer-key QR in the bottom-right corner, its line of text beside it, the page label opposite.
  const qrTop = bottom - SEEK_QR_PT;
  const qrLeft = left + area.width - SEEK_QR_PT;
  if (input.qr) {
    const rows = input.qr.length;
    // Quiet zone of blank modules on every side, inside the square.
    const unit = SEEK_QR_PT / (rows + QR_QUIET_MODULES * 2);
    for (let r = 0; r < rows; r++) {
      let c = 0;
      while (c < input.qr[r].length) {
        if (!input.qr[r][c]) {
          c += 1;
          continue;
        }
        const start = c;
        while (c < input.qr[r].length && input.qr[r][c]) c += 1;
        // Widened a hair so neighbouring rectangles never leave a hairline gap.
        ops.push({
          op: "rect",
          x: qrLeft + (start + QR_QUIET_MODULES) * unit,
          y: qrTop + (r + QR_QUIET_MODULES) * unit,
          width: (c - start) * unit + 0.15,
          height: unit + 0.15,
          mode: "fill",
        });
      }
    }
  } else {
    ops.push({ op: "rect", x: qrLeft, y: qrTop, width: SEEK_QR_PT, height: SEEK_QR_PT, mode: "stroke", lineWidth: 1.2, dash: [4, 3] });
    centered("QR code", "bold", 9, qrTop + SEEK_QR_PT / 2 + 3, qrLeft + SEEK_QR_PT / 2);
  }
  const captionLines = wrap(input.sanitize(input.qrCaption, "bold"), "bold", 10.5, 112, measure);
  captionLines.forEach((line, i) => {
    const baseline = qrTop + SEEK_QR_PT / 2 + (i - (captionLines.length - 1) / 2) * 13 + 3.5;
    ops.push({ op: "text", text: line, font: "bold", size: 10.5, x: qrLeft - 10 - measure(line, "bold", 10.5), baseline });
  });
  if (input.pageLabel) {
    ops.push({ op: "text", text: input.pageLabel, font: "regular", size: 9, x: left, baseline: bottom - 4 });
  }

  // Item grid between the header and the footer.
  const count = input.items.length;
  if (count === 0) return ops;
  const gridTop = cursor;
  const gridHeight = qrTop - (dense ? 8 : 14) - gridTop;
  const { columns, rows, cellW, cellH, imageSide } = chooseGrid(count, area.width, gridHeight);
  const gridOffset = Math.max(0, (gridHeight - cellH * rows) / 2);

  input.items.forEach((item, i) => {
    const cellX = left + (i % columns) * cellW;
    const cellTop = gridTop + gridOffset + Math.floor(i / columns) * cellH;

    // Empty checkbox to tick off when found.
    const side = dense ? Math.min(10, imageSide * 0.3) : Math.min(14, imageSide * 0.3);
    const boxInset = dense ? 2 : 4;
    ops.push({ op: "rect", x: cellX + boxInset, y: cellTop + boxInset, width: side, height: side, mode: "stroke", lineWidth: dense ? 1.1 : 1.4 });
    if (item.count > 1) {
      const tag = `×${item.count}`;
      const tagSize = dense ? 8.5 : 11;
      // Right under the checkbox, so the count reads as part of the same item.
      ops.push({ op: "text", text: tag, font: "bold", size: tagSize, x: cellX + boxInset, baseline: cellTop + boxInset + side + tagSize + 2 });
    }

    if (item.aspect) {
      const width = item.aspect >= 1 ? imageSide : imageSide * item.aspect;
      const height = item.aspect >= 1 ? imageSide / item.aspect : imageSide;
      ops.push({
        op: "image",
        item: i,
        x: cellX + (cellW - width) / 2,
        y: cellTop + 2 + (imageSide - height) / 2,
        width,
        height,
      });
    }

    // The name, shrunk to fit its cell. A dense page lets a long name take two lines first.
    const label = input.sanitize(item.name, "bold");
    const labelTop = cellTop + 2 + imageSide + (dense ? 3 : 5);
    if (!dense) {
      let labelSize = 10.5;
      while (labelSize > 6.5 && measure(label, "bold", labelSize) > cellW - 8) labelSize -= 0.5;
      centered(label, "bold", labelSize, labelTop + labelSize * 0.8, cellX + cellW / 2);
      return;
    }
    const maxWidth = cellW - 4;
    let labelSize = DENSE_LABEL_MAX;
    let lines = measure(label, "bold", labelSize) <= maxWidth ? [label] : wrap(label, "bold", labelSize, maxWidth, measure);
    while (labelSize > DENSE_LABEL_MIN && lines.length > 2) {
      labelSize -= 0.5;
      lines = wrap(label, "bold", labelSize, maxWidth, measure);
    }
    lines.slice(0, 2).forEach((line, li) =>
      centered(line, "bold", labelSize, labelTop + labelSize * 0.8 + li * (labelSize + 1.5), cellX + cellW / 2),
    );
  });
  return ops;
}
