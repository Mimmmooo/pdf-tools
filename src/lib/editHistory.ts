import { annotationBounds } from "./annotations";
import type { Annotation } from "./annotations";

/** What one step of the edit history did, and when. */
export interface EditStep {
  label: string;
  /** Milliseconds since 1970. */
  at: number;
}

const NAMES: Record<Annotation["kind"], string> = {
  highlight: "Highlight",
  underline: "Underline",
  strikeout: "Strikethrough",
  ink: "Drawing",
  rectangle: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  arrow: "Arrow",
  text: "Text",
  textEdit: "Text",
  note: "Note",
  image: "Picture",
  equation: "Equation",
};

const SNIPPET = 28;

function quoted(item: Annotation): string {
  const text = "text" in item ? item.text.replace(/\s+/g, " ").trim() : "";
  const letters = [...text];
  if (letters.length === 0) return "";
  return `: “${letters.length > SNIPPET ? `${letters.slice(0, SNIPPET).join("")}…` : text}”`;
}

const points = (item: Annotation) =>
  item.kind === "ink" ? item.strokes.map((stroke) => stroke.length).join() : "";

function changeOf(before: Annotation, after: Annotation): string {
  const name = NAMES[after.kind];
  if ("text" in before && "text" in after && before.text !== after.text) {
    return after.text.trim() ? `${name} changed${quoted(after)}` : `${name} removed`;
  }
  if (points(before) !== points(after)) return `${name} partly erased`;
  if (before.kind === "image" && after.kind === "image" && before.src && !after.src) {
    return `${name} removed`;
  }
  if ("tex" in before && "tex" in after && before.tex !== after.tex) return `${name} changed`;
  const old = annotationBounds(before);
  const now = annotationBounds(after);
  if (old.every((value, index) => Math.abs(value - now[index]) < 0.01)) return `${name} restyled`;
  const size = (box: number[]) => [box[2] - box[0], box[3] - box[1]];
  const same = size(old).every((value, index) => Math.abs(value - size(now)[index]) < 0.01);
  if (same) return `${name} moved`;
  return "text" in after ? `${name} restyled` : `${name} resized`;
}

/** A short name for the step from one list of annotations to the next. */
export function describeChange(before: Annotation[], after: Annotation[]): string {
  const old = new Map(before.map((item) => [item.id, item]));
  const kept = new Set(after.map((item) => item.id));
  const changes: Array<{ text: string; page: number }> = [];
  for (const item of after) {
    const previous = old.get(item.id);
    if (previous === item) continue;
    let text: string;
    if (previous) text = changeOf(previous, item);
    else if (item.kind === "image" && item.lifted) {
      text = item.src ? "Page picture moved" : "Page picture removed";
    } else if (item.kind !== "textEdit") text = `${NAMES[item.kind]} added${quoted(item)}`;
    else text = item.text.trim() ? `Text changed${quoted(item)}` : "Text removed";
    changes.push({ text, page: item.page });
  }
  for (const item of before) {
    if (!kept.has(item.id)) changes.push({ text: `${NAMES[item.kind]} removed`, page: item.page });
  }
  const [first] = changes;
  if (!first) return "Changed";
  const text = changes.length === 1 ? first.text : `${changes.length} items changed`;
  const samePage = changes.every(({ page }) => page === first.page);
  return samePage ? `${text} · page ${first.page}` : text;
}

/** "14:32" today, and with the date before that. */
export function stepTime(at: number, now = Date.now()): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === new Date(now).toDateString()) return time;
  return `${date.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}
