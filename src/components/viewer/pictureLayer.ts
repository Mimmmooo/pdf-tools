import type { Box } from "../../lib/annotations";
import { continuesRow } from "../../lib/ocr/ocrLines";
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

  const place = (text: string, box: Box) => {
    const span = document.createElement("span");
    const [x, y] = view.convertToPdfPoint(box[0], view.height - box[3]) as [number, number];
    const size = box[3] - box[1];
    span.className = CLASS;
    span.textContent = text;
    span.style.left = `${((x - left) / (right - left)) * 100}%`;
    span.style.top = `${((top - y) / (top - bottom)) * 100}%`;
    span.style.fontSize = `calc(var(--scale-factor) * ${size.toFixed(2)}px)`;
    span.style.fontFamily = "sans-serif";
    const turn = page.rotate % 360 ? `rotate(${-page.rotate}deg) ` : "";
    const natural = widthOf(text) * size;
    span.style.transform = `${turn}scaleX(${natural > 0 ? (box[2] - box[0]) / natural : 1})`;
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

  for (const [at, line] of read.lines.entries()) {
    const row: Element[] = [];
    line.words.forEach((word, index) => {
      // All words of a line are as tall as the line, so the selection is one even band.
      const box: Box = [word.box[0], line.box[1], word.box[2], line.box[3]];
      row.push(place(word.text, box));
      const next = line.words[index + 1];
      if (next && next.box[0] > word.box[2]) {
        row.push(place(" ", [word.box[2], line.box[1], next.box[0], line.box[3]]));
      } else if (next)
        row.push(place(" ", [word.box[2], line.box[1], word.box[2] + 0.1, line.box[3]]));
    });
    const beside = read.lines[at + 1];
    if (continuesRow(line, beside)) {
      // The next cell of a table: pasted into a spreadsheet, it goes into its own cell.
      row.push(place("\t", [line.box[2], line.box[1], beside.box[0], line.box[3]]));
    } else {
      const end = document.createElement("br");
      end.className = CLASS;
      end.setAttribute("role", "presentation");
      row.push(end);
    }

    if (previous && line.box[1] <= previous.line[1] + (line.box[3] - line.box[1]) / 2) {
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
      if (above) (next?.tagName === "BR" ? next : above.element).after(...row);
      else if (own.length > 0) container.prepend(...row);
      else container.append(...row);
    }
    previous = { line: line.box, last: row[row.length - 1] };
  }
}
