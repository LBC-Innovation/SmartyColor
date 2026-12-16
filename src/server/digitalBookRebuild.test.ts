import { beforeEach, describe, expect, it, vi } from "vitest";

const putObject = vi.fn(async () => undefined);
const removeObjects = vi.fn(async () => undefined);
let updatedRows: { id: string }[] = [];
const updates: Record<string, unknown>[] = [];

vi.mock("@/server/storage/libraryFiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/storage/libraryFiles")>()),
  putObject: (...a: unknown[]) => putObject(...(a as [])),
  removeObjects: (...a: unknown[]) => removeObjects(...(a as [])),
  getObjectBytes: vi.fn(),
}));
vi.mock("@/lib/supabase/service", () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      update: (row: Record<string, unknown>) => {
        updates.push(row);
        const chain = { eq: () => chain, select: async () => ({ data: updatedRows, error: null }) };
        return chain;
      },
    }),
  }),
}));

const { rebuiltPdfPath, replaceStoredPdf } = await import("@/server/digitalBookService");

const OLD = "user/_orders/order.pdf";

describe("replaceStoredPdf", () => {
  beforeEach(() => {
    putObject.mockClear();
    removeObjects.mockClear();
    updates.length = 0;
  });

  it("saves under a new name, points the order at it, then removes the old file", async () => {
    updatedRows = [{ id: "order" }];
    await replaceStoredPdf({ userId: "user", orderId: "order", oldPath: OLD, bytes: new Uint8Array([1]) });
    const newPath = (putObject.mock.calls[0] as unknown[])[0] as string;
    expect(newPath).not.toBe(OLD);
    expect(newPath).toMatch(/^user\/_orders\/order-[a-z0-9]+\.pdf$/);
    expect(updates[0]).toEqual({ digital_pdf_path: newPath });
    expect((removeObjects.mock.calls[0] as unknown[])[0]).toEqual([OLD]);
  });

  it("removes its own copy when the order already moved on", async () => {
    updatedRows = [];
    await replaceStoredPdf({ userId: "user", orderId: "order", oldPath: OLD, bytes: new Uint8Array([1]) });
    const newPath = (putObject.mock.calls[0] as unknown[])[0] as string;
    expect((removeObjects.mock.calls[0] as unknown[])[0]).toEqual([newPath]);
  });
});

describe("rebuiltPdfPath", () => {
  it("never reuses the original name", () => {
    expect(rebuiltPdfPath("u", "o")).not.toBe("u/_orders/o.pdf");
  });
});
