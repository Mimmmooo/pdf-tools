import type { Box } from "../../lib/annotations";
import { frameOf, goesOnAt, pointOn, roundAngle } from "../../lib/ocr/frames";
import type { Frame } from "../../lib/ocr/frames";
import type { PictureText } from "../../lib/ocr/pictureText";
import type { PDFPageProxy } from "../../lib/pdfjs";

let context: CanvasRenderingContext2D | null | undefined;

/** Width of a text at a font size of 1, in the font the layer uses. */
function widthOf(text: string): number {
  context ??= document.createElement("canvas").getContext("2d");
  if (!context) return text.length / 2;
  context.font = "100px sans-serif";
  return context.measureText(text).width / 100;
}

const CLASS = "picture-text";

/**
 * Lay the words read from a page's pictures exactly over them, invisible but selectable, among
 * the page's own text in pdf.js's text layer.
 */
export function layPictureText(container: HTMLElement, page: PDFPageProxy, read: PictureText) {
  container.querySelectorAll(`.${CLASS}`).forEach((element) => element.remove());
  if (read.lines.length === 0) return;
  if (read.replacesText) container.replaceChildren();
  const view = page.getViewport({ scale: 1 });
  const [left, bottom, right, top] = page.view;

  /**
   * A text along a line, between two places on it, the way the line runs. All words of a line are
   * as tall as the line, so the selection is one even band.
   */
  const place = (text: string, frame: Frame, from: number, to: number) => {
    const span = document.createElement("span");
    const corner = pointOn(frame, from, frame.size);
    const [x, y] = view.convertToPdfPoint(corner.x, view.height - corner.y) as [number, number];
    const { size } = frame;
    span.className = CLASS;
    span.textContent = text;
    span.style.left = `${((x - left) / (right - left)) * 100}%`;
    span.style.top = `${((top - y) / (top - bottom)) * 100}%`;
    span.style.fontSize = `calc(var(--scale-factor) * ${size.toFixed(2)}px)`;
    span.style.fontFamily = "sans-serif";
    const degrees = roundAngle(page.rotate + frame.angle);
    const turn = degrees ? `rotate(${-degrees}deg) ` : "";
    const natural = widthOf(text) * size;
    span.style.transform = `${turn}scaleX(${natural > 0 ? (to - from) / natural : 1})`;
    return span;
  };

  // Where each piece of the page's own text is, to put the lines after what is above them.
  const own = Array.from(container.children)
    .filter((element): element is HTMLElement => element.tagName === "SPAN")
    .map((element) => ({
      element,
      left: element.offsetLeft,
      right: element.offsetLeft + element.getBoundingClientRect().width,
      bottom: element.offsetTop + element.offsetHeight,
    }));
  const height = container.offsetHeight;
  const scale = height / Math.max(1, view.height);
  let previous: { line: Box; last: Element } | null = null;
  /** The last line that was put after a piece of the page's own text, and after what followed. */
  const lastAfter = new Map<Element, Element>();
  let home: Element | undefined;

  for (const [at, line] of read.lines.entries()) {
    const row: Element[] = [];
    const frame = frameOf(line);
    line.words.forEach((word, index) => {
      const [from, to] = frame.spans[index];
      row.push(place(word.text, frame, from, to));
      const next = frame.spans[index + 1];
      if (next) row.push(place(" ", frame, to, next[0] > to ? next[0] : to + 0.1));
    });
    const beside = goesOnAt(line, read.lines[at + 1]);
    if (beside !== undefined) {
      // The next cell of a table: pasted into a spreadsheet, it goes into its own cell.
      row.push(place("\t", frame, frame.spans[line.words.length - 1][1], beside));
    } else {
      const end = document.createElement("br");
      end.className = CLASS;
      end.setAttribute("role", "presentation");
      row.push(end);
    }

    const isBelow = previous && line.box[1] <= previous.line[1] + (line.box[3] - line.box[1]) / 2;
    if (previous && (isBelow || line.angle)) {
      previous.last.after(...row);
    } else {
      const from = (view.height - line.box[3]) * scale;
      const above = own
        .filter(
          (entry) =>
            entry.bottom <= from + 2 &&
            entry.left < line.box[2] * scale &&
            entry.right > line.box[0] * scale,
        )
        .sort((a, b) => b.bottom - a.bottom)[0];
      const next = above?.element.nextElementSibling;
      home = above?.element;
      // After what was put there before: the column beside this one, which is read first.
      const before = above && lastAfter.get(above.element);
      if (before) before.after(...row);
      else if (above) (next?.tagName === "BR" ? next : above.element).after(...row);
      else if (own.length > 0) container.prepend(...row);
      else container.append(...row);
    }
    const last = row[row.length - 1];
    if (home) lastAfter.set(home, last);
    previous = { line: line.box, last };
  }
}
