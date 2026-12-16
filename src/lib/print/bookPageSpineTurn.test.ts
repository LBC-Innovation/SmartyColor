import { describe, expect, it } from "vitest";
import { BOOK_BINDINGS, getBookFormat } from "@/lib/print/bookBindings";
import { displayRotationForPrint, spineTurnForPage } from "@/lib/print/bookPagePlan";
import type { BookWizardPhotoPage } from "@/lib/print/bookWizardTypes";
import { layoutImageOnPage, pdfDrawOptions } from "@/lib/print/pageLayout";

const binding = BOOK_BINDINGS.coil_bound;

function photoPage(overrides: Partial<BookWizardPhotoPage>): BookWizardPhotoPage {
  return {
    id: "p1",
    kind: "photo",
    sourceProjectId: "album",
    sourceProjectName: "Album",
    photoId: "photo",
    title: "Page",
    imageDataUrl: "data:image/png;base64,",
    sheetOrientation: "landscape",
    rotation: 0,
    ...overrides,
  };
}

/** Where the middle of the sheet's top edge lands on a portrait letter page, in PDF points (origin bottom-left). */
function topEdgeOnPage(rotation: 0 | 90 | 180 | 270) {
  const [pageWidth, pageHeight] = [612, 792];
  const placement = layoutImageOnPage({ pageWidth, pageHeight, imageWidth: 4000, imageHeight: 3000, rotationDeg: rotation });
  const { x, y, width, height, rotateDeg } = pdfDrawOptions(placement, pageHeight);
  // pdf-lib draws the image's top edge at y = height in its own box, then rotates about (x, y).
  const t = (rotateDeg * Math.PI) / 180;
  const [px, py] = [width / 2, height];
  return { x: x + px * Math.cos(t) - py * Math.sin(t), y: y + px * Math.sin(t) + py * Math.cos(t), pageWidth };
}

describe("landscape sheets face the spine", () => {
  it("turns counter-clockwise on right-hand (odd) pages and clockwise on left-hand (even) pages", () => {
    expect(spineTurnForPage(1)).toBe(270);
    expect(spineTurnForPage(3)).toBe(270);
    expect(spineTurnForPage(2)).toBe(90);
  });

  it("defaults to a right-hand page, where every picture prints alone on its sheet", () => {
    expect(displayRotationForPrint(photoPage({}), binding)).toBe(270);
    expect(displayRotationForPrint(photoPage({}), binding, 1)).toBe(270);
    expect(displayRotationForPrint(photoPage({}), binding, 2)).toBe(90);
  });

  it("puts the top of the picture against the spine on the printed page", () => {
    const right = topEdgeOnPage(displayRotationForPrint(photoPage({}), binding, 1));
    expect(right.x).toBeLessThan(right.pageWidth / 4); // spine on the left of a right-hand page
    const left = topEdgeOnPage(displayRotationForPrint(photoPage({}), binding, 2));
    expect(left.x).toBeGreaterThan((left.pageWidth * 3) / 4); // spine on the right of a left-hand page
  });

  it("a sheet turned upside down in the studio prints with its top toward the outer edge", () => {
    expect(displayRotationForPrint(photoPage({ rotation: 180 }), binding, 1)).toBe(90);
    expect(displayRotationForPrint(photoPage({ rotation: 180 }), binding, 2)).toBe(270);
  });

  it("PDF formats print one side, so every landscape page turns toward the left edge", () => {
    for (const id of ["walgreens", "digital"] as const) {
      const format = getBookFormat(id);
      expect(displayRotationForPrint(photoPage({}), format, 1)).toBe(270);
      expect(displayRotationForPrint(photoPage({}), format, 2)).toBe(270);
    }
  });

  it("leaves portrait sheets as they are", () => {
    expect(displayRotationForPrint(photoPage({ sheetOrientation: "portrait" }), binding, 1)).toBe(0);
    expect(displayRotationForPrint(photoPage({ sheetOrientation: "portrait", rotation: 180 }), binding, 2)).toBe(180);
  });
});
