import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFName } from "pdf-lib";
import type { PDFFont, PDFRawStream } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it, vi } from "vitest";
import { joinLinePieces } from "../src/lib/linePieces";

vi.mock("../src/lib/pdfjs", async () => ({
  pdfjsLib: await import("pdfjs-dist/legacy/build/pdf.mjs"),
}));
vi.mock("../src/lib/ocr/ocr", () => ({
  needsRecognition: () => Promise.resolve(false),
  recognizePage: () => Promise.resolve({ lines: [] }),
}));
const { loadTextRuns } = await import("../src/components/editor/textRuns");
const { hasLineOver, hasUnseenPiece, lineOfLetter, withCopies } =
  await import("../src/lib/pageBackground");

const FONT = readFileSync(
  new URL("../src-tauri/fonts/OpenSans/OpenSans-Regular.ttf", import.meta.url),
);

interface Fonts {
  /** The font of the text. */
  main: PDFFont;
  /** Another part of the same font, as PDFs with CFF fonts have for rare letters. */
  rest: PDFFont;
  other: PDFFont;
}

/** The lines "Edit text" finds on a made-up page drawn with these steps. */
async function linesOf(draw: (fonts: Fonts) => string) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const page = pdf.addPage([500, 300]);
  const fonts: Fonts = {
    main: await pdf.embedFont(FONT, { customName: "AAAAAA+MadeUp-Regular" }),
    rest: await pdf.embedFont(FONT, { customName: "BAAAAA+MadeUp-Regular" }),
    other: await pdf.embedFont(FONT, { customName: "CAAAAA+Different-Regular" }),
  };
  for (const [name, font] of Object.entries(fonts)) {
    page.node.setFontDictionary(PDFName.of(name), (font as PDFFont).ref);
  }
  const content: PDFRawStream = pdf.context.stream(draw(fonts)) as PDFRawStream;
  page.node.set(PDFName.of("Contents"), pdf.context.register(content));
  const task = getDocument({ data: await pdf.save(), verbosity: 0, fontExtraProperties: true });
  const runs = await loadTextRuns(await (await task.promise).getPage(1));
  await task.destroy();
  return runs;
}

const show = (font: PDFFont, text: string) => `${font.encodeText(text).toString()} Tj`;

/** A ligature as browsers write it: in a marked span of its own that names its letters. */
const marked = (inner: string, letters: string) =>
  `/Span <</ActualText (${letters})>> BDC ${inner} EMC`;

/** Text with its ligatures marked; `rare` draws them with the other part of the font. */
const pieces = ({ main, rest }: Fonts, text: string, rare = false) =>
  text
    .split(/(ffi|ff|fi)/)
    .filter(Boolean)
    .map((part) => {
      if (!/^(ffi|ff|fi)$/.test(part)) return show(main, part);
      return marked(rare ? `/rest 10 Tf ${show(rest, part)} /main 10 Tf` : show(main, part), part);
    })
    .join("\n");

const at = (x: number, y: number, steps: string) =>
  `BT /main 10 Tf 1 0 0 1 ${x} ${y} Tm ${steps} ET`;

const texts = (runs: Array<{ text: string }>) => runs.map((run) => run.text);

describe("lines that come in pieces", () => {
  it("joins a ligature whose part of the font was taken for another kind", () => {
    const piece = (text: string, x: number, width: number, name: string, font: string) => ({
      ...{ text, x, width, font, fontName: name, baseline: 100, fontSize: 10 },
      ...{
        bold: false,
        italic: false,
        box: [x, 98, x + width, 110] as [number, number, number, number],
      },
    });
    const line = [
      piece("Total o", 10, 30, "AAAAAB+MadeUp", "sans"),
      piece("ffi", 40, 8, "AAAAAC+MadeUp", "mono"),
      piece("ce", 48, 10, "AAAAAB+MadeUp", "sans"),
    ];
    const joined = joinLinePieces(line, { spaces: [] });
    expect(joined).toHaveLength(1);
    expect(joined[0]).toMatchObject({ text: "Total office", font: "sans", width: 48 });
    expect(
      joinLinePieces([line[0], { ...line[1], fontName: "Other" }], { spaces: [] }),
    ).toHaveLength(2);
  });

  it("opens a line with ligatures as a whole, in its place", async () => {
    const text = "Total office amount 2,450";
    let width = 0;
    const [run, ...more] = await linesOf((fonts) => {
      width = fonts.main.widthOfTextAtSize(text, 10);
      return at(40, 200, pieces(fonts, text));
    });
    expect(more).toEqual([]);
    expect(run.text).toBe(text);
    expect(run.x).toBeCloseTo(40);
    expect(run.baseline).toBeCloseTo(200);
    expect(run.width).toBeCloseTo(width, 1);
    expect(run.box[0]).toBeCloseTo(39);
    expect(run.box[2]).toBeCloseTo(41 + width, 1);
    // Every letter belongs to it, so the cover hides them all.
    for (const x of [40, 40 + width / 3, 40 + width / 2, 38 + width]) {
      expect(lineOfLetter([x, 200], [run])).toBe(run);
    }
  });

  it("does so when the ligatures come from another part of the font", async () => {
    const text = "first Total office amount";
    const runs = await linesOf((fonts) => at(40, 200, pieces(fonts, text, true)));
    expect(texts(runs)).toEqual([text]);
    // The part of the font with most of the letters is the one to type with.
    expect(runs[0].fontName).toContain("AAAAAA+");
  });

  it("keeps the spaces before and after ligatures, also in justified lines", async () => {
    const text = "The final staff offer fits";
    expect(texts(await linesOf((fonts) => at(40, 200, pieces(fonts, text))))).toEqual([text]);
    // Browsers move every word of a justified line a little further.
    const justified = await linesOf((fonts) => {
      let x = 40;
      return text
        .split(/(?<= )/)
        .map((word) => {
          const steps = at(x, 200, pieces(fonts, word));
          x += fonts.main.widthOfTextAtSize(word, 10) + 1.5;
          return steps;
        })
        .join("\n");
    });
    expect(texts(justified)).toEqual([text]);
  });

  it("leaves lines without ligatures as they are", async () => {
    const runs = await linesOf(
      ({ main }) => at(40, 200, show(main, "Plain words")) + at(40, 187, show(main, "and more")),
    );
    expect(texts(runs)).toEqual(["Plain words", "and more"]);
    expect(runs.every((run) => run.pieces === undefined)).toBe(true);
  });

  it("keeps table cells and columns apart", async () => {
    const row = (gap: number, space: string, border = "") =>
      linesOf((fonts) => {
        let x = 40;
        return ["Staff", "Coffee", "77"]
          .map((cell) => {
            const text = `${pieces(fonts, cell)} ${show(fonts.main, space)}`;
            const steps = `/P <</MCID ${Math.round(x)}>> BDC ${at(x, 200, text)} EMC`;
            x += fonts.main.widthOfTextAtSize(cell + space, 10) + gap;
            return `${steps} ${border && `${x - gap / 2} 190 0.2 20 re f`}`;
          })
          .join("\n");
      });
    const cells = ["Staff", "Coffee", "77"];
    expect(texts(await row(4, ""))).toEqual(cells);
    expect(texts(await row(1, ""))).toEqual(cells);
    // Office programs end every cell with a space.
    expect(texts(await row(6, " "))).toEqual(cells);
    // However close they are, text does not run across the line between two cells.
    expect(texts(await row(0.3, "", "border"))).toEqual(cells);
    expect(texts(await row(0.3, " ", "border"))).toEqual(cells);
  });

  it("keeps other fonts, sizes, colours and baselines apart", async () => {
    const after = (steps: (fonts: Fonts) => string) =>
      linesOf((fonts) => at(40, 200, `${pieces(fonts, "Staff")} ${steps(fonts)}`));
    const apart = ["Staff", "note"];
    expect(texts(await after((f) => `/other 10 Tf ${show(f.other, "note")}`))).toEqual(apart);
    expect(texts(await after((f) => `/main 7 Tf ${show(f.main, "note")}`))).toEqual(apart);
    expect(texts(await after((f) => `1 0 0 rg ${show(f.main, "note")}`))).toEqual(apart);
    const raised = await linesOf((fonts) => {
      const x = 40 + fonts.main.widthOfTextAtSize("Staff", 10);
      return `${at(40, 200, pieces(fonts, "Staff"))} ${at(x, 203, show(fonts.main, "note"))}`;
    });
    expect(texts(raised)).toEqual(apart);
  });

  it("does not mix an old line with the edit that was written over it", async () => {
    const runs = await linesOf((fonts) =>
      [
        at(40, 200, pieces(fonts, "Old office staff")),
        "1 g 38 196 120 14 re f 0 g",
        at(40, 200, pieces(fonts, "New coffee offer")),
      ].join("\n"),
    );
    expect(texts(runs)).toEqual(["Old office staff", "New coffee offer"]);
    expect(hasLineOver(runs[0], runs)).toBe(true);
    expect(hasLineOver(runs[1], runs)).toBe(false);
  });

  it("takes the copies of a line drawn twice along", async () => {
    const runs = await linesOf(
      (fonts) =>
        at(40, 200, pieces(fonts, "Staff office")) + at(40.3, 200, pieces(fonts, "Staff office")),
    );
    expect(texts(runs)).toEqual(["Staff office", "Staff office"]);
    expect(withCopies(runs[1], runs)).toHaveLength(2);
  });

  it("notices a piece of a line that an earlier edit has covered", async () => {
    const [run] = await linesOf((fonts) => at(40, 200, pieces(fonts, "Total office amount")));
    expect(texts(run.pieces!)).toEqual(["Total o", "ffi", "ce amount"]);
    const [start, ligature, end] = run.pieces!.map(
      ({ x, width }) => [x, 198, x + width, 208] as [number, number, number, number],
    );
    expect(hasUnseenPiece(run, [run], [start, ligature, end])).toBe(false);
    expect(hasUnseenPiece(run, [run], [[start[0], 198, end[2], 208]])).toBe(false);
    expect(hasUnseenPiece(run, [run], [start, end])).toBe(true);
    expect(hasUnseenPiece(run, [run], [start, ligature])).toBe(true);
    expect(hasUnseenPiece({ ...run, pieces: undefined }, [run], [])).toBe(false);
  });

  it("opens an edit as a whole when the old text below it starts in another place", async () => {
    const runs = await linesOf((fonts) =>
      [
        at(40, 200, pieces(fonts, "Old")),
        at(90, 200, pieces(fonts, "words")),
        "1 g 38 196 120 14 re f 0 g",
        at(40, 200, pieces(fonts, "New coffee offer today")),
      ].join("\n"),
    );
    const edit = runs[2];
    expect(edit.text).toBe("New coffee offer today");
    expect(lineOfLetter([40, 200], runs)).toBe(edit);
    // Letters from 90 on count as those of "words", so leaving the edit out keeps them.
    expect(hasUnseenPiece(edit, runs, [[40, 198, 90, 208]])).toBe(false);
  });
});
