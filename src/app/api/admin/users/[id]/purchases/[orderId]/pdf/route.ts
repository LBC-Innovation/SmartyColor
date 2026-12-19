import { jsonError } from "@/lib/api/respond";
import { requireAuthRequest } from "@/lib/auth/routeHelpers";
import { splitCoverPdf } from "@/lib/print/coverPdf";
import { getDigitalOrderPdf } from "@/server/digitalBookService";
import { getPrintOrderFilePath } from "@/server/ordersService";
import { getObjectBytes } from "@/server/storage/libraryFiles";

type Params = { params: Promise<{ id: string; orderId: string }> };

async function loadPdf(userId: string, orderId: string, file: string | null) {
  if (file !== "interior" && file !== "cover" && file !== "cover-split") {
    return getDigitalOrderPdf(userId, orderId, { admin: true });
  }
  const split = file === "cover-split";
  const found = await getPrintOrderFilePath(userId, orderId, split ? "cover" : file, { admin: true });
  if (found.error) return { data: null, error: found.error };
  let bytes: Uint8Array;
  try {
    bytes = (await getObjectBytes(found.data!.path)).bytes;
  } catch {
    return { data: null, error: { message: "Print file not found in storage", code: "NOT_FOUND" } };
  }
  if (!split) return { data: { bytes, title: found.data!.title }, error: null };
  try {
    return { data: { bytes: await splitCoverPdf(bytes), title: `${found.data!.title} front and back` }, error: null };
  } catch {
    return { data: null, error: { message: "The cover file couldn't be split into pages" } };
  }
}

/**
 * Admin (support): download the file a customer's order produced: with `?file=interior|cover`
 * one of the print-ready PDFs sent to the printer, with `?file=cover-split` that cover as two
 * 8.5 × 11″ pages (front, then back), otherwise the digital / Walgreens book PDF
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
