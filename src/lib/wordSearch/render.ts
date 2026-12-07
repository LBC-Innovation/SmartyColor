import sharp from "sharp";
import type { BoardBox, WordSearchPlacementMethod, WordSearchPuzzle } from "@/lib/wordSearch/types";

/**
 * Draws puzzles in code: the letters on a page's board, and the answer-key pages. Letters are
 * turned into outlines from the same PT Sans Bold face the PDFs embed, so no system font is
 * needed on the server and the puzzle is always exactly what was built.
 */

type Fontkit = typeof import("@pdf-lib/fontkit");
type Font = ReturnType<Fontkit["create"]>;
let boldFont: Promise<Font> | null = null;

function loadFont(): Promise<Font> {
  boldFont ??= (async () => {
    const fontkit = (await import("@pdf-lib/fontkit")).default;
    const { storybookBoldFontBase64 } = await import("@/lib/print/fonts/storybookBoldFont");
    return fontkit.create(Buffer.from(storybookBoldFontBase64, "base64"));
  })();
  return boldFont;
}

function textWidth(font: Font, text: string, size: number): number {
  return (font.layout(text).advanceWidth * size) / font.unitsPerEm;
}

/** One line of text as SVG outlines. `anchor` is where x sits: start, middle or end of the text. */
function textSvg(
  font: Font,
  text: string,
  x: number,
  baseline: number,
  size: number,
  opts: { anchor?: "start" | "middle" | "end"; fill?: string; stroke?: string; strokeWidth?: number; letterSpacing?: number } = {},
): string {
  const run = font.layout(text);
  const scale = size / font.unitsPerEm;
  const spacing = (opts.letterSpacing ?? 0) / scale;
  const total = run.advanceWidth + spacing * Math.max(0, run.glyphs.length - 1);
  const start = opts.anchor === "middle" ? x - (total * scale) / 2 : opts.anchor === "end" ? x - total * scale : x;
  let pen = 0;
  const paths = run.glyphs.map((glyph, i) => {
    const position = run.positions[i];
    const d = glyph.path.toSVG();
    const at = pen + (position?.xOffset ?? 0);
    pen += (position?.xAdvance ?? glyph.advanceWidth) + spacing;
    return d ? `<path transform="translate(${at.toFixed(1)} 0)" d="${d}"/>` : "";
  });
  const stroke = opts.stroke
    ? ` stroke="${opts.stroke}" stroke-width="${((opts.strokeWidth ?? 1) / scale).toFixed(1)}" stroke-linejoin="round" paint-order="stroke"`
    : "";
  return `<g transform="translate(${start.toFixed(1)} ${baseline.toFixed(1)}) scale(${scale} ${-scale})" fill="${opts.fill ?? "#000"}"${stroke}>${paths.join("")}</g>`;
}

/** Rounded outlines around each answer (`cw` = column width when columns are spread wider than rows): all dark outlines first, then their white insides. */
function answerCapsules(puzzle: WordSearchPuzzle, gx: number, gy: number, cell: number, line: number, cw = cell): string {
  const segs = puzzle.placements.map((p) => {
    const end = p.word.length - 1;
    return [
      gx + p.col * cw + cw / 2,
      gy + p.row * cell + cell / 2,
      gx + (p.col + p.dc * end) * cw + cw / 2,
      gy + (p.row + p.dr * end) * cell + cell / 2,
    ];
  });
  const width = cell * 0.78;
  const draw = (stroke: string, w: number) =>
    segs
      .map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"/>`)
      .join("");
  return draw("#000", width) + draw("#fff", Math.max(1, width - line * 2));
}

function gridSvg(font: Font, puzzle: WordSearchPuzzle, gx: number, gy: number, cell: number, cw = cell): string {
  const size = cell * 0.62;
  return puzzle.grid
    .map((row, r) =>
      [...row].map((ch, c) => textSvg(font, ch, gx + c * cw + cw / 2, gy + r * cell + cell * 0.72, size, { anchor: "middle" })).join(""),
    )
    .join("");
}

/**
 * The puzzle laid out inside a box (pixels): outline title, grid, and the word bank with tick
 * boxes. A wide box puts the word bank beside the grid; a tall one puts it underneath.
 */
async function puzzleSvg(puzzle: WordSearchPuzzle, box: { x: number; y: number; w: number; h: number }, answers: boolean): Promise<string> {
  const font = await loadFont();
  const n = puzzle.grid.length;
  const pad = Math.min(box.w, box.h) * 0.04;
  const x0 = box.x + pad;
  const y0 = box.y + pad;
  const iw = box.w - pad * 2;
  const ih = box.h - pad * 2;

  // Title: as large as fits the width, capped by the height.
  let titleSize = Math.min(ih * 0.1, iw / 12);
  while (titleSize > 8 && textWidth(font, puzzle.title, titleSize) + puzzle.title.length * titleSize * 0.04 > iw) titleSize *= 0.94;
  const titleH = titleSize * 1.3;
  const out: string[] = [
    textSvg(font, puzzle.title, x0 + iw / 2, y0 + titleSize, titleSize, {
      anchor: "middle",
      fill: "#fff",
      stroke: "#000",
      strokeWidth: Math.max(1.5, titleSize * 0.06),
      letterSpacing: titleSize * 0.04,
    }),
  ];
  const top = y0 + titleH + pad * 0.5;
  const restH = y0 + ih - top;
  const longest = puzzle.words.reduce((a, w) => Math.max(a, w.length), 0);

  const wide = iw / restH >= 1.25;
  if (wide) {
    // Grid and word bank side by side, sized together and centred, so the puzzle fills the board
    // instead of hugging its left edge. The grid is as tall as the space allows; the word bank's
    // letters match the grid's, shrinking only if the pair would be wider than the board.
    let cell = Math.min(restH / n, (iw * 0.72) / n);
    const widest = (size: number) => Math.max(...puzzle.words.map((w) => textWidth(font, w, size)));
    const layout = (c: number) => {
      const gridW = c * n;
      const lh = gridW / (puzzle.words.length + 1.6);
      let size = Math.min(lh * 0.62, c * 0.62);
      const gap = c * 0.8;
      const bankW = (s: number) => s * 0.9 * 1.5 + Math.max(widest(s), textWidth(font, "FIND THESE:", s * 1.05));
      while (size > 6 && gridW + gap + bankW(size) > iw) size *= 0.95;
      return { gridW, lh, size, gap, total: gridW + gap + bankW(size) };
    };
    let fit = layout(cell);
    // Very long words on a narrow board: give up some grid so the list stays readable.
    while (fit.total > iw && cell > 4) {
      cell *= 0.95;
      fit = layout(cell);
    }
    const { gridW, lh, size, gap, total } = fit;
    // A wide, short board leaves room at the sides: spread the columns (up to 1.4x the row
    // height) and the gap so the puzzle spans the board, keeping the letters the same size.
    const spare = Math.max(0, iw - total);
    const cw = Math.min(cell * 1.4, cell + (spare * 0.85) / (n + 1.5));
    const gridWide = cw * n;
    const gapWide = gap + (cw - cell) * 1.5;
    const used = total + (gridWide - gridW) + (gapWide - gap);
    const gx = x0 + Math.max(0, (iw - used) / 2);
    const gy = top + (restH - gridW) / 2;
    if (answers) out.push(answerCapsules(puzzle, gx, gy, cell, Math.max(1.5, cell * 0.06), cw));
    out.push(gridSvg(font, puzzle, gx, gy, cell, cw));
    const bx = gx + gridWide + gapWide;
    const tick = size * 0.9;
    const headSize = size * 1.05;
    out.push(textSvg(font, "FIND THESE:", bx, gy + headSize, headSize));
    puzzle.words.forEach((word, i) => {
      const base = gy + headSize * 1.6 + lh * (i + 0.8);
      out.push(
        `<rect x="${bx}" y="${base - tick}" width="${tick}" height="${tick}" rx="${tick * 0.2}" fill="#fff" stroke="#000" stroke-width="${Math.max(1.2, tick * 0.1)}"/>`,
        textSvg(font, word, bx + tick * 1.5, base, size),
      );
    });
  } else {
    // Word bank in columns under the grid.
    const columns = longest > 9 ? 2 : 3;
    const rows = Math.ceil(puzzle.words.length / columns);
    const bankShare = 0.08 + rows * 0.055;
    const cell = Math.min((restH * (1 - bankShare)) / n, iw / n);
    const gridW = cell * n;
    const gx = x0 + (iw - gridW) / 2;
    const gy = top;
    if (answers) out.push(answerCapsules(puzzle, gx, gy, cell, Math.max(1.5, cell * 0.06)));
    out.push(gridSvg(font, puzzle, gx, gy, cell));
    const bankTop = gy + gridW + pad * 0.6;
    const bankH = y0 + ih - bankTop;
    const lh = bankH / rows;
    const colW = iw / columns;
    const size = Math.max(6, Math.min(lh * 0.6, colW / (longest * 0.62 + 2)));
    const tick = size * 0.9;
    puzzle.words.forEach((word, i) => {
      const col = Math.floor(i / rows);
      const row = i % rows;
      const bx = x0 + col * colW + colW * 0.08;
      const base = bankTop + lh * row + lh * 0.7;
      out.push(
        `<rect x="${bx}" y="${base - tick}" width="${tick}" height="${tick}" rx="${tick * 0.2}" fill="#fff" stroke="#000" stroke-width="${Math.max(1.2, tick * 0.1)}"/>`,
        textSvg(font, word, bx + tick * 1.5, base, size),
      );
    });
  }
  return out.join("");
}

/**
 * Lay the puzzle onto a finished sheet. `method: "panel"` first draws a white board with a double
 * border (the model's own board was missing or too small); "board" writes into the blank board.
 */
export async function compositePuzzle(input: {
  sheetBase64: string;
  puzzle: WordSearchPuzzle;
  box: BoardBox;
  method: WordSearchPlacementMethod;
}): Promise<string> {
  const image = sharp(Buffer.from(input.sheetBase64, "base64")).flatten({ background: "#ffffff" });
  const meta = await image.metadata();
  const W = meta.width ?? 1024;
  const H = meta.height ?? 1536;
  const [bx, by, bw, bh] = input.box;
  const px = { x: bx * W, y: by * H, w: bw * W, h: bh * H };
  const parts: string[] = [];
  let inner = px;
  if (input.method === "panel") {
    const line = Math.max(2, W * 0.004);
    const r = Math.min(px.w, px.h) * 0.05;
    parts.push(
      `<rect x="${px.x}" y="${px.y}" width="${px.w}" height="${px.h}" rx="${r}" fill="#fff" stroke="#000" stroke-width="${line}"/>`,
      `<rect x="${px.x + line * 3}" y="${px.y + line * 3}" width="${px.w - line * 6}" height="${px.h - line * 6}" rx="${r * 0.8}" fill="none" stroke="#000" stroke-width="${line}"/>`,
    );
    inner = { x: px.x + line * 5, y: px.y + line * 5, w: px.w - line * 10, h: px.h - line * 10 };
  }
  parts.push(await puzzleSvg(input.puzzle, inner, false));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${parts.join("")}</svg>`;
  const out = await image.composite([{ input: Buffer.from(svg) }]).png({ compressionLevel: 9 }).toBuffer();
  return out.toString("base64");
}

/** Paint a version's board white again, so a touch-up of the page never redraws the letters. */
export async function clearBoard(sheetBase64: string, box: BoardBox): Promise<string> {
  const image = sharp(Buffer.from(sheetBase64, "base64")).flatten({ background: "#ffffff" });
  const meta = await image.metadata();
  const W = meta.width ?? 1024;
  const H = meta.height ?? 1536;
  const [bx, by, bw, bh] = box;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="${bx * W}" y="${by * H}" width="${bw * W}" height="${bh * H}" fill="#fff"/></svg>`;
  return (await image.composite([{ input: Buffer.from(svg) }]).png().toBuffer()).toString("base64");
}

/** Answer-key page size: US Letter portrait at 300 PPI. */
const KEY_W = 2550;
const KEY_H = 3300;

/**
 * Answer-key pages for a book: a 2 × 3 grid of small solved puzzles per page, each labelled with
 * the book page it answers. Returned as PNG data URLs (print pages, also used as the preview).
 */
export async function renderAnswerKeyPages(
  entries: readonly { pageNumber: number; puzzle: WordSearchPuzzle }[],
  perPage = 6,
  scale = 1,
): Promise<string[]> {
  const font = await loadFont();
  const W = Math.round(KEY_W * scale);
  const H = Math.round(KEY_H * scale);
  const margin = W * 0.07;
  const pages: string[] = [];
  for (let start = 0; start < entries.length; start += perPage) {
    const chunk = entries.slice(start, start + perPage);
    const parts: string[] = [`<rect width="${W}" height="${H}" fill="#fff"/>`];
    const titleSize = W * 0.05;
    parts.push(textSvg(font, "ANSWER KEY", W / 2, margin + titleSize, titleSize, { anchor: "middle" }));
    const top = margin + titleSize * 1.8;
    const cols = 2;
    const rows = Math.ceil(perPage / cols);
    const cw = (W - margin * 2) / cols;
    const ch = (H - top - margin) / rows;
    chunk.forEach((entry, i) => {
      const cx = margin + (i % cols) * cw;
      const cy = top + Math.floor(i / cols) * ch;
      const label = `PAGE ${entry.pageNumber}`;
      const labelSize = cw * 0.05;
      parts.push(textSvg(font, label, cx + cw / 2, cy + labelSize, labelSize, { anchor: "middle" }));
      const n = entry.puzzle.grid.length;
      const cell = Math.min((cw * 0.84) / n, (ch - labelSize * 2.2) / n);
      const gx = cx + (cw - cell * n) / 2;
      const gy = cy + labelSize * 1.7;
      parts.push(answerCapsules(entry.puzzle, gx, gy, cell, Math.max(1.5, cell * 0.06)), gridSvg(font, entry.puzzle, gx, gy, cell));
    });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${parts.join("")}</svg>`;
    const png = await sharp(Buffer.from(svg)).flatten({ background: "#ffffff" }).greyscale().png({ compressionLevel: 9, palette: true }).toBuffer();
    pages.push(`data:image/png;base64,${png.toString("base64")}`);
  }
  return pages;
}

/** A puzzle drawn alone (for tests and admin checks): the puzzle on a plain board. */
export async function renderPuzzlePreview(puzzle: WordSearchPuzzle, answers = false): Promise<Buffer> {
  const W = 1700;
  const H = 1300;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>${await puzzleSvg(puzzle, { x: 40, y: 40, w: W - 80, h: H - 80 }, answers)}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
