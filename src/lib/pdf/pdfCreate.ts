import { PDFDocument } from "pdf-lib";
import type { PDFPage } from "pdf-lib";
import { hexToRgb } from "../annotations";
import { PAGE_SIZES } from "../convert/imagesToPdf";
import type { PageSizeName } from "../convert/imagesToPdf";
import type { FontFiles } from "../annotations";
import { FontCache, drawTextParts, partsWidth, splitByFont } from "./pdfAnnotations";
import type { FontChoice, FontPart } from "./pdfAnnotations";
import { pinDestinations } from "./pdfDestinations";
import { loadSource } from "./pdfOperations";
import { parsePageRanges } from "./pdfPageRanges";

export interface BlankPdfOptions {
  pageSize: PageSizeName;
  orientation: "portrait" | "landscape";
  pageCount: number;
}

export const MAX_BLANK_PAGES = 500;

function pageDimensions(pageSize: PageSizeName, orientation: "portrait" | "landscape") {
  const size = PAGE_SIZES[pageSize];
  return orientation === "landscape"
    ? ([size.height, size.width] as [number, number])
    : ([size.width, size.height] as [number, number]);
}

function checkCount(count: number) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_BLANK_PAGES) {
    throw new RangeError(`Choose between 1 and ${MAX_BLANK_PAGES} pages.`);
  }
}

/** A new PDF of empty pages. */
export async function createBlankPdf(options: BlankPdfOptions): Promise<Uint8Array> {
  checkCount(options.pageCount);
  const document = await PDFDocument.create();
  document.setProducer("PDF Studio");
  document.setCreator("PDF Studio");
  const size = pageDimensions(options.pageSize, options.orientation);
  for (let page = 0; page < options.pageCount; page += 1) document.addPage(size);
  return document.save();
}

/**
 * Insert `count` empty pages before the zero-based `position` (the page count appends them).
 * They take the size of the page they follow (or precede, at the start).
 */
export async function insertBlankPages(
  bytes: Uint8Array,
  position: number,
  count: number,
): Promise<Uint8Array> {
  checkCount(count);
  const document = await loadSource(bytes);
  const total = document.getPageCount();
  if (!Number.isInteger(position) || position < 0 || position > total) {
    throw new RangeError(`Pages can be inserted from 1 to ${total + 1}.`);
  }
  pinDestinations(document);
  const neighbour = document.getPage(Math.max(0, Math.min(total - 1, position - 1)));
  const { width, height } = neighbour.getSize();
  const turned = neighbour.getRotation().angle % 180 !== 0;
  for (let index = 0; index < count; index += 1) {
    const page = document.insertPage(position + index, [width, height]);
    // Match the neighbour's orientation on screen.
    if (turned) page.setRotation(neighbour.getRotation());
  }
  return document.save();
}

type Edge = "top" | "bottom";
type Side = "left" | "center" | "right";
export type StampPosition = `${Edge}-${Side}`;

export interface StampOptions {
  /** "1-3, 5" style selection; empty means every page. */
  pages: string;
  pageNumbers?: {
    position: StampPosition;
    /** {n} is the page number, {total} the page count. */
    format: string;
    /** Number shown on the first stamped page. */
    start: number;
  };
  header?: { text: string; align: Side };
  footer?: { text: string; align: Side };
  watermark?: {
    text: string;
    /** 0–1. */
    opacity: number;
    color: string;
    /** Font size in points. */
    size: number;
    /** Degrees counter-clockwise. */
    angle: number;
  };
  /** Font size for page numbers, header and footer. */
  fontSize: number;
  color: string;
  /** Distance from the page edge, in points. */
  margin: number;
  /**
   * Pages (by number) whose top or bottom edge is dark: page numbers, header and footer there
   * are drawn in a light colour instead of `color`.
   */
  darkEdges?: Record<number, { top: boolean; bottom: boolean }>;
}

/** Text colour for page numbers, header and footer on a dark page. */
export const LIGHT_STAMP_COLOR = "#e8e8e8";

export const DEFAULT_STAMP: StampOptions = {
  pages: "",
  fontSize: 10,
  color: "#333333",
  margin: 28,
};

/** Fill in {n}, {total} and {date}. */
export function stampText(template: string, number: number, total: number, date: Date): string {
  const day = date.toISOString().slice(0, 10);
  return template
    .replace(/\{n\}/g, String(number))
    .replace(/\{total\}/g, String(total))
    .replace(/\{date\}/g, day);
}

/** Where text of the given width goes for an edge position, in the page's visible orientation. */
export function edgePlacement(
  position: StampPosition,
  pageWidth: number,
  pageHeight: number,
  textWidth: number,
  fontSize: number,
  margin: number,
): { x: number; y: number } {
  const [vertical, horizontal] = position.split("-") as [Edge, Side];
  const x =
    horizontal === "left"
      ? margin
      : horizontal === "right"
        ? pageWidth - margin - textWidth
        : (pageWidth - textWidth) / 2;
  const y = vertical === "top" ? pageHeight - margin - fontSize * 0.8 : margin;
  return { x, y };
}

/**
 * Draw text so it reads upright on screen even when the page has a /Rotate value:
 * (x, y) are in the visible (rotated) page, measured from its bottom left.
 */
function drawUpright(
  page: PDFPage,
  parts: FontPart[],
  x: number,
  y: number,
  options: { size: number; color: string; opacity?: number; angle?: number },
) {
  const { width, height } = page.getSize();
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  // Map visible coordinates back to the unrotated page.
  let px = x;
  let py = y;
  if (rotation === 90) [px, py] = [width - y, x];
  else if (rotation === 180) [px, py] = [width - x, height - y];
  else if (rotation === 270) [px, py] = [y, height - x];
  drawTextParts(page, parts, {
    x: px,
    y: py,
    size: options.size,
    color: hexToRgb(options.color),
    opacity: options.opacity ?? 1,
    angle: (options.angle ?? 0) + rotation,
  });
}

/** Add page numbers, a header, a footer and/or a watermark to the chosen pages. */
export async function stampPages(
  bytes: Uint8Array,
  options: StampOptions,
  /** Bundled fonts for letters Helvetica lacks (Bangla and others), from loadStampFonts. */
  fontFiles: FontFiles = {},
): Promise<Uint8Array> {
  const hasSomething =
    options.pageNumbers ||
    options.header?.text.trim() ||
    options.footer?.text.trim() ||
    options.watermark?.text.trim();
  if (!hasSomething) throw new Error("Choose page numbers, a header, a footer or a watermark.");

  const document = await loadSource(bytes);
  const pages = document.getPages();
  const chosen = options.pages.trim()
    ? parsePageRanges(options.pages, pages.length)
    : pages.map((_, index) => index + 1);
  const fonts = new FontCache(document, fontFiles);
  const plain: FontChoice = { font: "sans", fontFace: null, bold: false, italic: false };
  /** The text in pieces by font: Helvetica, and bundled fonts for what it cannot draw. */
  const pieces = async (text: string, bold = false) =>
    splitByFont(text, await fonts.forText({ ...plain, bold }, text));
  const date = new Date();
  const size = options.fontSize;

  for (const [order, number] of chosen.entries()) {
    const page = pages[number - 1];
    const turned = page.getRotation().angle % 180 !== 0;
    const visibleWidth = turned ? page.getHeight() : page.getWidth();
    const visibleHeight = turned ? page.getWidth() : page.getHeight();

    const edgeText = async (text: string, position: StampPosition) => {
      const clean = stampText(text, number, pages.length, date);
      if (!clean.trim()) return;
      const parts = await pieces(clean);
      const textWidth = partsWidth(parts, size);
      const { x, y } = edgePlacement(
        position,
        visibleWidth,
        visibleHeight,
        textWidth,
        size,
        options.margin,
      );
      const dark = options.darkEdges?.[number]?.[position.startsWith("top") ? "top" : "bottom"];
      drawUpright(page, parts, x, y, {
        size,
        color: dark ? LIGHT_STAMP_COLOR : options.color,
      });
    };

    if (options.header?.text.trim()) {
      await edgeText(options.header.text, `top-${options.header.align}`);
    }
    if (options.footer?.text.trim()) {
      await edgeText(options.footer.text, `bottom-${options.footer.align}`);
    }
    if (options.pageNumbers) {
      const shown = options.pageNumbers.start + order;
      const total = options.pageNumbers.start + chosen.length - 1;
      const label = options.pageNumbers.format
        .replace(/\{n\}/g, String(shown))
        .replace(/\{total\}/g, String(total));
      await edgeText(label, options.pageNumbers.position);
    }
    if (options.watermark?.text.trim()) {
      const mark = options.watermark;
      const parts = await pieces(stampText(mark.text, number, pages.length, date), true);
      const textWidth = partsWidth(parts, mark.size);
      const angle = (mark.angle * Math.PI) / 180;
      // Centre the text on the page: start half its width back along the slant.
      const x =
        visibleWidth / 2 - (Math.cos(angle) * textWidth) / 2 + (Math.sin(angle) * mark.size) / 3;
      const y =
        visibleHeight / 2 - (Math.sin(angle) * textWidth) / 2 - (Math.cos(angle) * mark.size) / 3;
      drawUpright(page, parts, x, y, {
        size: mark.size,
        color: mark.color,
        opacity: Math.max(0.05, Math.min(1, mark.opacity)),
        angle: mark.angle,
      });
    }
  }

  document.setProducer("PDF Studio");
  document.setModificationDate(new Date());
  return document.save();
}
