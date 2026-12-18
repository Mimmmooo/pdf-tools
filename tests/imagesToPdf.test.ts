import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  imageKind,
  imagesToPdf,
  jpegOrientation,
  orientationMatrix,
  placeImage,
} from "../src/lib/convert/imagesToPdf";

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

  it("turns photos the way the camera says they were held", async () => {
    // 40 × 20 pixels as stored, EXIF orientation 6 (turn a quarter clockwise).
    const photo = Uint8Array.from(
      atob(
        "/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAUACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDHooorhPqAooooAKKKKACiiigAooooAKKKKAP/2Q==",
      ),
      (character) => character.charCodeAt(0),
    );
    expect(jpegOrientation(photo)).toBe(6);
    expect(jpegOrientation(PNG)).toBe(1);
    const pdf = await PDFDocument.load(
      await imagesToPdf([{ bytes: photo, kind: "jpg" }], {
        pageSize: "fit",
        orientation: "auto",
        margin: 0,
      }),
    );
    const { width, height } = pdf.getPage(0).getSize();
    expect(width).toBeCloseTo(15);
    expect(height).toBeCloseTo(30);
  });

  it("maps the corners of a turned photo into its box", () => {
    const box = { x: 10, y: 20, width: 100, height: 200 };
    const apply = (m: number[], u: number, v: number) => [
      m[0] * u + m[2] * v + m[4],
      m[1] * u + m[3] * v + m[5],
    ];
    // Upright: the image's bottom-left stays bottom-left.
    expect(apply(orientationMatrix(1, box), 0, 0)).toEqual([10, 20]);
    // Orientation 6: the stored top-left corner (u 0, v 1) ends up top right.
    expect(apply(orientationMatrix(6, box), 0, 1)).toEqual([110, 220]);
    // Orientation 3: upside down, the stored top-left ends up bottom right.
    expect(apply(orientationMatrix(3, box), 0, 1)).toEqual([110, 20]);
  });
});
