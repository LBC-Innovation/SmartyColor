import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { COVER_SAFETY_IN } from "@/lib/print/bookCover";
import { COVER_CREDIT } from "@/lib/print/coverCredit";
import { buildCoverPdf } from "@/lib/print/coverPdf";
import { findUnembeddedFonts } from "@/lib/print/pdfFonts";
import { COVER_PHOTOS_NOTE, qrModules, qrPanelPath, SAMPLE_PHOTOS_QR_URL } from "@/lib/print/coverPhotosNote";
import { BOOK_TRIM_HEIGHT_IN, BOOK_TRIM_WIDTH_IN } from "@/lib/print/pageLayout";
import { friendTagsFor } from "@/lib/marketing/friendLink";

describe("COVER_PHOTOS_NOTE", () => {
  const { note, panel, heightIn } = COVER_PHOTOS_NOTE;

  it("is centred on the back cover, inside the safety margin", () => {
    expect(note.xIn + note.widthIn / 2).toBeCloseTo(BOOK_TRIM_WIDTH_IN / 2, 6);
    expect(panel.xIn + panel.sizeIn / 2).toBeCloseTo(BOOK_TRIM_WIDTH_IN / 2, 6);
    expect(note.yIn + heightIn / 2).toBeCloseTo(BOOK_TRIM_HEIGHT_IN / 2, 6);
    expect(note.xIn).toBeGreaterThan(COVER_SAFETY_IN);
    expect(note.xIn + note.widthIn).toBeLessThan(BOOK_TRIM_WIDTH_IN - COVER_SAFETY_IN);
  });

  it("puts the QR code under the note and clear of the credit at the bottom", () => {
    expect(panel.yIn).toBeGreaterThan(note.yIn + note.heightIn);
    const creditTopIn = BOOK_TRIM_HEIGHT_IN - COVER_CREDIT.bottomIn - COVER_CREDIT.heightIn;
    expect(panel.yIn + panel.sizeIn).toBeLessThan(creditTopIn - 0.5);
  });

  it("keeps modules at least 1 mm for a real link", () => {
    const modules = qrModules(SAMPLE_PHOTOS_QR_URL).length;
    expect((panel.sizeIn / (modules + 8)) * 25.4).toBeGreaterThanOrEqual(1);
  });
});

describe("qrPanelPath", () => {
  it("draws every module inside the panel's quiet zone", () => {
    const d = qrPanelPath(SAMPLE_PHOTOS_QR_URL, 100);
    const xs = [...d.matchAll(/M([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(xs.length).toBeGreaterThan(20);
    for (const [x, y] of xs) {
      expect(x).toBeGreaterThan(5);
      expect(y).toBeGreaterThan(5);
      expect(x).toBeLessThan(95);
      expect(y).toBeLessThan(95);
    }
  });
});

describe("buildCoverPdf with the photos QR code", () => {
  it("still needs no fonts", async () => {
    const front = await PDFDocument.create();
    front.addPage([10, 10]);
    // A 1×1 white JPEG.
    const jpeg = Uint8Array.from(
      Buffer.from(
        "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=",
        "base64",
      ),
    );
    const bytes = await buildCoverPdf({
      frontJpeg: jpeg,
      bindingId: "perfect_bound",
      pageCount: 40,
      backgroundColor: "#1d4ed8",
      photosQrUrl: "https://colorfulmemories.net/photos/abcdefghijklmnopqrstuv",
    });
    expect(await findUnembeddedFonts(bytes)).toEqual([]);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});

describe("friendTagsFor", () => {
  it("tags a book QR visit as the book", () => {
    expect(friendTagsFor("ABCD2345", new URLSearchParams({ v: "book" }))).toMatchObject({
      ref: "ABCD2345",
      utm_campaign: "share_with_a_friend",
      utm_content: "book",
    });
  });
});
