import sharp from "sharp";
import {
  buildPhotoColoringPrompt,
  buildPhotoCorrectionPrompt,
  buildPhotoPortraitPrompt,
} from "@/lib/ai/prompts";
import { parsePhotoDataUrl } from "@/lib/ai/photoDataUrl";
import {
  displayedSize,
  inferPhotoLayout,
  layoutRatio,
  letterCanvas,
  letterCanvasFor,
  photoLayoutRetryNote,
  sheetOrientationMismatch,
  type PhotoLayout,
} from "@/lib/photo/orientation";
import type { ParsedPhoto } from "@/lib/ai/photoDataUrl";
import { createImageGenerator, type ImageReference } from "@/lib/ai/image";
import type { ColoringAI } from "@/lib/ai/types";
import { verifySeekItems } from "@/lib/ai/seekVerify";
import { compositeSeekItems } from "@/lib/seek/composite";
import type { SeekCheck, SeekItemWithImage } from "@/lib/seek/types";
import { fallbackPanel, findBlankBoard } from "@/lib/wordSearch/board";
import { clearBoard, compositePuzzle } from "@/lib/wordSearch/render";
import type { WordSearchPuzzle } from "@/lib/wordSearch/types";
import { toPhotoLineArtPng } from "@/lib/print/lineArt";
import { defaultPrintPrefs, type PrintPrefs } from "@/lib/print/settings";
import {
  alreadyOrientedMessage,
  type GeneratedPhoto,
  type PhotoColoringCorrectRequest,
  type PhotoColoringGenerateRequest,
  type PhotoImageSizeHint,
  type PhotoSheetResult,
  type PhotoPortraitRequest,
  type ReframeTarget,
} from "@/lib/session/photoTypes";
import type { GeneratedSheet } from "@/lib/session/types";
import type { VisionCostOperation } from "@/lib/visionCost/types";

async function layoutForPhotoBytes(
  bytes: Buffer,
  printPrefs: PrintPrefs,
  hint?: PhotoImageSizeHint,
) {
  try {
    const meta = await sharp(bytes).metadata();
    if (meta.width && meta.height) {
      // Measure the photo as a person sees it (EXIF rotation applied).
      const size = displayedSize(meta.width, meta.height, meta.orientation);
      return inferPhotoLayout(size.width, size.height);
    }
  } catch {
    /* fall through */
  }
  // The client measured the original at upload; trust that before guessing.
  if (hint) return inferPhotoLayout(hint.width, hint.height);
  return inferPhotoLayout(
    printPrefs.orientation === "landscape" ? 1600 : 1200,
    printPrefs.orientation === "landscape" ? 900 : 1600,
  );
}

/**
 * Longest edge (px) of an image sent to the model. The models shrink inputs to
 * about this size anyway, so sending a full-resolution camera photo only adds
 * upload and processing time (5–13 s per request in testing). Override with
 * IMAGE_INPUT_MAX_EDGE.
 */
function modelInputMaxEdge(): number {
  const raw = Number.parseInt(process.env.IMAGE_INPUT_MAX_EDGE ?? "", 10);
  return Number.isFinite(raw) && raw >= 512 ? raw : 1536;
}

/**
 * The photo as the model should see it: upright (EXIF rotation baked in, so it
 * matches the layout measured from it) and no larger than the model needs.
 * Anything sharp cannot decode passes through unchanged.
 */
async function photoForModel(photo: ParsedPhoto): Promise<ParsedPhoto> {
  try {
    const meta = await sharp(photo.bytes).metadata();
    const maxEdge = modelInputMaxEdge();
    const rotated = Boolean(meta.orientation && meta.orientation !== 1);
    const oversized = Math.max(meta.width ?? 0, meta.height ?? 0) > maxEdge;
    if (!rotated && !oversized) return photo;
    const bytes = await sharp(photo.bytes)
      .rotate()
      .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
    return { bytes, base64: bytes.toString("base64"), mediaType: "image/jpeg" };
  } catch {
    return photo;
  }
}

/** A previous coloring sheet as the model should see it: kept as PNG (crisp lines), capped in size. */
async function sheetForModel(sheet: ParsedPhoto): Promise<ParsedPhoto> {
  try {
    const meta = await sharp(sheet.bytes).metadata();
    const maxEdge = modelInputMaxEdge();
    if (Math.max(meta.width ?? 0, meta.height ?? 0) <= maxEdge) return sheet;
    const bytes = await sharp(sheet.bytes)
      .resize({ width: maxEdge, height: maxEdge, fit: "inside" })
      .png({ compressionLevel: 6 })
      .toBuffer();
    return { bytes, base64: bytes.toString("base64"), mediaType: "image/png" };
  } catch {
    return sheet;
  }
}

/**
 * Last resort when the model keeps drawing the wrong way round: seat the whole
 * drawing on a white canvas of the photo's shape rather than hand back a sheet
 * that would print sideways.
 */
async function fitToLayout(
  file: { base64: string; mediaType: string },
  layout: PhotoLayout,
): Promise<{ base64: string; mediaType: string }> {
  const ratio = layoutRatio(layout);
  const meta = await sharp(Buffer.from(file.base64, "base64")).metadata();
  const longEdge = Math.max(meta.width ?? 0, meta.height ?? 0, 1024);
  const width = Math.round(ratio >= 1 ? longEdge : longEdge * ratio);
  const height = Math.round(ratio >= 1 ? longEdge / ratio : longEdge);
  const bytes = await sharp(Buffer.from(file.base64, "base64"))
    .resize(width, height, { fit: "contain", background: "#ffffff" })
    .png()
    .toBuffer();
  return { base64: bytes.toString("base64"), mediaType: "image/png" };
}

async function toSheet(
  file: { base64: string; mediaType: string },
  showTitle: boolean,
  referenceBase64?: string,
): Promise<GeneratedSheet> {
  const lineArtBase64 = await toPhotoLineArtPng(file.base64, { referenceBase64 });
  return {
    title: showTitle ? "My photo coloring page" : "Coloring page",
    imageDataUrl: `data:image/png;base64,${lineArtBase64}`,
    mimeType: "image/png",
  };
}

async function isWrongWayRound(
  file: { base64: string },
  layout: PhotoLayout,
): Promise<boolean> {
  try {
    const meta = await sharp(Buffer.from(file.base64, "base64")).metadata();
    if (!meta.width || !meta.height) return false;
    const size = displayedSize(meta.width, meta.height, meta.orientation);
    return sheetOrientationMismatch(layout, size.width, size.height);
  } catch {
    return false;
  }
}

/** True when an image is within 2% of the canvas's aspect ratio. */
async function hasLetterShape(file: { base64: string }, layout: PhotoLayout): Promise<boolean> {
  try {
    const meta = await sharp(Buffer.from(file.base64, "base64")).metadata();
    if (!meta.width || !meta.height) return true;
    const size = displayedSize(meta.width, meta.height, meta.orientation);
    return Math.abs(size.width / size.height / layoutRatio(layout) - 1) <= 0.02;
  } catch {
    return true;
  }
}

/**
 * The US Letter canvas (3:4 or 4:3) a sheet is drawn on: the page's own shape when it was turned
 * the other way, else the photo's.
 */
function pageCanvas(photoLayout: PhotoLayout, pageOrientation?: ReframeTarget): PhotoLayout {
  return pageOrientation ? letterCanvas(pageOrientation) : letterCanvasFor(photoLayout);
}

/** The hidden items' reference images, captioned for the model; sent after the photo or current sheet. */
async function seekReferences(items: SeekItemWithImage[]): Promise<ImageReference[]> {
  return Promise.all(
    items.map(async (item, i) => {
      let base64 = item.base64;
      let mediaType = item.mediaType;
      try {
        // The reference is a simple outline drawing; a modest size is plenty and cheaper to send.
        const bytes = await sharp(Buffer.from(item.base64, "base64"))
          .flatten({ background: "#ffffff" })
          .resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true })
          .png({ compressionLevel: 6 })
          .toBuffer();
        base64 = bytes.toString("base64");
        mediaType = "image/png";
      } catch {
        /* send it as it is */
      }
      return {
        base64,
        mediaType,
        caption: `HIDDEN ITEM #${i + 1} — ${item.name}: draw exactly this object, ONCE, cleverly hidden in the scene. Copy its design; do not add any other object of the same kind.`,
      };
    }),
  );
}

function seekPromptItems(items: SeekItemWithImage[] | undefined) {
  return (items ?? []).map((item, i) => ({ index: i + 1, name: item.name }));
}

function sheetBase64(sheet: GeneratedSheet): string {
  return sheet.imageDataUrl.slice(sheet.imageDataUrl.indexOf(",") + 1);
}

/** Past this much of the request's time, the Seek & Find redraw is skipped (the route allows 300s in all). */
const SEEK_REDRAW_BUDGET_MS = 55_000;

/**
 * Seek & Find: check the finished page for its hidden items; if some are genuinely missing, or an
 * item shows up more than once, redraw it once naming them (time permitting). Whatever is still
 * missing is pasted in from its reference drawing. The check runs on the cleaned-up line art (what
 * is printed), and pasting happens last, after the line-art cleanup, so the pasted lines are not
 * thinned or removed by it and stay crisp.
 *
 * An item is only ever pasted when the check positively says it is not on the page at all. Pasting
 * one that was drawn in another design, or pasting everything because the check could not run,
 * would put that item on the page twice, which spoils the game; such an item is left as drawn and
 * recorded as not found (the studio shows it, and the customer can remake the page).
 */
async function ensureSeekItems(
  items: SeekItemWithImage[],
  first: GeneratedSheet,
  redraw: (followUp: string) => Promise<GeneratedSheet>,
  startedAt: number,
): Promise<{ sheet: GeneratedSheet; check: SeekCheck }> {
  let sheet = first;
  let verified = await verifySeekItems({ sheetBase64: sheetBase64(sheet), items });
  if (!verified.ok) verified = await verifySeekItems({ sheetBase64: sheetBase64(sheet), items });
  const problems = (result: typeof verified) =>
    result.entries.filter((entry, i) => !entry.found || result.repeated[i]).length;
  let worst = problems(verified);

  if (verified.ok && worst > 0 && Date.now() - startedAt <= SEEK_REDRAW_BUDGET_MS) {
    const label = (i: number) => `HIDDEN ITEM #${i + 1} (${items[i].name})`;
    const missing = items.map((_, i) => i).filter((i) => !verified.entries[i]?.found);
    const repeated = items.map((_, i) => i).filter((i) => verified.repeated[i]);
    const notes = [
      missing.length > 0
        ? `these hidden items were left out or did not match their reference image: ${missing.map(label).join(", ")}`
        : "",
      repeated.length > 0
        ? `these hidden items appear more than once (or have look-alikes of the same kind elsewhere in the scene): ${repeated.map(label).join(", ")}. Each must appear EXACTLY ONCE, and nothing else in the scene may be the same kind of object`
        : "",
    ].filter(Boolean);
    try {
      const retried = await redraw(
        `CORRECTION: in the previous attempt ${notes.join("; and ")}. Draw the whole page again with EVERY hidden item present exactly once, each looking exactly like its HIDDEN ITEM reference image, its complete outline fully visible, white inside, never solid black, and still cleverly hidden in the busy scene. Keep everything else the same.`,
      );
      const retryCheck = await verifySeekItems({ sheetBase64: sheetBase64(retried), items });
      // An unreadable check of the redraw proves nothing about it: keep the first drawing.
      if (retryCheck.ok && problems(retryCheck) <= worst) {
        sheet = retried;
        verified = retryCheck;
        worst = problems(retryCheck);
      }
    } catch {
      /* keep the first drawing; truly missing items are pasted in below */
    }
  }

  let check = verified.entries;
  // Only when the check ran and found no trace of the item at all (see above).
  const gaps = verified.ok
    ? items.filter((_, i) => !check[i]?.found && !verified.drawnOffDesign[i])
    : [];
  if (gaps.length > 0) {
    const pasted = await compositeSeekItems({ sheetBase64: sheetBase64(sheet), items: gaps });
    const byId = new Map(pasted.entries.map((entry) => [entry.itemId, entry]));
    check = check.map((entry) => byId.get(entry.itemId) ?? entry);
    sheet = { ...sheet, imageDataUrl: `data:image/png;base64,${pasted.base64}`, mimeType: "image/png" };
  }
  // Record the drawing each item was made with, so touch-ups, front pages and answer keys keep it.
  const pathById = new Map(items.map((item) => [item.id, item.storagePath]));
  check = check.map((entry) => ({ ...entry, imagePath: pathById.get(entry.itemId) ?? null }));
  return { sheet, check };
}

/** Past this much of the request's time, a page without a usable board is not drawn again. */
const BOARD_RETRY_BUDGET_MS = 120_000;

const BOARD_RETRY_NOTE =
  "CORRECTION: the previous attempt had no usable puzzle board. Draw the page again with a LARGE board in the middle of the page whose inside is a straight-sided rectangle, COMPLETELY EMPTY WHITE: no letters, lines, grid, decorations or drawings inside it, and no decorations sticking into it from the border.";

async function drawFromReferences(
  operation: VisionCostOperation,
  prompt: string,
  references: ImageReference[],
  layout: PhotoLayout,
  showTitle: boolean,
  /** Sheet being edited; the result is matched to its stroke weight. */
  weightReferenceBase64?: string,
  /** Seek & Find items to hide on the page; their references are appended and the result is checked. */
  seekItems?: SeekItemWithImage[],
  /** When the request started; the Seek & Find redraw is skipped once too much time has gone. */
  startedAt: number = Date.now(),
  /** Word Search: the puzzle laid onto the blank board the model draws. */
  puzzle?: WordSearchPuzzle,
): Promise<PhotoSheetResult> {
  const images = createImageGenerator();
  const allReferences = seekItems?.length ? [...references, ...(await seekReferences(seekItems))] : references;
  const request = { operation, prompt, references: allReferences, layout, purpose: "lineArt" as const };

  const draw = async (
    extra: Partial<typeof request> & { followUps?: string[] } = {},
    /** The Seek & Find redraw skips the wrong-way-round retry: it is fitted instead, to save time. */
    skipLayoutRetry = false,
  ) => {
    const attempt = { ...request, ...extra };
    let file = await images.generate(attempt);

    // The model sometimes ignores the requested aspect ratio. Check, retry once
    // with a firm correction, then fit onto the right canvas as a last resort.
    if (!skipLayoutRetry && (await isWrongWayRound(file, layout))) {
      try {
        file = await images.generate({
          ...attempt,
          followUps: [...(attempt.followUps ?? []), photoLayoutRetryNote(layout)],
        });
      } catch {
        /* keep the first image; it is fitted below */
      }
    }
    if (await isWrongWayRound(file, layout) || !(await hasLetterShape(file, layout))) {
      file = await fitToLayout(file, layout);
    }

    return toSheet(file, showTitle, weightReferenceBase64);
  };

  /**
   * Word Search: find the blank board on the drawn page and lay the puzzle into it. A page without
   * a usable board is drawn once more; after that the puzzle goes on a panel drawn in code, so a
   * word-search page never comes back without its puzzle.
   */
  const drawWithBoard = async (
    extra: Partial<typeof request> & { followUps?: string[] } = {},
    skipLayoutRetry = false,
  ): Promise<PhotoSheetResult> => {
    let sheet: PhotoSheetResult = await draw(extra, skipLayoutRetry);
    if (!puzzle) return sheet;
    let found = await findBlankBoard(sheetBase64(sheet));
    if (!found && Date.now() - startedAt < BOARD_RETRY_BUDGET_MS) {
      try {
        const again = await draw({ ...extra, followUps: [...(extra.followUps ?? []), BOARD_RETRY_NOTE] }, true);
        const foundAgain = await findBlankBoard(sheetBase64(again));
        if (foundAgain) {
          sheet = again;
          found = foundAgain;
        }
      } catch {
        /* keep the first page; the puzzle goes on a panel */
      }
    }
    const box = found?.box ?? fallbackPanel(layout.orientation);
    const method = found ? ("board" as const) : ("panel" as const);
    const composed = await compositePuzzle({ sheetBase64: sheetBase64(sheet), puzzle, box, method });
    return {
      ...sheet,
      imageDataUrl: `data:image/png;base64,${composed}`,
      mimeType: "image/png",
      wordSearch: { puzzle, box, method },
    };
  };

  const sheet = await drawWithBoard();
  if (!seekItems?.length) return sheet;

  const done = await ensureSeekItems(
    seekItems,
    sheet,
    (followUp) => drawWithBoard({ operation: "seekRetry", followUps: [followUp] }, true),
    startedAt,
  );
  return { ...done.sheet, seekCheck: done.check };
}

export function createPhotoHandlers(): Pick<
  ColoringAI,
  "photoToColoring" | "correctPhotoColoring" | "photoToPortrait"
> {
  return {
    async photoToPortrait(input: PhotoPortraitRequest): Promise<GeneratedPhoto> {
      const photo = await photoForModel(parsePhotoDataUrl(input.photoDataUrl));
      const want = input.target ?? "portrait";
      const from = want === "portrait" ? "landscape" : "portrait";
      const source = await layoutForPhotoBytes(photo.bytes, { ...defaultPrintPrefs, orientation: from }, input.image);
      if (source.orientation !== from) {
        throw new Error(alreadyOrientedMessage(want));
      }
      // The reframed photo takes the printed page's shape: 3:4 portrait or 4:3 landscape.
      const target = letterCanvas(want);
      const images = createImageGenerator();
      const request = {
        operation: "photoToPortrait" as const,
        prompt: buildPhotoPortraitPrompt(source, target),
        references: [
          {
            base64: photo.base64,
            mediaType: photo.mediaType,
            caption:
              "REFERENCE PHOTOGRAPH — the people and key content here must all appear in the result, unchanged.",
          },
        ],
        layout: target,
        purpose: "photo" as const,
      };

      let file = await images.generate(request);
      if (await isWrongWayRound(file, target)) {
        file = await images.generate({
          ...request,
          followUps: [
            want === "portrait"
              ? `CORRECTION: the previous attempt was not portrait. Produce the same photograph again on a PORTRAIT canvas (${target.aspectRatio}) that is taller than it is wide. Do not rotate the scene or turn it on its side.`
              : `CORRECTION: the previous attempt was not landscape. Produce the same photograph again on a LANDSCAPE canvas (${target.aspectRatio}) that is wider than it is tall. Do not rotate the scene or turn it on its side.`,
          ],
        });
        // Padding a photo onto a white canvas is not a portrait photo; let the caller retry.
        if (await isWrongWayRound(file, target)) {
          throw new Error(`Could not reframe this photo as ${want === "portrait" ? "a portrait" : "a landscape"}. Please try again.`);
        }
      }

      // Upscale to the letter page at 300 PPI (and trim any sliver off 3:4) so it prints sharp.
      const { data, info } = await sharp(Buffer.from(file.base64, "base64"))
        .rotate()
        .resize(target.width, target.height, { fit: "cover", kernel: "lanczos3" })
        .jpeg({ quality: 92, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
      return {
        imageDataUrl: `data:image/jpeg;base64,${data.toString("base64")}`,
        mimeType: "image/jpeg",
        width: info.width,
        height: info.height,
      };
    },

    async photoToColoring(input: PhotoColoringGenerateRequest) {
      const photo = await photoForModel(parsePhotoDataUrl(input.photoDataUrl));
      const layout = await layoutForPhotoBytes(photo.bytes, input.printPrefs, input.image);
      const canvas = pageCanvas(layout, input.pageOrientation);
      const prompt = buildPhotoColoringPrompt(
        input.printPrefs,
        layout,
        canvas,
        input.designTheme,
        seekPromptItems(input.seekItems),
        input.seekDifficulty,
        input.wordSearch ? { wordTheme: input.wordSearch.wordTheme } : null,
      );
      const reshaped = canvas.orientation !== layout.orientation;
      const seekScene = (input.seekItems?.length ?? 0) > 0;

      return drawFromReferences(
        "photoToColoring",
        prompt,
        [
          {
            base64: photo.base64,
            mediaType: photo.mediaType,
            caption: input.wordSearch && !seekScene
              ? `REFERENCE PHOTOGRAPH — the stars of the page: the people in it (how many, their faces, hair, expressions and arrangement) must carry over exactly, now holding up a blank puzzle board as the instructions say. Outlines only: never fill regions with solid black.`
              : seekScene
              ? `REFERENCE PHOTOGRAPH — the stars of the page: the people in it (how many, their faces, hair, expressions, poses and arrangement) must carry over exactly. Everything around them is a NEW seek-and-find scene, as the instructions say${input.designTheme ? ", in the DESIGN THEME's world" : ", grown from this photo's setting"}. Outlines only: never fill regions with solid black.`
              : input.designTheme
              ? `REFERENCE PHOTOGRAPH — the people in it (how many, their faces, hair, expressions, poses and arrangement) must carry over exactly; the setting, costumes and drawing style follow the DESIGN THEME in the instructions. Outlines only: never fill regions with solid black.`
              : reshaped
              ? `REFERENCE PHOTOGRAPH — draw every person and key object in it faithfully, recomposed for a ${canvas.orientation} page as the canvas rules say. Outlines only: never fill regions with solid black. Do not add people, objects, or background scribbles.`
              : "REFERENCE PHOTOGRAPH — trace the FULL frame faithfully (all people, full width). Outlines only: never fill regions with solid black. Do not zoom, crop, or add background scribbles.",
          },
        ],
        canvas,
        input.wordSearch ? false : input.printPrefs.showTitle,
        undefined,
        input.seekItems,
        input.seekStartedAt,
        input.wordSearch?.puzzle,
      );
    },

    async correctPhotoColoring(input: PhotoColoringCorrectRequest) {
      const photo = await photoForModel(parsePhotoDataUrl(input.photoDataUrl));
      let sheet = parsePhotoDataUrl(input.sheetDataUrl);
      // Word Search: the letters are taken off the board before the model sees the page, so a
      // touch-up never redraws them; the same puzzle is laid in again afterwards.
      if (input.wordSearch) {
        const cleared = await clearBoard(sheet.base64, input.wordSearch.box);
        sheet = parsePhotoDataUrl(`data:image/png;base64,${cleared}`);
      }
      const sheetInput = await sheetForModel(sheet);
      const layout = await layoutForPhotoBytes(photo.bytes, input.printPrefs, input.image);
      const canvas = pageCanvas(layout, input.pageOrientation);
      const prompt = buildPhotoCorrectionPrompt(
        input.printPrefs,
        input.corrections,
        layout,
        canvas,
        seekPromptItems(input.seekItems),
        Boolean(input.wordSearch),
      );

      // The current sheet goes first: it is the page being edited, and the image models hold the
      // first input most faithfully. With the photo first, a second edit was redrawn from the
      // photo and quietly undid the earlier ones.
      return drawFromReferences(
        "correctPhotoColoring",
        prompt,
        [
          {
            base64: sheetInput.base64,
            mediaType: sheetInput.mediaType,
            caption:
              "CURRENT COLORING SHEET — the page to edit. It already includes the user's earlier edits; keep everything on it, with the same line weight and layout, except what the new requests change.",
          },
          {
            base64: photo.base64,
            mediaType: photo.mediaType,
            caption:
              "ORIGINAL PHOTOGRAPH — reference only, for the look of details a request asks about. Do not redraw the page from it or undo differences between it and the current sheet.",
          },
        ],
        canvas,
        input.wordSearch ? false : input.printPrefs.showTitle,
        sheet.base64,
        input.seekItems,
        input.seekStartedAt,
        input.wordSearch?.puzzle,
      );
    },
  };
}
