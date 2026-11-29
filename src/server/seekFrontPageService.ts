import "server-only";
import { promisify } from "node:util";
import { deflate } from "node:zlib";
import QRCode from "qrcode";
import sharp from "sharp";
import type { ApiResult } from "@/lib/api/types";
import type { DigitalBookPage } from "@/lib/orders/types";
import { paperSizePt, printableBox } from "@/lib/print/pageLayout";
import type { PdfGrayImage, PdfSeekPage } from "@/lib/print/pdf";
import { defaultPrintPrefs, type PrintPrefs } from "@/lib/print/settings";
import {
  DEFAULT_SEEK_TITLE,
  SEEK_FRONT_INSTRUCTION,
  SEEK_QR_CAPTION,
  chunkFrontItems,
  seekFrontCounts,
} from "@/lib/seek/frontItems";
import { layoutSeekFrontPage, type SeekFontKey } from "@/lib/seek/frontLayout";
import {
  SEEK_ITEMS_PER_FRONT_PAGE,
  isSeekDifficulty,
  seekAnswerKeyPath,
  seekFrontPageCount,
  type SeekCheck,
  type SeekDifficulty,
} from "@/lib/seek/types";
import { SITE_URL } from "@/lib/siteUrl";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { projectAccess } from "@/server/libraryAccess";
import { getSeekItems } from "@/server/seekItemsService";
import { getObjectBytes } from "@/server/storage/libraryFiles";

/**
 * Seek & Find front pages: what they list (from the exact sheet versions an order prints) and how
 * they are drawn. The page manifest only says "a front page goes here"; everything on it is read
 * and built here, on the server, so a client can never print a list that doesn't match the book.
 */

const deflateAsync = promisify(deflate);

/** Front pages are US Letter portrait, like the interior they sit in. */
const FRONT_PREFS: PrintPrefs = { ...defaultPrintPrefs, paper: "letter", orientation: "portrait" };

/** Longest side, in pixels, of an item picture on the front page (about 2.8 in at print size). */
const ITEM_PICTURE_PX = 420;
/** Width of the picture in the checkout preview. */
const PREVIEW_PICTURE_PX = 220;

export type SeekFrontEntry = {
  itemId: string;
  name: string;
  /** How many times the item is hidden in the printed pages. */
  count: number;
  /**
   * The item drawing in the "library" bucket: the one the printed versions were made with, else the
   * item's current drawing. For a frozen order it is the order's own copy.
   */
  imagePath: string;
};

/** What a book's front page is made of, read from the pages being printed. */
export type SeekFrontPlan = {
  /** Null when none of the book's albums is a Seek & Find game. */
  difficulty: SeekDifficulty | null;
  /** The game album the front page belongs to. */
  projectId: string | null;
  title: string;
  /** Items found on the printed versions, in the order they first appear. */
  items: SeekFrontEntry[];
  frontPageCount: number;
  /** The printed versions: where each sheet lives and what the vision check found on it. */
  revisions: Map<string, { imagePath: string; seekCheck: SeekCheck | null }>;
  /** True when read from an order's frozen answer key rather than from the live sheet versions. */
  frozen?: boolean;
};

/** A front page that can't be drawn because something it needs can't be read (an item's picture). */
export class SeekFrontError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "SeekFrontError";
  }
}

export const SEEK_ITEM_IMAGE_UNAVAILABLE = "SEEK_ITEM_IMAGE_UNAVAILABLE";

const IN_CHUNK = 100;

function chunked<T>(values: readonly T[], size = IN_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

function failure<T>(message: string, code?: string): ApiResult<T> {
  return { data: null, error: { message, ...(code ? { code } : {}) } };
}

function parseCheck(value: unknown): SeekCheck | null {
  if (!Array.isArray(value)) return null;
  const entries = value.filter(
    (e): e is SeekCheck[number] =>
      Boolean(e) && typeof e === "object" && typeof (e as { itemId?: unknown }).itemId === "string",
  );
  return entries.map((e) => ({
    itemId: e.itemId,
    found: e.found === true,
    box: Array.isArray(e.box) && e.box.length === 4 ? (e.box as [number, number, number, number]) : null,
    method: e.method === "composited" ? "composited" : "drawn",
    imagePath: typeof e.imagePath === "string" && e.imagePath ? e.imagePath : null,
  }));
}

/**
 * Items a book's front page lists: those found on the sheet versions in `pages` (print order),
 * with the album's title. Every version must belong to an album the user may use, the same rule
 * as reading the sheet itself.
 */
export async function seekFrontItemsForPages(
  userId: string,
  pages: readonly DigitalBookPage[],
): Promise<ApiResult<SeekFrontPlan>> {
  const photoPages = pages.filter((p): p is Extract<DigitalBookPage, { kind: "photo" }> => p.kind === "photo");
  const empty: SeekFrontPlan = {
    difficulty: null,
    projectId: null,
    title: DEFAULT_SEEK_TITLE,
    items: [],
    frontPageCount: 0,
    revisions: new Map(),
  };
  const revisionIds = [...new Set(photoPages.map((p) => p.revisionId))];
  if (revisionIds.length === 0) return { data: empty, error: null };

  const gone = () => failure<SeekFrontPlan>("One of the pages in this book is no longer available.", "NOT_FOUND");
  const db = getSupabaseAdmin();
  // `.in()` lists go in chunks: a long book would otherwise overflow the request URL.
  const revRows: { id: unknown; photo_id: unknown; storage_path: unknown; seek_check: unknown }[] = [];
  for (const ids of chunked(revisionIds)) {
    const { data, error: revError } = await db
      .from("library_sheet_revisions")
      .select("id, photo_id, storage_path, seek_check")
      .in("id", ids);
    if (revError) return failure(revError.message);
    revRows.push(...(data ?? []));
  }
  if (revRows.length !== revisionIds.length) return gone();

  const photoIds = [...new Set(revRows.map((r) => r.photo_id as string))];
  const photoRows: { id: unknown; project_id: unknown }[] = [];
  for (const ids of chunked(photoIds)) {
    const { data, error: photoError } = await db.from("library_photos").select("id, project_id").in("id", ids);
    if (photoError) return failure(photoError.message);
    photoRows.push(...(data ?? []));
  }
  if (photoRows.length !== photoIds.length) return gone();
  const projectOfPhoto = new Map(photoRows.map((p) => [p.id as string, p.project_id as string]));

  // Ownership: the same album access that reading a sheet needs (owner or active contributor).
  const projects = new Map<string, Record<string, unknown>>();
  try {
    for (const projectId of new Set(projectOfPhoto.values())) {
      const access = await projectAccess(userId, projectId);
      if (!access) return gone();
      projects.set(projectId, access.project);
    }
  } catch (e) {
    return failure(e instanceof Error ? e.message : "Could not check album access");
  }

  const revisions: SeekFrontPlan["revisions"] = new Map();
  const projectOfRevision = new Map<string, string>();
  for (const row of revRows) {
    const id = row.id as string;
    revisions.set(id, { imagePath: row.storage_path as string, seekCheck: parseCheck(row.seek_check) });
    projectOfRevision.set(id, projectOfPhoto.get(row.photo_id as string)!);
  }

  // The first album in the book that is a game owns the front page's title.
  let gameProjectId: string | null = null;
  for (const page of photoPages) {
    const projectId = projectOfRevision.get(page.revisionId)!;
    if (isSeekDifficulty(projects.get(projectId)?.seek_difficulty)) {
      gameProjectId = projectId;
      break;
    }
  }
  if (!gameProjectId) return { data: { ...empty, revisions }, error: null };
  const game = projects.get(gameProjectId)!;

  const counts = seekFrontCounts(
    photoPages.map((p) => ({
      revisionId: p.revisionId,
      // Only pages of game albums carry a check; anything else lists nothing.
      seekCheck: projectOfRevision.get(p.revisionId) === gameProjectId ? revisions.get(p.revisionId)!.seekCheck : null,
    })),
  );
  const items: SeekFrontEntry[] = [];
  try {
    const known = new Map<string, Awaited<ReturnType<typeof getSeekItems>>[number]>();
    for (const ids of chunked(counts.map((c) => c.itemId))) {
      for (const item of await getSeekItems(ids)) known.set(item.id, item);
    }
    for (const c of counts) {
      const item = known.get(c.itemId);
      // A deleted library item can't be drawn or named, so it can't be listed.
      if (!item) continue;
      // The drawing each version was made with; the item's current one only for versions without it.
      const imagePath = c.imagePath ?? item.storagePath;
      if (!imagePath) {
        return failure(`The picture of "${item.name}" is missing.`, SEEK_ITEM_IMAGE_UNAVAILABLE);
      }
      items.push({ itemId: item.id, name: item.name, count: c.count, imagePath });
    }
  } catch (e) {
    return failure(e instanceof Error ? e.message : "Could not load the Seek & Find items.");
  }

  return {
    data: {
      difficulty: game.seek_difficulty as SeekDifficulty,
      projectId: gameProjectId,
      title: ((game.seek_title as string | null) ?? "").trim() || DEFAULT_SEEK_TITLE,
      items,
      frontPageCount: seekFrontPageCount(items.length),
      revisions,
    },
    error: null,
  };
}

/** Public answer-key address the QR code points to. */
export function seekAnswerKeyUrl(token: string): string {
  return `${SITE_URL}${seekAnswerKeyPath(token)}?utm_source=book&utm_medium=qr&utm_campaign=seek_answers`;
}

/** QR modules for `url` (true = dark). */
function qrModules(url: string): boolean[][] {
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  return Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => Boolean(qr.modules.get(r, c))));
}

// ---------------------------------------------------------------- item pictures

type ItemPicture = { gray: PdfGrayImage; raw: Buffer };

const PICTURE_TTL_MS = 10 * 60 * 1000;
const PICTURE_CACHE_MAX = 200;
// Only pictures that were read are kept; a failed read is never cached, so the next build tries again.
const pictureCache = new Map<string, { at: number; picture: ItemPicture }>();

/** An item's drawing as 8-bit gray, white background, ready for the PDF. Throws if it can't be read. */
async function itemPicture(imagePath: string): Promise<ItemPicture> {
  const cached = pictureCache.get(imagePath);
  if (cached && Date.now() - cached.at < PICTURE_TTL_MS) return cached.picture;
  let picture: ItemPicture;
  try {
    const { bytes } = await getObjectBytes(imagePath);
    const out = await sharp(bytes)
      .rotate()
      .flatten({ background: "#ffffff" })
      .resize(ITEM_PICTURE_PX, ITEM_PICTURE_PX, { fit: "inside", withoutEnlargement: true, kernel: "lanczos3" })
      .grayscale()
      // Resizing can hand back three channels; keep one gray channel.
      .toColourspace("b-w")
      .raw()
      .toBuffer({ resolveWithObject: true });
    picture = {
      raw: out.data,
      gray: {
        width: out.info.width,
        height: out.info.height,
        bitsPerComponent: 8,
        // Mostly-white line art deflates to a few KB, which keeps a 24-item page small.
        deflated: await deflateAsync(out.data, { level: 9 }),
      },
    };
  } catch (e) {
    console.warn(JSON.stringify({ level: "warn", message: "Seek item picture unreadable", imagePath, error: String(e) }));
    throw new SeekFrontError("A picture on the Seek & Find front page couldn't be read. Please try again.", SEEK_ITEM_IMAGE_UNAVAILABLE);
  }
  if (pictureCache.size >= PICTURE_CACHE_MAX) pictureCache.delete(pictureCache.keys().next().value!);
  pictureCache.set(imagePath, { at: Date.now(), picture });
  return picture;
}

/** The pictures of `entries`. Printing needs every one (`strict`); the checkout preview shows a gap instead. */
async function loadPictures(entries: readonly SeekFrontEntry[], strict: boolean): Promise<(ItemPicture | null)[]> {
  return Promise.all(
    entries.map(async (e) => {
      try {
        return await itemPicture(e.imagePath);
      } catch (err) {
        if (strict) throw err;
        return null;
      }
    }),
  );
}

// ---------------------------------------------------------------- print pages

/**
 * The front pages as PDF pages, one per `SEEK_ITEMS_PER_FRONT_PAGE` items. Throws a SeekFrontError
 * if an item picture can't be read: a book never prints with a hole where a picture goes. `qrUrl` null draws a
 * placeholder where the QR code goes (checkout, before the order has an answer key).
 */
export async function renderSeekFrontPages(input: {
  title: string;
  items: readonly SeekFrontEntry[];
  qrUrl: string | null;
}): Promise<PdfSeekPage[]> {
  const chunks = chunkFrontItems(input.items, SEEK_ITEMS_PER_FRONT_PAGE);
  const qr = input.qrUrl ? qrModules(input.qrUrl) : null;
  return Promise.all(
    chunks.map(async (chunk, i) => {
      const pictures = await loadPictures(chunk, true);
      return {
        pageKind: "seek" as const,
        printPrefs: FRONT_PREFS,
        title: input.title,
        instruction: SEEK_FRONT_INSTRUCTION,
        items: chunk.map((item, j) => ({ name: item.name, count: item.count, image: pictures[j]?.gray ?? null })),
        qr,
        qrCaption: SEEK_QR_CAPTION,
        pageLabel: chunks.length > 1 ? `Page ${i + 1} of ${chunks.length}` : null,
      };
    }),
  );
}

// ---------------------------------------------------------------- checkout preview

type Fontkit = typeof import("@pdf-lib/fontkit");
type FontkitFont = ReturnType<Fontkit["create"]>;
let previewFonts: Promise<Record<SeekFontKey, FontkitFont>> | null = null;

/** The same PT Sans faces the PDF embeds, opened for measuring and for turning letters into outlines. */
function loadPreviewFonts() {
  previewFonts ??= (async () => {
    const fontkit = (await import("@pdf-lib/fontkit")).default;
    const [{ storybookRegularFontBase64 }, { storybookBoldFontBase64 }] = await Promise.all([
      import("@/lib/print/fonts/storybookRegularFont"),
      import("@/lib/print/fonts/storybookBoldFont"),
    ]);
    return {
      regular: fontkit.create(Buffer.from(storybookRegularFontBase64, "base64")),
      bold: fontkit.create(Buffer.from(storybookBoldFontBase64, "base64")),
    };
  })();
  return previewFonts;
}

/**
 * Pictures of the front pages for the checkout and proof, as PNG data URLs. Drawn from the same
 * layout as the PDF; letters are outlines, so no system font is needed on the server.
 */
export async function renderSeekFrontPreviews(input: {
  title: string;
  items: readonly SeekFrontEntry[];
}): Promise<string[]> {
  const fonts = await loadPreviewFonts();
  const [width, height] = paperSizePt(FRONT_PREFS);
  const area = printableBox(width, height);
  const chunks = chunkFrontItems(input.items, SEEK_ITEMS_PER_FRONT_PAGE);
  const previews: string[] = [];

  for (const [pageIndex, chunk] of chunks.entries()) {
    const pictures = await loadPictures(chunk, false);
    const thumbs = await Promise.all(
      pictures.map(async (p) =>
        p
          ? (
              await sharp(p.raw, { raw: { width: p.gray.width, height: p.gray.height, channels: 1 } })
                .resize({ width: PREVIEW_PICTURE_PX, height: PREVIEW_PICTURE_PX, fit: "inside", withoutEnlargement: true })
                .png()
                .toBuffer()
            ).toString("base64")
          : null,
      ),
    );
    const ops = layoutSeekFrontPage({
      area,
      title: input.title,
      instruction: SEEK_FRONT_INSTRUCTION,
      items: chunk.map((item, i) => ({
        name: item.name,
        count: item.count,
        aspect: pictures[i] ? pictures[i]!.gray.width / pictures[i]!.gray.height : null,
      })),
      qr: null,
      qrCaption: SEEK_QR_CAPTION,
      pageLabel: chunks.length > 1 ? `Page ${pageIndex + 1} of ${chunks.length}` : null,
      measure: (text, font, size) => (fonts[font].layout(text).advanceWidth * size) / fonts[font].unitsPerEm,
      sanitize: (text, font) =>
        Array.from(text)
          .filter((ch) => fonts[font].hasGlyphForCodePoint(ch.codePointAt(0)!))
          .join("")
          .replace(/\s+/g, " ")
          .trim(),
    });

    const shapes = ops.map((op) => {
      if (op.op === "text") {
        const font = fonts[op.font];
        const run = font.layout(op.text);
        const scale = op.size / font.unitsPerEm;
        let pen = 0;
        const paths = run.glyphs.map((glyph, i) => {
          const position = run.positions[i];
          const d = glyph.path.toSVG();
          const at = pen + (position?.xOffset ?? 0);
          pen += position?.xAdvance ?? glyph.advanceWidth;
          return d ? `<path transform="translate(${at} ${position?.yOffset ?? 0})" d="${d}"/>` : "";
        });
        return `<g transform="translate(${op.x} ${op.baseline}) scale(${scale} ${-scale})" fill="#000">${paths.join("")}</g>`;
      }
      if (op.op === "line") {
        return `<line x1="${op.x1}" y1="${op.y1}" x2="${op.x2}" y2="${op.y2}" stroke="#000" stroke-width="${op.width}"/>`;
      }
      if (op.op === "rect") {
        return op.mode === "fill"
          ? `<rect x="${op.x}" y="${op.y}" width="${op.width}" height="${op.height}" fill="#000"/>`
          : `<rect x="${op.x}" y="${op.y}" width="${op.width}" height="${op.height}" fill="none" stroke="#000" stroke-width="${op.lineWidth ?? 1}"${op.dash ? ` stroke-dasharray="${op.dash.join(" ")}"` : ""}/>`;
      }
      const thumb = thumbs[op.item];
      return thumb
        ? `<image x="${op.x}" y="${op.y}" width="${op.width}" height="${op.height}" href="data:image/png;base64,${thumb}"/>`
        : "";
    });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width * 1.25)}" height="${Math.round(height * 1.25)}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#fff"/>${shapes.join("")}</svg>`;
    const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true }).toBuffer();
    previews.push(`data:image/png;base64,${png.toString("base64")}`);
  }
  return previews;
}
