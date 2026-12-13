import { PDFHexString, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";
import type { PDFDocument, PDFFont, PDFPage, PDFRef } from "pdf-lib";
import {
  arrowHead,
  hexToRgb,
  lineBaseline,
  LINE_HEIGHT,
  NOTE_SIZE,
  normalizeBox,
  padBox,
  textLines,
  unionBoxes,
} from "./lib/annotations";
import type {
  Annotation,
  Box,
  FontFamily,
  InkAnnotation,
  MarkupAnnotation,
  NoteAnnotation,
  ShapeAnnotation,
  TextAnnotation,
  TextEditAnnotation,
} from "./lib/annotations";
import { loadSource } from "./pdfOperations";

/** Opacity of highlights, drawn with the Multiply blend mode so text stays readable. */
const HIGHLIGHT_OPACITY = 0.5;

const fmt = (value: number) => {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};
const nums = (...values: number[]) => values.map(fmt).join(" ");

class FontCache {
  private fonts = new Map<FontFamily, PDFFont>();
  constructor(private doc: PDFDocument) {}

  async get(family: FontFamily): Promise<PDFFont> {
    let font = this.fonts.get(family);
    if (!font) {
      const name =
        family === "serif"
          ? StandardFonts.TimesRoman
          : family === "mono"
            ? StandardFonts.Courier
            : StandardFonts.Helvetica;
      font = await this.doc.embedFont(name);
      this.fonts.set(family, font);
    }
    return font;
  }
}

/**
 * Replace characters the standard PDF fonts cannot draw (they cover Western European
 * text only) with "?", so saving never fails on them.
 */
export function encodableText(font: PDFFont, text: string): string {
  let result = "";
  for (const char of text) {
    try {
      font.encodeText(char);
      result += char;
    } catch {
      result += "?";
    }
  }
  return result;
}

/** A dictionary literal as pdf-lib's `context.obj` accepts it. */
type DictLiteral = Parameters<PDFDocument["context"]["stream"]>[1] & object;

interface Built {
  subtype: string;
  rect: Box;
  appearance: string;
  resources?: DictLiteral;
  extra: DictLiteral;
}

function markup(annotation: MarkupAnnotation): Built {
  const [r, g, b] = hexToRgb(annotation.color);
  const quads: number[] = [];
  let appearance = "";
  for (const [x1, y1, x2, y2] of annotation.rects) {
    quads.push(x1, y2, x2, y2, x1, y1, x2, y1);
    const height = y2 - y1;
    if (annotation.kind === "highlight") {
      appearance += `${nums(x1, y1, x2 - x1, height)} re f\n`;
    } else {
      const thickness = Math.max(0.6, height * 0.07);
      const y = annotation.kind === "underline" ? y1 + thickness : y1 + height * 0.45;
      appearance += `${fmt(thickness)} w ${nums(x1, y)} m ${nums(x2, y)} l S\n`;
    }
  }
  const color =
    annotation.kind === "highlight" ? `/GS0 gs ${nums(r, g, b)} rg\n` : `${nums(r, g, b)} RG\n`;
  return {
    subtype:
      annotation.kind === "highlight"
        ? "Highlight"
        : annotation.kind === "underline"
          ? "Underline"
          : "StrikeOut",
    rect: padBox(unionBoxes(annotation.rects), 1),
    appearance: color + appearance,
    resources:
      annotation.kind === "highlight"
        ? {
            ExtGState: {
              GS0: {
                Type: "ExtGState",
                BM: "Multiply",
                ca: HIGHLIGHT_OPACITY,
                CA: HIGHLIGHT_OPACITY,
              },
            },
          }
        : undefined,
    extra: {
      QuadPoints: quads,
      ...(annotation.kind === "highlight" ? { CA: HIGHLIGHT_OPACITY } : {}),
    },
  };
}

function ink(annotation: InkAnnotation): Built {
  const [r, g, b] = hexToRgb(annotation.color);
  let path = "";
  const boxes: Box[] = [];
  for (const stroke of annotation.strokes) {
    if (stroke.length < 2) continue;
    path += `${nums(stroke[0], stroke[1])} m\n`;
    // A single point is drawn as a dot (a zero-length line with round caps).
    if (stroke.length === 2) path += `${nums(stroke[0], stroke[1])} l\n`;
    for (let index = 2; index + 1 < stroke.length; index += 2) {
      path += `${nums(stroke[index], stroke[index + 1])} l\n`;
    }
    for (let index = 0; index + 1 < stroke.length; index += 2) {
      boxes.push([stroke[index], stroke[index + 1], stroke[index], stroke[index + 1]]);
    }
  }
  return {
    subtype: "Ink",
    rect: padBox(unionBoxes(boxes), annotation.width / 2 + 1),
    appearance: `1 J 1 j ${fmt(annotation.width)} w ${nums(r, g, b)} RG\n${path}S\n`,
    extra: {
      InkList: annotation.strokes.filter((stroke) => stroke.length >= 2),
      BS: { W: annotation.width },
    },
  };
}

/** Bezier approximation of an ellipse inside the box. */
function ellipsePath([x1, y1, x2, y2]: Box): string {
  const k = 0.5522847498;
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const rx = (x2 - x1) / 2;
  const ry = (y2 - y1) / 2;
  return [
    `${nums(cx + rx, cy)} m`,
    `${nums(cx + rx, cy + k * ry, cx + k * rx, cy + ry, cx, cy + ry)} c`,
    `${nums(cx - k * rx, cy + ry, cx - rx, cy + k * ry, cx - rx, cy)} c`,
    `${nums(cx - rx, cy - k * ry, cx - k * rx, cy - ry, cx, cy - ry)} c`,
    `${nums(cx + k * rx, cy - ry, cx + rx, cy - k * ry, cx + rx, cy)} c`,
    "h S",
  ].join("\n");
}

function shape(annotation: ShapeAnnotation): Built {
  const [r, g, b] = hexToRgb(annotation.color);
  const w = annotation.width;
  const style = `1 J 1 j ${fmt(w)} w ${nums(r, g, b)} RG\n`;
  const { from, to } = annotation;

  if (annotation.kind === "rectangle" || annotation.kind === "ellipse") {
    const box = normalizeBox(from[0], from[1], to[0], to[1]);
    const rect = padBox(box, w / 2 + 1);
    const appearance =
      annotation.kind === "rectangle"
        ? `${nums(box[0], box[1], box[2] - box[0], box[3] - box[1])} re S\n`
        : `${ellipsePath(box)}\n`;
    return {
      subtype: annotation.kind === "rectangle" ? "Square" : "Circle",
      rect,
      appearance: style + appearance,
      extra: { BS: { W: w } },
    };
  }

  let appearance = `${nums(from[0], from[1])} m ${nums(to[0], to[1])} l S\n`;
  const boxes: Box[] = [normalizeBox(from[0], from[1], to[0], to[1])];
  if (annotation.kind === "arrow") {
    const [left, right] = arrowHead(from, to, w);
    appearance += `${nums(left[0], left[1])} m ${nums(to[0], to[1])} l ${nums(right[0], right[1])} l S\n`;
    boxes.push(normalizeBox(left[0], left[1], right[0], right[1]));
  }
  return {
    subtype: "Line",
    rect: padBox(unionBoxes(boxes), w + 1),
    appearance: style + appearance,
    extra: {
      L: [from[0], from[1], to[0], to[1]],
      LE: ["None", annotation.kind === "arrow" ? "OpenArrow" : "None"],
      BS: { W: w },
    },
  };
}

function freeText(annotation: TextAnnotation, font: PDFFont): Built {
  const [r, g, b] = hexToRgb(annotation.color);
  const size = annotation.fontSize;
  const lines = textLines(annotation.text).map((line) => encodableText(font, line));
  const width = Math.max(1, ...lines.map((line) => font.widthOfTextAtSize(line, size)));
  const height = size * LINE_HEIGHT * lines.length;
  let appearance = `BT /Helv ${fmt(size)} Tf ${nums(r, g, b)} rg\n`;
  lines.forEach((line, index) => {
    const baseline = lineBaseline(annotation.y, size, index);
    appearance += `1 0 0 1 ${nums(annotation.x, baseline)} Tm ${font.encodeText(line).toString()} Tj\n`;
  });
  appearance += "ET\n";
  return {
    subtype: "FreeText",
    rect: [annotation.x - 1, annotation.y - height - 1, annotation.x + width + 2, annotation.y + 1],
    appearance,
    resources: { Font: { Helv: font.ref } },
    extra: {
      Contents: PDFHexString.fromText(annotation.text),
      DA: PDFString.of(`/Helv ${fmt(size)} Tf ${nums(r, g, b)} rg`),
      BS: { W: 0 },
    },
  };
}

function note(annotation: NoteAnnotation): Built {
  const [r, g, b] = hexToRgb(annotation.color);
  const { x, y } = annotation;
  // The icon is drawn on a 20 × 20 grid measured from its top-left corner, like the app's icon.
  const p = (ix: number, iy: number) => nums(x + (ix * NOTE_SIZE) / 20, y - (iy * NOTE_SIZE) / 20);
  const appearance = [
    "1 j 1 J 0.24 0.27 0.33 RG 1 w",
    `${nums(r, g, b)} rg`,
    `${p(2.5, 1.5)} m ${p(13.5, 1.5)} l ${p(17.5, 5.5)} l ${p(17.5, 18.5)} l ${p(2.5, 18.5)} l h B`,
    `${nums(r + (1 - r) * 0.55, g + (1 - g) * 0.55, b + (1 - b) * 0.55)} rg`,
    `${p(13.5, 1.5)} m ${p(13.5, 5.5)} l ${p(17.5, 5.5)} l h B`,
    "1.2 w",
    ...[9, 12].map((iy) => `${p(5.5, iy)} m ${p(14.5, iy)} l S`),
    `${p(5.5, 15)} m ${p(11.5, 15)} l S`,
  ].join("\n");
  return {
    subtype: "Text",
    rect: [x, y - NOTE_SIZE, x + NOTE_SIZE, y],
    appearance: appearance + "\n",
    extra: {
      Contents: PDFHexString.fromText(annotation.text),
      Name: "Comment",
      Open: false,
    },
  };
}

function addAnnotation(doc: PDFDocument, page: PDFPage, id: string, color: string, built: Built) {
  const { context } = doc;
  const [x1, y1, x2, y2] = built.rect;
  const appearance = context.register(
    context.stream(built.appearance, {
      Type: "XObject",
      Subtype: "Form",
      BBox: [x1, y1, x2, y2],
      ...(built.resources ? { Resources: built.resources } : {}),
    }),
  );
  const dict = context.obj({
    Type: "Annot",
    Subtype: built.subtype,
    Rect: [x1, y1, x2, y2],
    C: hexToRgb(color),
    F: 4,
    P: page.ref,
    AP: { N: appearance },
    ...built.extra,
  });
  dict.set(PDFName.of("NM"), PDFString.of(id));
  dict.set(PDFName.of("T"), PDFHexString.fromText("PDF Studio"));
  dict.set(PDFName.of("M"), PDFString.fromDate(new Date()));
  page.node.addAnnot(context.register(dict));
}

/** Wrap the page's existing content in q/Q so drawing added after it starts from a clean state. */
function isolateContent(doc: PDFDocument, page: PDFPage) {
  const start: PDFRef = doc.context.register(doc.context.stream("q\n"));
  const end: PDFRef = doc.context.register(doc.context.stream("\nQ\n"));
  page.node.wrapContentStreams(start, end);
}

async function drawTextEdit(page: PDFPage, annotation: TextEditAnnotation, fonts: FontCache) {
  const [x1, y1, x2, y2] = annotation.cover;
  page.drawRectangle({ x: x1, y: y1, width: x2 - x1, height: y2 - y1, color: rgb(1, 1, 1) });
  const text = textLines(annotation.text).join(" ");
  if (!text) return;
  const font = await fonts.get(annotation.font);
  const [r, g, b] = hexToRgb(annotation.color);
  page.drawText(encodableText(font, text), {
    x: annotation.x,
    y: annotation.baseline,
    size: annotation.fontSize,
    font,
    color: rgb(r, g, b),
  });
}

/**
 * Write annotations into the PDF. Highlights, shapes, ink, text boxes and notes become standard
 * PDF annotations (with appearances, so every viewer shows them and other editors can change
 * them). Text edits are drawn into the page content: a white box over the old text and the new
 * text on top. The old text is covered, not removed, so it can still be selected or extracted.
 */
export async function applyAnnotations(
  bytes: Uint8Array,
  annotations: Annotation[],
): Promise<Uint8Array> {
  if (annotations.length === 0) return bytes;
  const doc = await loadSource(bytes);
  const pages = doc.getPages();
  const fonts = new FontCache(doc);
  const isolated = new Set<number>();

  for (const annotation of annotations) {
    const page = pages[annotation.page - 1];
    if (!page) {
      throw new RangeError(`Page ${annotation.page} does not exist in this PDF.`);
    }
    switch (annotation.kind) {
      case "highlight":
      case "underline":
      case "strikeout":
        if (annotation.rects.length) {
          addAnnotation(doc, page, annotation.id, annotation.color, markup(annotation));
        }
        break;
      case "ink":
        if (annotation.strokes.some((stroke) => stroke.length >= 2)) {
          addAnnotation(doc, page, annotation.id, annotation.color, ink(annotation));
        }
        break;
      case "rectangle":
      case "ellipse":
      case "line":
      case "arrow":
        addAnnotation(doc, page, annotation.id, annotation.color, shape(annotation));
        break;
      case "text":
        if (annotation.text.trim()) {
          const font = await fonts.get("sans");
          addAnnotation(doc, page, annotation.id, annotation.color, freeText(annotation, font));
        }
        break;
      case "note":
        addAnnotation(doc, page, annotation.id, annotation.color, note(annotation));
        break;
      case "textEdit":
        if (!isolated.has(annotation.page)) {
          isolateContent(doc, page);
          isolated.add(annotation.page);
        }
        await drawTextEdit(page, annotation, fonts);
        break;
    }
  }

  doc.setProducer("PDF Studio");
  doc.setModificationDate(new Date());
  return doc.save();
}
