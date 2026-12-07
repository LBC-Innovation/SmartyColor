import { inflateSync } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { packBits1, prepareInteriorSheet, compactCoverJpeg } = await import("@/server/printSheets");

describe("1-bit page packing", () => {
  it("packs ink as 0 and paper as 1, eight pixels a byte, with paper padding", async () => {
    // 10 wide: one ink pixel at x=0 and x=9, the rest paper; two rows.
    const px = new Uint8Array(20).fill(255);
    px[0] = 0;
    px[9] = 20;
    px[10 + 4] = 127; // just under the threshold: ink
    px[10 + 5] = 128; // at the threshold: paper
    const img = await packBits1(px, 10, 2);
    expect(img.bitsPerComponent).toBe(1);
    const raw = inflateSync(img.deflated);
    expect([...raw]).toEqual([0b01111111, 0b10111111, 0b11110111, 0b11111111]);
  });

  it("turns a letter page at 300 PPI into a small 1-bit image", async () => {
    // A 2550x3300 white page with a black frame, like a coloring page outline.
    const png = await sharp({ create: { width: 2550, height: 3300, channels: 3, background: "#ffffff" } })
      .composite([
        {
          input: Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="2550" height="3300"><rect x="100" y="100" width="2350" height="3100" fill="none" stroke="black" stroke-width="12"/></svg>',
          ),
        },
      ])
      .png()
      .toBuffer();
    const img = await prepareInteriorSheet(
      `data:image/png;base64,${png.toString("base64")}`,
      { rotation: 0, gutterIn: 0, bleedIn: 0 },
      { bits: 1 },
    );
    expect(img.bitsPerComponent).toBe(1);
    expect(img.deflated.byteLength).toBeLessThan(30_000);
  });
});

describe("cover re-encode", () => {
  it("keeps the original when re-encoding would not make it smaller", async () => {
    const tiny = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#336699" } }).jpeg({ quality: 30 }).toBuffer();
    const out = await compactCoverJpeg(new Uint8Array(tiny));
    expect(out.byteLength).toBeLessThanOrEqual(tiny.length);
  });
});
