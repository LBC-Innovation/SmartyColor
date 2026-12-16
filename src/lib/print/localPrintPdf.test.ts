import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { isJpeg, wrapWithCovers } from "@/lib/print/localPrintPdf";
import { findUnembeddedFonts } from "@/lib/print/pdfFonts";

describe("wrapWithCovers", () => {
  it("puts the color front cover first and the back cover last, all US Letter", async () => {
    const inside = await PDFDocument.create();
    inside.addPage([612, 792]);
    inside.addPage([612, 792]);
    inside.addPage([612, 792]);
    const frontJpeg = new Uint8Array(
      await sharp({ create: { width: 175, height: 225, channels: 3, background: "#d33" } }).jpeg().toBuffer(),
    );
    expect(isJpeg(frontJpeg)).toBe(true);

    const out = await PDFDocument.load(await wrapWithCovers(await inside.save(), { frontJpeg, backgroundColor: "#224488" }));
    expect(out.getPageCount()).toBe(5);
    for (const page of out.getPages()) {
      expect(page.getSize()).toEqual({ width: 612, height: 792 });
    }
  });

  it("adds the photos QR code to the back cover without embedding a font", async () => {
    const inside = await PDFDocument.create();
    inside.addPage([612, 792]);
    const frontJpeg = new Uint8Array(
      await sharp({ create: { width: 175, height: 225, channels: 3, background: "#d33" } }).jpeg().toBuffer(),
    );
    const plain = await wrapWithCovers(await inside.save(), { frontJpeg, backgroundColor: "#224488" });
    const withQr = await wrapWithCovers(await inside.save(), {
      frontJpeg,
      backgroundColor: "#224488",
      photosQrUrl: "https://colorfulmemories.net/photos/abcdefghijklmnopqrstuv",
    });
    expect(withQr.byteLength).toBeGreaterThan(plain.byteLength);
    expect((await PDFDocument.load(withQr)).getPageCount()).toBe(3);
    expect(await findUnembeddedFonts(withQr)).toEqual([]);
  });
});
