import { PDFDocument } from "pdf-lib";
import { jsonError } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { isBlankPrintPage } from "@/lib/orders/blankBacks";
import { buildFullBookPdf, buildInteriorLetterPdf, splitCoverPdf } from "@/lib/print/coverPdf";
import { getDigitalOrderPdf } from "@/server/digitalBookService";
import { getPrintOrderFilePath, getPrintOrderPages } from "@/server/ordersService";
import { getObjectBytes } from "@/server/storage/libraryFiles";

type Params = { params: Promise<{ id: string; orderId: string }> };

type PrintFile = "interior" | "cover";
type PdfResult = { data: { bytes: Uint8Array; title: string } | null; error: { message: string; code?: string } | null };

/** One of the print-ready files sent to the printer, read from storage. */
async function loadPrintFile(userId: string, orderId: string, file: PrintFile): Promise<PdfResult> {
  const found = await getPrintOrderFilePath(userId, orderId, file, { admin: true });
  if (found.error) return { data: null, error: found.error };
  try {
    return { data: { bytes: (await getObjectBytes(found.data!.path)).bytes, title: found.data!.title }, error: null };
  } catch {
    return { data: null, error: { message: "Print file not found in storage", code: "NOT_FOUND" } };
  }
}

async function loadPdf(userId: string, orderId: string, file: string | null): Promise<PdfResult> {
  if (file === "interior" || file === "cover") return loadPrintFile(userId, orderId, file);

  if (file === "cover-split") {
    const cover = await loadPrintFile(userId, orderId, "cover");
    if (cover.error) return cover;
    try {
      return { data: { bytes: await splitCoverPdf(cover.data!.bytes), title: `${cover.data!.title} front and back` }, error: null };
    } catch {
      return { data: null, error: { message: "The cover file couldn't be split into pages" } };
    }
  }

  if (file === "book-full" || file === "book-full-no-blanks" || file === "interior-no-blanks") {
    const withCovers = file !== "interior-no-blanks";
    const noBlanks = file !== "book-full";
    const [cover, interior, pages] = await Promise.all([
      withCovers ? loadPrintFile(userId, orderId, "cover") : null,
      loadPrintFile(userId, orderId, "interior"),
      noBlanks ? getPrintOrderPages(userId, orderId) : null,
    ]);
    if (cover?.error) return cover;
    if (interior.error) return interior;
    if (pages?.error) return { data: null, error: pages.error };
    const title = interior.data!.title.replace(/ interior$/, "");
    try {
      const keep = pages ? (i: number) => !isBlankPrintPage(pages.data![i]) : undefined;
      if (pages && (await PDFDocument.load(interior.data!.bytes)).getPageCount() !== pages.data!.length) {
        return { data: null, error: { message: "The interior file and the order's page list don't match", code: "INVALID_STATE" } };
      }
      const bytes = cover
        ? await buildFullBookPdf(cover.data!.bytes, interior.data!.bytes, keep)
        : await buildInteriorLetterPdf(interior.data!.bytes, keep);
      const name = withCovers ? `full book${noBlanks ? " no blanks" : ""}` : "interior no blanks";
      return { data: { bytes, title: `${title} ${name}` }, error: null };
    } catch {
      return { data: null, error: { message: "The print files couldn't be made into one PDF" } };
    }
  }

  return getDigitalOrderPdf(userId, orderId, { admin: true });
}

/**
 * Admin (support): download the file a customer's order produced: with `?file=interior|cover`
 * one of the print-ready PDFs sent to the printer, with `?file=cover-split` that cover as two
 * 8.5 × 11″ pages (front, then back), with `?file=book-full` the whole book as 8.5 × 11″ pages
 * (front, every interior page, back), with `?file=book-full-no-blanks` the same without the
 * empty pages and one-sided backs, with `?file=interior-no-blanks` only the interior pages, cut to
 * 8.5 × 11″, without those blanks, otherwise the digital / Walgreens book PDF
 * the customer downloads themselves.
 */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuthRequest(request);
  if ("error" in auth) return auth.error;
  if (!auth.user.permissions.includes("usermanage:manageorders")) {
    return jsonError("Missing required permission: usermanage:manageorders", 403);
  }

  const { id: userId, orderId } = await params;
  const file = new URL(request.url).searchParams.get("file");
  const result = await loadPdf(userId, orderId, file);
  if (result.error) {
    const code = result.error.code;
    const status = code === "NOT_FOUND" ? 404 : code === "INVALID_STATE" ? 409 : 500;
    return jsonError(result.error.message, status, code);
  }

  console.log(
    JSON.stringify({ level: "info", message: "Admin downloaded order PDF", adminId: auth.user.id, userId, orderId, file: file ?? "digital" }),
  );
  const name = result.data!.title.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "coloring-book";
  return new Response(Buffer.from(result.data!.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
