import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { imageKind, imagesToPdf, placeImage } from "../src/lib/convert/imagesToPdf";

// A 2 × 1 pixel PNG (red, blue).
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEklEQVR4nGP4z8DAwPCfgYEBAA/xAf8RXJYJAAAAAElFTkSuQmCC",
  ),
  (character) => character.charCodeAt(0),
);

describe("images to PDF", () => {
  it("recognises JPEG and PNG", () => {
    expect(imageKind(PNG)).toBe("png");
    expect(imageKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
    expect(imageKind(new TextEncoder().encode("GIF89a"))).toBe("other");
  });

  it("fits and centres images on the page", () => {
    const portrait = placeImage(1000, 2000, { pageSize: "a4", orientation: "auto", margin: 0 });
    expect(portrait.pageWidth).toBeCloseTo(595.28);
    expect(portrait.height).toBeCloseTo(841.89);
    expect(portrait.x).toBeCloseTo((595.28 - 420.945) / 2);

    const wide = placeImage(2000, 1000, { pageSize: "letter", orientation: "auto", margin: 36 });
    expect(wide.pageWidth).toBe(792);
    expect(wide.width).toBeCloseTo(720);

    const fit = placeImage(960, 480, { pageSize: "fit", orientation: "auto", margin: 36 });
    expect([fit.pageWidth, fit.pageHeight, fit.x]).toEqual([720, 360, 0]);
  });

  it("makes one page per image", async () => {
    const bytes = await imagesToPdf(
      [
        { bytes: PNG, kind: "png" },
        { bytes: PNG, kind: "png" },
      ],
      { pageSize: "fit", orientation: "auto", margin: 0 },
    );
    const document = await PDFDocument.load(bytes);
    expect(document.getPageCount()).toBe(2);
    expect(document.getPage(0).getWidth()).toBeCloseTo(1.5);
    await expect(imagesToPdf([])).rejects.toThrow("at least one image");
  });
});
