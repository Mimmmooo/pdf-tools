import { PDFDocument } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it, vi } from "vitest";
import type { Box } from "../src/lib/annotations";
import { evenOut } from "../src/lib/ocr/evenOut";
import {
  linesFromBlocks,
  mergeReadings,
  tidyLines,
  withoutNoise,
  worthSecondReading,
} from "../src/lib/ocr/ocrLines";
import type { OcrLine, RecognizedBlock } from "../src/lib/ocr/ocrLines";
import { pictureRegions, withoutRealText } from "../src/lib/ocr/pictureText";
import { writePictureText } from "../src/lib/pdf/pdfTextLayer";
import type { PlacedWord } from "../src/lib/pdf/pdfTextLayer";

// The app sets the worker up with an address only the browser knows.
vi.mock("../src/lib/pdfjs", async () => ({
  pdfjsLib: await import("pdfjs-dist/legacy/build/pdf.mjs"),
}));

/** A line with words 40 points wide, 10 apart. */
function lineOf(words: Array<[string, number]>, x = 10, baseline = 100): OcrLine {
  const read = words.map(([text, confidence], index) => ({
    text,
    confidence,
    box: [x + index * 50, baseline - 3, x + index * 50 + 40, baseline + 10] as Box,
  }));
  const box: Box = [x, baseline - 3, read.at(-1)!.box[2], baseline + 10];
  return {
    text: words.map(([text]) => text).join(" "),
    confidence: words.reduce((sum, [, sure]) => sum + sure, 0) / words.length,
    x,
    baseline,
    width: box[2] - box[0],
    size: 11,
    box,
    words: read,
  };
}

describe("text in pictures: readings", () => {
  it("cuts a word box that runs over the next words", () => {
    const bbox = { x0: 0, y0: 0, x1: 400, y1: 40 };
    const word = (text: string, x0: number, x1: number, confidence: number) => ({
      text,
      confidence,
      bbox: { x0, y0: 0, x1, y1: 40 },
    });
    const blocks: RecognizedBlock[] = [
      {
        bbox,
        paragraphs: [
          {
            lines: [
              {
                bbox,
                baseline: { x0: 0, y0: 30, x1: 400, y1: 30 },
                confidence: 88,
                words: [word("শিক্ষার্থীরা", 0, 400, 5), word("সকালে", 110, 200, 95)],
              },
            ],
          },
        ],
      },
    ];
    const [line] = linesFromBlocks(blocks, 1, 100).lines;
    // Doubtful, but the line is sure: the word stays.
    expect(line.words.map((entry) => entry.text)).toEqual(["শিক্ষার্থীরা", "সকালে"]);
    expect(line.words[0].box[2]).toBeLessThan(line.words[1].box[0]);
  });

  it("takes the word that is in the dictionary, then the surer one", () => {
    const first = [lineOf([["সকাজে", 90], ["যায়", 60]])]; // prettier-ignore
    const second = [lineOf([["সকালে", 80], ["যাই", 90]])]; // prettier-ignore
    expect(mergeReadings(first, second, new Set(["সকালে"]))[0].text).toBe("সকালে যাই");
  });

  it("replaces a Latin guess in a Bangla line", () => {
    const first = [lineOf([["Pptdiat", 4], ["প্রতিদিন", 91]])]; // prettier-ignore
    expect(worthSecondReading(first)).toBe(true);
    const second = [lineOf([["শিক্ষার্থীরা", 0], ["প্রতিদিন", 91]])]; // prettier-ignore
    expect(mergeReadings(first, second)[0].text).toBe("শিক্ষার্থীরা প্রতিদিন");
  });

  it("joins the parts of a line and puts lines in order", () => {
    const parts = [
      lineOf([["third", 95]], 10, 60),
      lineOf([["second", 95]], 60, 100),
      lineOf([["first", 95]], 10, 100),
    ];
    expect(tidyLines(parts).map((line) => line.text)).toEqual(["first second", "third"]);
  });

  it("puts words around a line into it", () => {
    const middle = lineOf([["returns", 95], ["cost", 95]], 60); // prettier-ignore
    const around = lineOf([["Late", 95], ["charge.", 95]]); // prettier-ignore
    around.words[1].box = [160, 97, 200, 110];
    around.box = [10, 97, 200, 110];
    expect(tidyLines([middle, around]).map((line) => line.text)).toEqual([
      "Late returns cost charge.",
    ]);
  });

  it("drops marks in photos, but keeps the numbers of a table", () => {
    const row = lineOf([["Pencil", 95], ["box", 95]]); // prettier-ignore
    const cell = lineOf([["4", 70]], 300);
    const speck = lineOf([["Lull", 62]], 300, 400);
    expect(withoutNoise([row, cell, speck]).map((line) => line.text)).toEqual(["Pencil box", "4"]);
    expect(withoutNoise([cell])).toEqual([]);
  });
});

describe("text in pictures: places", () => {
  const page = { width: 600, height: 800 };

  it("puts the strips of a scan together and leaves out icons", () => {
    const strips = [0, 200, 400].map((y) => ({ x: 0, y, width: 600, height: 200 }));
    const regions = pictureRegions([...strips, { x: 300, y: 700, width: 12, height: 12 }], page);
    expect(regions.map(({ box }) => box)).toEqual([[0, 0, 600, 600]]);
  });

  it("keeps pictures that are apart as they are", () => {
    const apart = [100, 500].map((y) => ({ x: 50, y, width: 200, height: 100 }));
    expect(pictureRegions(apart, page)).toHaveLength(2);
  });

  it("leaves out what the PDF has as text", () => {
    const line = lineOf([["real", 95], ["drawn", 95]]); // prettier-ignore
    const [left] = withoutRealText([line], [[8, 95, 52, 112]]);
    expect(left.text).toBe("drawn");
    expect(withoutRealText([line], [[0, 0, 600, 200]])).toEqual([]);
  });
});

describe("even contrast", () => {
  const picture = (background: (x: number) => number, ink: (x: number) => number) => {
    const [width, height] = [320, 128];
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const written = x % 16 < 3 && y % 24 < 12;
        data.fill(written ? ink(x) : background(x), (y * width + x) * 4, (y * width + x) * 4 + 3);
        data[(y * width + x) * 4 + 3] = 255;
      }
    }
    return { data, width, height };
  };
  const at = ({ data, width }: { data: Uint8ClampedArray; width: number }, x: number, y: number) =>
    data[(y * width + x) * 4];

  it("makes light letters on a dark page dark on white", () => {
    const dark = picture(
      () => 30,
      () => 230,
    );
    evenOut(dark);
    expect(at(dark, 33, 50)).toBeLessThan(at(dark, 40, 50) - 100);
    expect(at(dark, 40, 50)).toBeGreaterThan(220);
  });

  it("takes a shadow away", () => {
    const shaded = picture(
      (x) => 250 - x * 0.4,
      (x) => 120 - x * 0.3,
    );
    evenOut(shaded);
    expect(Math.abs(at(shaded, 8, 60) - at(shaded, 312, 60))).toBeLessThan(25);
    expect(at(shaded, 305, 50)).toBeLessThan(at(shaded, 312, 50) - 80);
  });
});

describe("invisible text", () => {
  const words: PlacedWord[] = [
    { text: "Library", x: 50, y: 700, width: 60, size: 14, angle: 0, gap: 5 },
    { text: "শিক্ষার্থী", x: 115, y: 700, width: 70, size: 14, angle: 0 },
  ];
  const read = async (bytes: Uint8Array) => {
    const pdf = await getDocument({ data: bytes.slice() }).promise;
    const content = await (await pdf.getPage(1)).getTextContent();
    return content.items.filter((item) => "str" in item);
  };

  it("can be read back, where the words are", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([600, 800]);
    const items = await read(await writePictureText(await pdf.save(), [words]));
    expect(items.map((item) => item.str).join("")).toBe("Library শিক্ষার্থী");
    expect(items[0].transform.slice(4)).toEqual([50, 700]);
  });

  it("is written once, and not at all without words", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([600, 800]);
    const plain = await pdf.save();
    expect(await writePictureText(plain, [[]])).toBe(plain);
    const once = await writePictureText(plain, [words]);
    const twice = await writePictureText(once, [words]);
    expect((await read(twice)).map((item) => item.str).join("")).toBe("Library শিক্ষার্থী");
  });
});
