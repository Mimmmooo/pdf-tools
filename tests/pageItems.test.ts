import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, decodePDFRawStream } from "pdf-lib";
import { PDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { hitTest, withCarried, withChanges } from "../src/lib/annotations";
import type { Annotation, Box, ImageAnnotation, TextEditAnnotation } from "../src/lib/annotations";
import { describeChange } from "../src/lib/editHistory";
import { inkDifference, inkOf } from "../src/lib/ocr/textLook";
import { findPageObjects, hitsObject, coverBoxes } from "../src/lib/pageObjects";
import { COVER_MARK } from "../src/lib/pdf/coverMark";
import { applyAnnotations } from "../src/lib/pdf/pdfAnnotations";
import { pdfjsLib } from "../src/lib/pdfjs";

const { OPS } = pdfjsLib;
const PAGE: Box = [0, 0, 600, 800];
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

type Step = [fn: number, ...args: unknown[]];
const picture = (x: number, y: number, width: number, height: number): Step[] => [
  [OPS.save],
  [OPS.transform, width, 0, 0, height, x, y],
  [OPS.paintImageXObject, "img", 10, 10],
  [OPS.restore],
];
const rectangle = (box: Box, fn = OPS.fill): Step[] => [
  [OPS.constructPath, [OPS.rectangle], [box[0], box[1], box[2] - box[0], box[3] - box[1]]],
  [fn],
];
const find = (steps: Step[]) =>
  findPageObjects(
    1,
    steps.map(([fn]) => fn),
    steps.map(([, ...args]) => args),
    PAGE,
  );

describe("pictures and drawings of a page", () => {
  it("finds each with its place, and keeps their ids when the page is read again", () => {
    const steps = [...picture(50, 500, 200, 100), ...rectangle([300, 100, 400, 150])];
    const found = find(steps);
    expect(found.map((item) => item.box)).toEqual([
      [50, 500, 250, 600],
      [300, 100, 400, 150],
    ]);
    expect(new Set(found.map((item) => item.id)).size).toBe(2);
    expect(find(steps)).toEqual(found);
    expect(hitsObject(found[0], [60, 510], 2)).toBe(true);
    expect(hitsObject(found[0], [300, 510], 2)).toBe(false);
  });

  it("leaves the background of the page alone", () => {
    expect(find(picture(0, 0, 600, 800))).toEqual([]);
    expect(find(rectangle([0, 0, 600, 800]))).toEqual([]);
  });

  it("takes a frame at its lines, not at the empty space in it", () => {
    const [frame] = find(rectangle([100, 100, 300, 200], OPS.stroke));
    expect(hitsObject(frame, [100, 150], 2)).toBe(true);
    expect(hitsObject(frame, [200, 150], 2)).toBe(false);
  });

  it("does not offer what an earlier edit has covered, nor the cover", () => {
    const steps: Step[] = [
      ...picture(50, 500, 200, 100),
      [OPS.beginMarkedContent, COVER_MARK],
      ...rectangle([49, 499, 251, 601]),
      [OPS.endMarkedContent],
    ];
    expect(find(steps)).toEqual([]);
    const boxes = coverBoxes(
      steps.map(([fn]) => fn),
      steps.map(([, ...args]) => args),
      PAGE,
    );
    expect(boxes).toEqual([[49, 499, 251, 601]]);
  });
});

const moved = (extra: Partial<ImageAnnotation> = {}): ImageAnnotation => ({
  id: "picture",
  page: 1,
  kind: "image",
  color: "#000000",
  box: [100, 100, 200, 200],
  src: PNG,
  lifted: { box: [50, 500, 150, 600], background: "#ffffff" },
  ...extra,
});
const words = (extra: Partial<TextEditAnnotation> = {}): TextEditAnnotation => ({
  id: "words",
  page: 1,
  kind: "textEdit",
  color: "#000000",
  cover: [60, 540, 120, 555],
  x: 110,
  baseline: 150,
  fontSize: 12,
  font: "sans",
  text: "Hello",
  width: 30,
  ...extra,
});

describe("changing items of the page", () => {
  it("keeps the cover of a removed item, so the original does not come back", () => {
    const pen: Annotation = { id: "p", page: 1, kind: "ink", color: "#000", width: 1, strokes: [] };
    const left = withChanges([pen, moved()], [words()], ["p", "picture", "words"]);
    expect(left.map((item) => item.id)).toEqual(["picture", "words"]);
    expect(left[0]).toMatchObject({ src: "", lifted: moved().lifted });
    expect(left[1]).toMatchObject({ text: "" });
    expect(hitTest(left, 1, [150, 150], 2)).toBeFalsy();
  });

  it("moves what stands on a picture with it, until it is taken off", () => {
    const on = words({ on: "picture" });
    expect([...withCarried([moved(), on], ["picture"])]).toEqual(["picture", "words"]);
    expect([...withCarried([moved(), on], ["words"])]).toEqual(["words"]);
    const away = words({ on: "picture", x: 400 });
    expect([...withCarried([moved(), away], ["picture"])]).toEqual(["picture"]);
  });

  it("names the change in the history", () => {
    expect(describeChange([], [moved()])).toBe("Page picture moved · page 1");
    expect(describeChange([], [moved({ src: "" })])).toBe("Page picture removed · page 1");
  });
});

async function contents(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const streams = doc.getPage(0).node.normalizedEntries().Contents!.asArray();
  return streams
    .map((ref) => doc.context.lookup(ref))
    .filter((stream) => stream instanceof PDFRawStream)
    .map((stream) => new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode()))
    .join("\n");
}

async function notesOf(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const notes = doc.getPage(0).node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  return (notes?.asArray() ?? []).map((ref) => {
    const note = doc.context.lookup(ref, PDFDict);
    const rect = note.lookup(PDFName.of("Rect"), PDFArray).asArray() as PDFNumber[];
    return {
      id: ref.toString().replace(/^(\d+) 0 R$/, "$1R"),
      kind: note.get(PDFName.of("Subtype"))!.toString(),
      rect: rect.map((value) => value.asNumber()) as Box,
    };
  });
}

describe("saving items of the page", () => {
  const blank = async () => {
    const doc = await PDFDocument.create();
    doc.addPage([600, 800]);
    return doc.save();
  };

  it("covers the old place, marks the cover, and draws a moved picture", async () => {
    const drawn = await contents(await applyAnnotations(await blank(), [moved()]));
    expect(drawn).toContain(`/${COVER_MARK} BMC`);
    expect(drawn).toMatch(/ Do/);
    expect(drawn.indexOf("BMC")).toBeLessThan(drawn.indexOf(" Do"));
  });

  it("draws only the cover of a removed picture", async () => {
    const drawn = await contents(await applyAnnotations(await blank(), [moved({ src: "" })]));
    expect(drawn).toContain(`/${COVER_MARK} BMC`);
    expect(drawn).not.toMatch(/ Do/);
  });

  it("moves and removes the PDF's own comments themselves", async () => {
    const source = await applyAnnotations(await blank(), [
      {
        id: "r",
        page: 1,
        kind: "rectangle",
        color: "#f00",
        width: 2,
        from: [10, 10],
        to: [60, 40],
      },
      { id: "n", page: 1, kind: "note", color: "#ffd43b", x: 300, y: 700, text: "Read this" },
    ]);
    const before = await notesOf(source);
    const square = before.find((note) => note.kind === "/Square")!;
    const icon = before.find((note) => note.kind === "/Text")!;
    const to = square.rect.map((value) => value + 100) as Box;
    const after = await notesOf(
      await applyAnnotations(source, [
        moved({ id: "a", box: to, note: { id: square.id, from: square.rect } }),
        moved({ id: "b", src: "", note: { id: icon.id, from: icon.rect } }),
      ]),
    );
    expect(after.map((note) => note.kind)).toEqual(["/Square"]);
    after[0].rect.forEach((value, index) => expect(value).toBeCloseTo(to[index], 3));
  });
});

describe("the look of letters in a picture", () => {
  const bars = (thick: number, ink: number, paper: number, size = 1) => {
    const [width, height] = [120 * size, 40 * size];
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const [u, v] = [Math.floor(x / size), Math.floor(y / size)];
        const dark = v >= 8 && v < 32 && u >= 10 && u < 112 && (u - 10) % 20 < thick;
        data.set([...Array<number>(3).fill(dark ? ink : paper), 255], (y * width + x) * 4);
      }
    }
    return inkOf({ data, width, height })!;
  };

  it("does not depend on size or colours, but on the strokes", () => {
    const thin = bars(4, 0, 255);
    expect(inkDifference(thin, bars(4, 255, 40, 2))).toBeLessThan(0.1);
    expect(inkDifference(thin, bars(9, 0, 255))).toBeGreaterThan(0.2);
  });

  it("gives nothing for an empty area", () => {
    const data = new Uint8ClampedArray(400).fill(255);
    expect(inkOf({ data, width: 10, height: 10 })).toBeNull();
  });
});
