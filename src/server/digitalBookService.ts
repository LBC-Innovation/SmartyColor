import "server-only";
import { after } from "next/server";
import { renderWordKeyPages, wordKeyPlanForPages } from "@/server/wordKeyService";
import type { ApiResult } from "@/lib/api/types";
import { INSUFFICIENT_CREDITS_CODE } from "@/lib/credits/pricing";
import { normalizeGiftNote } from "@/lib/orders/giftNote";
import type { DigitalBookPage } from "@/lib/orders/types";
import {
  DIGITAL_FORMAT,
  WALGREENS_COVER_PAGES,
  WALGREENS_FORMAT,
  WALGREENS_MAX_FILE_BYTES,
  walgreensPageLimitMessage,
} from "@/lib/print/bookBindings";
import { normalizeCoverDesign } from "@/lib/print/bookCover";
import { isJpeg, wrapWithCovers } from "@/lib/print/localPrintPdf";
import { WALGREENS_PRICE_SKU } from "@/lib/walgreens/fee";
import { pickupStoreFromInput } from "@/lib/walgreens/types";
import {
  sheetsToPdf,
  type PdfBlankPage,
  type PdfNotePage,
  type PdfSeekPage,
  type PdfSheetImage,
  type PdfSheetPage,
} from "@/lib/print/pdf";
import { defaultPrintPrefs, type PrintPrefs } from "@/lib/print/settings";
import { getSupabaseAdmin } from "@/lib/supabase/service";
import { revisionDataUrlById } from "@/server/libraryImages";
import { compactCoverJpeg, prepareInteriorSheet } from "@/server/printSheets";
import { createOrGetAnswerKey, newAnswerKeyToken, prepareSeekForOrder } from "@/server/seekAnswerKeysService";
import {
  SeekFrontError,
  renderSeekFrontPages,
  seekFrontItemsForPages,
  type SeekFrontPlan,
} from "@/server/seekFrontPageService";
import { chargeableCents } from "@/server/pricingService";
import {
  bookPhotosUrl,
  newPhotoLinkToken,
  photoIdsForPages,
  preparePhotoLinkForOrder,
  storePhotoLinkForOrder,
} from "@/server/bookPhotoLinksService";
import { getObjectBytes, putObject, removeObjects } from "@/server/storage/libraryFiles";
import { seekMismatchLogLine } from "@/lib/seek/orderRejection";

/** Digital books are always US Letter portrait, like the book-order preview. */
const BOOK_PREFS: PrintPrefs = { ...defaultPrintPrefs, paper: "letter", orientation: "portrait" };
const ROTATIONS = [0, 90, 180, 270];

type PhotoBookPage = Extract<DigitalBookPage, { kind: "photo" }>;

/** Sheets prepared at once when building a book: enough to overlap storage reads, few enough to bound memory. */
const SHEET_CONCURRENCY = 6;

/** Map over items with at most `limit` running at once, keeping results in input order. */
async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function log(level: string, message: string, ctx: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level, message, ...ctx }));
}

/** Validate a page manifest from untrusted input; null when it isn't a usable book. */
export function parsePages(input: unknown, maxPages = DIGITAL_FORMAT.maxPages): DigitalBookPage[] | null {
  if (!Array.isArray(input) || input.length < 1 || input.length > maxPages) return null;
  const pages: DigitalBookPage[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return null;
    const p = raw as Record<string, unknown>;
    if (p.kind === "blank") {
      // A blank back is empty or, when the customer asked for it, ruled for writing.
      const variant = p.variant === "lined" ? "lined" : "plain";
      pages.push(p.back === true ? { kind: "blank", variant, back: true } : { kind: "blank", variant });
    } else if (p.kind === "note") {
      // A gift note opens the book; there is only ever one.
      const text = normalizeGiftNote(p.text);
      if (!text || pages.length > 0) return null;
      pages.push({ kind: "note", text });
    } else if (p.kind === "seek") {
      // Front pages carry no content (the server builds them), only their place: after the gift
      // note and ahead of every picture, numbered 1, 2, 3 in order.
      const seekSoFar = pages.filter((page) => page.kind === "seek").length;
      const leading = pages.every((page) => page.kind === "note" || page.kind === "seek" || (page.kind === "blank" && page.back === true));
      if (p.index !== seekSoFar + 1 || !leading) return null;
      pages.push({ kind: "seek", index: seekSoFar + 1 });
    } else if (p.kind === "wordKey") {
      // Answer-key pages carry no content, only their place; numbered 1, 2, 3 in order.
      const soFar = pages.filter((page) => page.kind === "wordKey").length;
      if (p.index !== soFar + 1) return null;
      pages.push({ kind: "wordKey", index: soFar + 1 });
    } else if (p.kind === "photo") {
      if (typeof p.revisionId !== "string" || !p.revisionId) return null;
      const rotation = typeof p.rotation === "number" ? p.rotation : 0;
      if (!ROTATIONS.includes(rotation)) return null;
      pages.push({
        kind: "photo",
        revisionId: p.revisionId,
        rotation: rotation as 0 | 90 | 180 | 270,
        mirrored: p.mirrored === true,
        ...(p.fit === "full" ? { fit: "full" as const } : {}),
      });
    } else {
      return null;
    }
  }
  return pages.some((p) => p.kind === "photo") ? pages : null;
}

/** Build the book PDF from a manifest, reading each sheet the user owns from storage. */
export async function buildPdf(
  userId: string,
  pages: DigitalBookPage[],
  options: {
    gutterIn?: number;
    bleedIn?: number;
    /**
     * Seek & Find front pages: the list they show and the QR address (null draws a placeholder).
     * Without it, a book's front pages are worked out here from its own pages.
     */
    seek?: { plan: SeekFrontPlan; qrUrl: string | null } | null;
    /** Re-encode a sheet for the page it sits on (print orders resample it to print resolution). */
    prepareSheet?: (dataUrl: string, page: PhotoBookPage) => Promise<PdfSheetImage>;
  } = {},
): Promise<ApiResult<Uint8Array>> {
  // A sheet is prepared for its placement, so the same sheet turned or fitted differently is a new entry.
  const seekPageCount = pages.filter((page) => page.kind === "seek").length;
  let seekPages: PdfSeekPage[] = [];
  if (seekPageCount > 0) {
    let plan = options.seek?.plan;
    if (!plan) {
      const planned = await seekFrontItemsForPages(userId, pages);
      if (planned.error) return { data: null, error: planned.error };
      plan = planned.data!;
    }
    if (plan.frontPageCount !== seekPageCount) {
      console.warn(
        seekMismatchLogLine({
          where: "buildBookPdf",
          userId,
          orderId: null,
          sentPages: seekPageCount,
          serverPages: plan.frontPageCount,
          difficulty: plan.difficulty,
          itemCount: plan.items.length,
        }),
      );
      return {
        data: null,
        error: {
          message: "The Seek & Find list for this book has changed. Please review your book again.",
          code: "SEEK_PAGES_CHANGED",
        },
      };
    }
    try {
      seekPages = await renderSeekFrontPages({ title: plan.title, items: plan.items, qrUrl: options.seek?.qrUrl ?? null });
    } catch (e) {
      if (e instanceof SeekFrontError) return { data: null, error: { message: e.message, code: e.code } };
      return { data: null, error: { message: "The Seek & Find front page couldn't be prepared." } };
    }
  }

  // Word Search answer keys: worked out from the puzzles on the printed versions, and refused when
  // the count the customer saw no longer matches (a page was remade since).
  const wordKeyCount = pages.filter((page) => page.kind === "wordKey").length;
  let wordKeyImages: string[] = [];
  {
    const planned = await wordKeyPlanForPages(
      userId,
      pages.flatMap((page, i) => (page.kind === "photo" ? [{ revisionId: page.revisionId, pageNumber: i + 1 }] : [])),
    );
    if (planned.error) return { data: null, error: planned.error };
    if (planned.data!.pageCount !== wordKeyCount) {
      return {
        data: null,
        error: { message: "The answer key for this book has changed. Please review your book again.", code: "WORD_KEY_PAGES_CHANGED" },
      };
    }
    if (wordKeyCount > 0) {
      try {
        wordKeyImages = await renderWordKeyPages(planned.data!);
      } catch {
        return { data: null, error: { message: "The answer key couldn't be prepared." } };
      }
    }
  }

  const sheetKey = (page: PhotoBookPage) => `${page.revisionId}:${page.rotation % 180}:${page.fit ?? "framed"}`;
  const unique = new Map<string, PhotoBookPage>();
  for (const page of pages) {
    if (page.kind === "photo" && !unique.has(sheetKey(page))) unique.set(sheetKey(page), page);
  }

  // Each sheet is a storage download plus an image re-encode, so they're prepared
  // a few at a time rather than one after another (a 16-page book took ~12s serially).
  const prepared = await mapWithConcurrency(
    [...unique.entries()],
    SHEET_CONCURRENCY,
    async ([key, page]): Promise<ApiResult<[string, PdfSheetImage]>> => {
      const rev = await revisionDataUrlById(userId, page.revisionId);
      if (rev.error) {
        return {
          data: null,
          error: { message: "One of the pages in this book is no longer available.", code: "NOT_FOUND" },
        };
      }
      try {
        const image = options.prepareSheet ? await options.prepareSheet(rev.data!.dataUrl, page) : rev.data!.dataUrl;
        return { data: [key, image], error: null };
      } catch {
        return { data: null, error: { message: "One of the pages in this book couldn't be prepared for print." } };
      }
    },
  );
  const failed = prepared.find((r) => r.error);
  if (failed?.error) return { data: null, error: failed.error };
  const images = new Map(prepared.map((r) => r.data!));

  const sheets: Array<PdfSheetPage | PdfBlankPage | PdfNotePage | PdfSeekPage> = pages.map((page) =>
    page.kind === "blank"
      ? { pageKind: page.variant === "lined" ? "lined" : "blank", printPrefs: BOOK_PREFS }
      : page.kind === "note"
        ? { pageKind: "note", text: page.text, printPrefs: BOOK_PREFS }
        : page.kind === "seek"
          ? seekPages[page.index - 1]
          : page.kind === "wordKey"
            ? { image: wordKeyImages[page.index - 1], printPrefs: BOOK_PREFS, rotation: 0 }
          : {
              image: images.get(sheetKey(page))!,
              printPrefs: BOOK_PREFS,
              rotation: page.rotation,
              mirrored: page.mirrored,
              fit: page.fit,
            },
  );
  try {
    return { data: await sheetsToPdf(sheets, { gutterIn: options.gutterIn, bleedIn: options.bleedIn }), error: null };
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Could not make the PDF." } };
  }
}

function pdfPath(userId: string, orderId: string) {
  return `${userId}/_orders/${orderId}.pdf`;
}

/**
 * Where a rebuilt copy of an order's PDF goes: a new name every time. Storage downloads are served
 * through a CDN cache for up to an hour, so bytes saved over the old name would keep downloading as
 * the old file.
 */
export function rebuiltPdfPath(userId: string, orderId: string): string {
  return `${userId}/_orders/${orderId}-${Date.now().toString(36)}.pdf`;
}

/**
 * Keep a rebuilt PDF in place of `oldPath`: save it under a new name, point the order at it, then
 * remove the old file. If the order no longer points at `oldPath` (another rebuild won), the new
 * copy is removed instead. Never throws.
 */
export async function replaceStoredPdf(input: { userId: string; orderId: string; oldPath: string; bytes: Uint8Array }): Promise<void> {
  const { userId, orderId, oldPath } = input;
  const newPath = rebuiltPdfPath(userId, orderId);
  const audit = { actorId: userId, source: "replaced" as const };
  try {
    await putObject(newPath, input.bytes, "application/pdf", { actorId: userId, source: "book_order" });
    const { data, error } = await getSupabaseAdmin()
      .from("book_orders")
      .update({ digital_pdf_path: newPath })
      .eq("id", orderId)
      .eq("digital_pdf_path", oldPath)
      .select("id");
    if (error) throw new Error(error.message);
    await removeObjects([data && data.length > 0 ? oldPath : newPath], audit);
  } catch (e) {
    log("warn", "Rebuilt book PDF could not be kept", { userId, orderId, error: e instanceof Error ? e.message : String(e) });
  }
}

/**
 * Buy a print-at-home book. The PDF is built first, so a page that can't be
 * read never costs the user anything; the wallet charge and the order are one
 * transaction.
 */
export async function createDigitalBookOrder(input: {
  userId: string;
  contactEmail: string;
  projectTitle: string;
  pages: unknown;
}): Promise<ApiResult<{ orderId: string; creditsBalanceCents: number; creditsAppliedCents: number }>> {
  const pages = parsePages(input.pages);
  if (!pages) {
    return { data: null, error: { message: "Add at least one coloring page to the book.", code: "INVALID_PAGES" } };
  }

  const db = getSupabaseAdmin();
  const [price, { data: profile, error: profileError }] = await Promise.all([
    chargeableCents("book.digital"),
    db.from("profiles").select("credits_balance").eq("id", input.userId).maybeSingle(),
  ]);
  if (price.error) return price;
  if (profileError) return { data: null, error: { message: profileError.message } };
  if (!profile) return { data: null, error: { message: "User profile not found" } };
  // Early check so a book isn't built for a wallet that can't pay; the purchase re-checks.
  if ((profile.credits_balance as number) < price.data) {
    return {
      data: null,
      error: { message: "Your wallet balance isn't enough for this book.", code: INSUFFICIENT_CREDITS_CODE },
    };
  }

  // The order id and the answer-key token are chosen first: the QR code on the front page needs
  // the token, and the key itself is stored once the order exists.
  const orderId = crypto.randomUUID();
  const seekToken = newAnswerKeyToken();
  const seek = await prepareSeekForOrder({ userId: input.userId, orderId, pages, token: seekToken });
  if (seek.error) return { data: null, error: seek.error };

  const built = await buildPdf(input.userId, pages, { seek: seek.data });
  if (built.error) return { data: null, error: built.error };

  const path = pdfPath(input.userId, orderId);
  let storedPath: string | null = null;
  try {
    await putObject(path, built.data!, "application/pdf", { actorId: input.userId, source: "book_order" });
    storedPath = path;
  } catch (e) {
    // Not fatal: the PDF can always be rebuilt from the saved page list.
    log("warn", "Digital book PDF could not be stored", {
      userId: input.userId,
      orderId,
      error: e instanceof Error ? e.message : String(e),
    });
  }

  // Charged at the catalog price, read in the same transaction as the charge.
  const { data, error } = await db.rpc("purchase_digital_book", {
    p_user_id: input.userId,
    p_order_id: orderId,
    p_email: input.contactEmail,
    p_title: input.projectTitle,
    p_page_count: pages.length,
    p_pages: pages,
    p_pdf_path: storedPath,
  });

  if (error) {
    if (storedPath) void removeObjects([storedPath], { actorId: input.userId, source: "cleanup" }).catch(() => undefined);
    if (error.message.includes("insufficient credits")) {
      return {
        data: null,
        error: { message: "Your wallet balance isn't enough for this book.", code: INSUFFICIENT_CREDITS_CODE },
      };
    }
    return { data: null, error: { message: error.message } };
  }

  if (seek.data) {
    await storeSeekAnswerKey({ userId: input.userId, orderId, pages, plan: seek.data.plan, token: seekToken, storedPath });
  }

  log("info", "Digital book ordered", { userId: input.userId, orderId, pageCount: pages.length });
  return {
    data: data as { orderId: string; creditsBalanceCents: number; creditsAppliedCents: number },
    error: null,
  };
}

/**
 * The printed QR code points at this token. A miss is retried; if it still fails, the stored PDF
 * (which carries a QR code with no key behind it) is dropped so the next download rebuilds the
 * book with a working key.
 */
async function storeSeekAnswerKey(input: {
  userId: string;
  orderId: string;
  pages: DigitalBookPage[];
  plan: SeekFrontPlan;
  token: string;
  storedPath: string | null;
}) {
  const db = getSupabaseAdmin();
  const { userId, orderId, pages, plan, token, storedPath } = input;
  let keyError: string | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    const key = await createOrGetAnswerKey({ orderId, userId, pages, plan, token });
    keyError = key.error ? key.error.message : null;
    if (!keyError) break;
  }
  if (keyError) {
    log("error", "Seek answer key could not be stored", { userId, orderId, error: keyError });
    if (storedPath) {
      const { error: clearError } = await db.from("book_orders").update({ digital_pdf_path: null }).eq("id", orderId);
      if (clearError) {
        log("error", "Digital PDF without an answer key could not be unlinked", { userId, orderId, error: clearError.message });
      } else {
        await removeObjects([storedPath], { actorId: userId, source: "cleanup" }).catch(() => undefined);
      }
    }
  }
}

// ---- Same Day Print with Walgreens ----------------------------------------------------------

/** Biggest front cover image accepted from the browser (it is drawn at 200 PPI, well under this). */
export const WALGREENS_COVER_MAX_BYTES = 3 * 1024 * 1024;

function coverJpegPath(userId: string, orderId: string) {
  return `${userId}/_orders/${orderId}-cover.jpg`;
}

/** A data URL or bare base64 string to JPEG bytes; null when it isn't a JPEG of a sane size. */
export function decodeCoverJpeg(input: unknown): Uint8Array | null {
  if (typeof input !== "string" || !input) return null;
  const base64 = input.startsWith("data:") ? (/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(input)?.[1] ?? "") : input;
  if (!base64 || base64.length > Math.ceil((WALGREENS_COVER_MAX_BYTES * 4) / 3) + 4) return null;
  const bytes = new Uint8Array(Buffer.from(base64, "base64"));
  if (bytes.length === 0 || bytes.length > WALGREENS_COVER_MAX_BYTES || !isJpeg(bytes)) return null;
  return bytes;
}

/**
 * The Walgreens PDF: inside pages as pure ink and paper at 300 PPI (a coloring page looks the
 * same, and a whole book stays under Walgreens' upload limit), between the color covers.
 */
async function buildWalgreensPdf(
  userId: string,
  pages: DigitalBookPage[],
  options: {
    seek: { plan: SeekFrontPlan; qrUrl: string | null } | null;
    frontJpeg: Uint8Array;
    backgroundColor: string;
    /** The back cover's QR code to the book's photos page; null leaves it off. */
    photosQrUrl: string | null;
  },
): Promise<ApiResult<Uint8Array>> {
  const built = await buildPdf(userId, pages, {
    seek: options.seek,
    prepareSheet: (dataUrl, page) =>
      prepareInteriorSheet(dataUrl, { rotation: page.rotation, fit: page.fit, gutterIn: 0, bleedIn: 0 }, { bits: 1 }),
  });
  if (built.error) return built;
  try {
    const frontJpeg = await compactCoverJpeg(options.frontJpeg);
    return {
      data: await wrapWithCovers(built.data!, {
        frontJpeg,
        backgroundColor: options.backgroundColor,
        photosQrUrl: options.photosQrUrl,
      }),
      error: null,
    };
  } catch {
    return { data: null, error: { message: "We couldn't add your cover to the book. Please try again." } };
  }
}

/**
 * Validate a Walgreens book's pages: the usual manifest rules, at most `WALGREENS_FORMAT.maxPages`
 * inside pages (75 sheets less the two covers), and no blank backs (Walgreens prints one side).
 */
export function parseWalgreensPages(input: unknown): ApiResult<DigitalBookPage[]> {
  if (Array.isArray(input)) {
    const tooMany = walgreensPageLimitMessage(input.length);
    if (tooMany) return { data: null, error: { message: tooMany, code: "PAGE_LIMIT" } };
  }
  const pages = parsePages(input, WALGREENS_FORMAT.maxPages);
  if (!pages || pages.some((p) => p.kind === "blank" && p.back === true)) {
    return { data: null, error: { message: "Add at least one coloring page to the book.", code: "INVALID_PAGES" } };
  }
  return { data: pages, error: null };
}

/**
 * Buy the Same Day Print with Walgreens file: our fee only, from the wallet in one step, like the
 * print-at-home PDF. Walgreens charges the customer for printing on its own site. The PDF (color
 * covers around the inside pages) is built first, so a page that can't be read costs nothing.
 */
export async function createWalgreensBookOrder(input: {
  userId: string;
  contactEmail: string;
  projectTitle: string;
  pages: unknown;
  coverJpeg: unknown;
  coverDesign: unknown;
  store: unknown;
}): Promise<ApiResult<{ orderId: string; creditsBalanceCents: number; creditsAppliedCents: number }>> {
  const parsed = parseWalgreensPages(input.pages);
  if (parsed.error) return parsed;
  const pages = parsed.data!;
  const store = pickupStoreFromInput(input.store);
  if (!store) return { data: null, error: { message: "Choose a Walgreens store first.", code: "INVALID_STORE" } };
  const frontJpeg = decodeCoverJpeg(input.coverJpeg);
  if (!frontJpeg) return { data: null, error: { message: "We couldn't read your cover. Please try again.", code: "INVALID_COVER" } };
  const coverDesign = normalizeCoverDesign(input.coverDesign);

  const db = getSupabaseAdmin();
  const [price, { data: profile, error: profileError }] = await Promise.all([
    chargeableCents(WALGREENS_PRICE_SKU),
    db.from("profiles").select("credits_balance").eq("id", input.userId).maybeSingle(),
  ]);
  if (price.error) return { data: null, error: { message: "This option isn't available right now.", code: "NOT_ON_SALE" } };
  if (price.data <= 0) return { data: null, error: { message: "This option isn't available right now.", code: "NOT_ON_SALE" } };
  if (profileError) return { data: null, error: { message: profileError.message } };
  if (!profile) return { data: null, error: { message: "User profile not found" } };
  if ((profile.credits_balance as number) < price.data) {
    return {
      data: null,
      error: { message: "Your wallet balance isn't enough for this book.", code: INSUFFICIENT_CREDITS_CODE },
    };
  }

  const orderId = crypto.randomUUID();
  const seekToken = newAnswerKeyToken();
  const seek = await prepareSeekForOrder({ userId: input.userId, orderId, pages, token: seekToken });
  if (seek.error) return { data: null, error: seek.error };
  // The back cover's QR code is printed before the order row exists, so its token is chosen now
  // and the link stored once the purchase succeeds. No photos (or a read error): no code.
  const photoIds = await photoIdsForPages(pages).catch(() => [] as string[]);
  const photosToken = photoIds.length > 0 ? newPhotoLinkToken() : null;

  const built = await buildWalgreensPdf(input.userId, pages, {
    seek: seek.data,
    frontJpeg,
    backgroundColor: coverDesign.backgroundColor,
    photosQrUrl: photosToken ? bookPhotosUrl(photosToken) : null,
  });
  if (built.error) return { data: null, error: built.error };
  const pdf = built.data!;
  if (pdf.byteLength > WALGREENS_MAX_FILE_BYTES) {
    // Walgreens would refuse the upload, so don't charge for it.
    log("warn", "Walgreens book over the upload limit", { userId: input.userId, pageCount: pages.length, bytes: pdf.byteLength });
    return {
      data: null,
      error: {
        message: "This book is too large for Walgreens to accept. Please remove a few pages and try again.",
        code: "FILE_TOO_LARGE",
      },
    };
  }

  // The cover image is kept so a lost PDF can be rebuilt with it; the PDF is a convenience copy.
  const coverPath = coverJpegPath(input.userId, orderId);
  const path = pdfPath(input.userId, orderId);
  const stored: string[] = [];
  try {
    await putObject(coverPath, frontJpeg, "image/jpeg", { actorId: input.userId, source: "book_order" });
    stored.push(coverPath);
  } catch (e) {
    log("warn", "Walgreens cover could not be stored", { userId: input.userId, orderId, error: e instanceof Error ? e.message : String(e) });
  }
  let storedPath: string | null = null;
  try {
    await putObject(path, pdf, "application/pdf", { actorId: input.userId, source: "book_order" });
    storedPath = path;
    stored.push(path);
  } catch (e) {
    log("warn", "Walgreens book PDF could not be stored", { userId: input.userId, orderId, error: e instanceof Error ? e.message : String(e) });
  }
  if (!stored.includes(coverPath) && !storedPath) {
    // Neither copy is saved, so the book could never be downloaded again: don't charge for it.
    return { data: null, error: { message: "We couldn't save your book. Please try again." } };
  }

  const { data, error } = await db.rpc("purchase_local_print_book", {
    p_user_id: input.userId,
    p_order_id: orderId,
    p_email: input.contactEmail,
    p_title: input.projectTitle,
    p_page_count: pages.length + WALGREENS_COVER_PAGES,
    p_pages: pages,
    p_pdf_path: storedPath,
    p_store: store,
    p_cover_design: coverDesign,
  });

  if (error) {
    if (stored.length) void removeObjects(stored, { actorId: input.userId, source: "cleanup" }).catch(() => undefined);
    if (error.message.includes("insufficient credits")) {
      return {
        data: null,
        error: { message: "Your wallet balance isn't enough for this book.", code: INSUFFICIENT_CREDITS_CODE },
      };
    }
    if (error.message.includes("not on sale") || error.message.includes("price not configured")) {
      return { data: null, error: { message: "This option isn't available right now.", code: "NOT_ON_SALE" } };
    }
    return { data: null, error: { message: error.message } };
  }

  if (seek.data) {
    await storeSeekAnswerKey({ userId: input.userId, orderId, pages, plan: seek.data.plan, token: seekToken, storedPath });
  }
  if (photosToken) {
    await storePhotoLinkForOrder({ userId: input.userId, orderId, token: photosToken, photoIds });
  }

  log("info", "Walgreens book ordered", { userId: input.userId, orderId, pageCount: pages.length });
  return {
    data: data as { orderId: string; creditsBalanceCents: number; creditsAppliedCents: number },
    error: null,
  };
}

/**
 * PDF bytes for one of the user's paid digital orders, for any number of downloads. `admin`
 * (support) also reaches an order the customer hid or that was later refunded, as long as it
 * was paid for once.
 */
export async function getDigitalOrderPdf(
  userId: string,
  orderId: string,
  opts: { admin?: boolean } = {},
): Promise<ApiResult<{ bytes: Uint8Array; title: string }>> {
  let query = getSupabaseAdmin()
    .from("book_orders")
    .select("project_title, status, fulfillment, digital_pages, digital_pdf_path, price_sku, cover_design, paid_at")
    .eq("id", orderId)
    .eq("user_id", userId);
  if (!opts.admin) query = query.is("deleted_at", null);
  const { data, error } = await query.maybeSingle();
  if (error) return { data: null, error: { message: error.message } };
  if (!data || data.fulfillment !== "digital") {
    return { data: null, error: { message: "Order not found", code: "NOT_FOUND" } };
  }
  if (opts.admin ? !data.paid_at : data.status !== "paid") {
    return { data: null, error: { message: "This order's PDF is no longer available.", code: "INVALID_STATE" } };
  }
  const title = (data.project_title as string | null)?.trim() || "coloring-book";

  const storedPath = data.digital_pdf_path as string | null;
  const isWalgreens = data.price_sku === WALGREENS_PRICE_SKU;
  if (storedPath) {
    try {
      const obj = await getObjectBytes(storedPath);
      // A Walgreens copy saved before its pages were packed small is too big to upload there:
      // rebuild it (and keep the smaller one in its place) instead.
      if (!isWalgreens || obj.bytes.byteLength <= WALGREENS_MAX_FILE_BYTES) {
        return { data: { bytes: obj.bytes, title }, error: null };
      }
    } catch {
      /* fall through and rebuild */
    }
  }

  const pages = parsePages(data.digital_pages);
  if (!pages) return { data: null, error: { message: "This order has no saved pages." } };
  const seek = await prepareSeekForOrder({ userId, orderId, pages });
  if (seek.error) return { data: null, error: seek.error };
  if (isWalgreens) {
    // A Walgreens book: put the saved color covers back around the pages.
    let frontJpeg: Uint8Array;
    try {
      frontJpeg = new Uint8Array((await getObjectBytes(coverJpegPath(userId, orderId))).bytes);
    } catch (e) {
      log("error", "Walgreens book cover could not be restored", { userId, orderId, error: e instanceof Error ? e.message : String(e) });
      return { data: null, error: { message: "Your book's cover couldn't be prepared. Please contact us." } };
    }
    // The order exists, so its photos link is found (or made, for books from before the QR code).
    const photosQrUrl = await preparePhotoLinkForOrder({ userId, orderId, pages });
    const rebuilt = await buildWalgreensPdf(userId, pages, {
      seek: seek.data,
      frontJpeg,
      backgroundColor: normalizeCoverDesign(data.cover_design).backgroundColor,
      photosQrUrl,
    });
    if (rebuilt.error) return { data: null, error: rebuilt.error };
    const bytes = rebuilt.data!;
    if (storedPath) {
      // Keep the rebuilt copy so the next download is quick again (under a new name, so the CDN
      // can't serve the old one); the download works either way.
      const keep = () => replaceStoredPdf({ userId, orderId, oldPath: storedPath, bytes });
      try {
        after(keep);
      } catch {
        void keep();
      }
    }
    return { data: { bytes, title }, error: null };
  }
  const built = await buildPdf(userId, pages, { seek: seek.data });
  if (built.error) return { data: null, error: built.error };
  return { data: { bytes: built.data!, title }, error: null };
}
