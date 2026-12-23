import { pageCover } from "../../lib/annotations";
import type {
  Annotation,
  Box,
  ImageAnnotation,
  Point,
  TextEditAnnotation,
} from "../../lib/annotations";
import { logError } from "../../lib/log";
import { measureInk, withTextWidth } from "../../lib/measureText";
import { lookOfText } from "../../lib/ocr/textLook";
import { coversFor, pictureOfObject } from "../../lib/pageBackground";
import type { PageCover } from "../../lib/pageBackground";
import { hitsObject, liesIn } from "../../lib/pageObjects";
import type { PageObject } from "../../lib/pageObjects";
import type { PDFPageProxy } from "../../lib/pdfjs";
import { NO_LAYERS } from "../../lib/underPictures";
import type { Layers } from "../../lib/underPictures";
import { cachedSystemFonts, matchInstalledFamily } from "../../lib/systemFonts";
import type { RunWord } from "./textParts";
import type { TextRun } from "./textRuns";

/**
 * What a PDF's page has already, as items for "Select and move". Each has a stand-in: an
 * annotation with the same id and place, but without what it takes to hide the original. That is
 * made by `liftItems` when the item is first changed.
 */
export interface PageItem {
  id: string;
  standIn: TextEditAnnotation | ImageAnnotation;
  run?: TextRun;
  object?: PageObject;
}

/** Replaces a line of the page by the same text, as an item that can be changed. */
export function editOfRun(
  run: TextRun,
  behind: PageCover | null,
  base: { id: string; page: number },
): TextEditAnnotation {
  const background = behind?.background ?? "#ffffff";
  const look = run.read && behind?.letters ? lookOfText(run.text, behind.letters) : null;
  let { fontSize } = run;
  if (look && look.font !== run.font) {
    // As tall on the page as it was in the other font.
    const [was, is] = [measureInk(run.text, run.font), measureInk(run.text, look.font)];
    if (was.height > 0 && is.height > 0) {
      fontSize = Math.round(((fontSize * was.height) / is.height) * 2) / 2;
    }
  }
  return {
    ...base,
    color: (behind?.painted ? undefined : run.color) ?? behind?.text ?? run.color ?? "#000000",
    background,
    pageColor: background,
    coverImage: behind?.image,
    coverParts: behind?.parts,
    savedCover: behind?.saved,
    ...(behind?.painted && { inPicture: true }),
    fitWidth: run.width,
    originalText: run.text,
    kind: "textEdit",
    cover: behind?.cover ?? run.box,
    x: run.x,
    baseline: run.baseline,
    fontSize,
    font: look?.font ?? run.font,
    // The PDF's own font; else the same font, or its look-alike, on this computer.
    fontFace: run.face ?? matchInstalledFamily(cachedSystemFonts(), run.fontName),
    fallbackFace: run.face ? matchInstalledFamily(cachedSystemFonts(), run.fontName) : null,
    bold: look?.bold ?? run.bold,
    italic: look?.italic ?? run.italic,
    text: run.text,
  };
}

const idOfRun = (page: number, run: TextRun) =>
  `page-${page}-text-${[run.x, run.baseline, run.width].map((value) => value.toFixed(1)).join("_")}`;

/** The items of a page from the bottom up: pictures and drawings in their order, then text. */
export function pageItems(page: number, runs: TextRun[], objects: PageObject[]): PageItem[] {
  const seen = new Set<string>();
  const items: PageItem[] = objects.map((object) => ({
    id: object.id,
    object,
    standIn: { id: object.id, page, kind: "image", color: "#000000", box: object.box, src: "" },
  }));
  for (const run of runs) {
    let id = idOfRun(page, run);
    while (seen.has(id)) id += "-";
    seen.add(id);
    items.push({ id, run, standIn: { ...editOfRun(run, null, { id, page }), width: run.width } });
  }
  return items;
}

export const boxOfItem = (item: PageItem): Box => item.run?.box ?? item.object!.box;

/**
 * The topmost item at a point: text before the pictures and drawings it stands on, unless a
 * picture painted over the text hides it there.
 */
export function itemAt(
  items: readonly PageItem[],
  point: Point,
  tolerance: number,
  layers: Layers = NO_LAYERS,
): PageItem | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const { run, object } = items[index];
    if (run) {
      const [x1, y1, x2, y2] = run.box;
      const inside = point[0] >= x1 && point[0] <= x2 && point[1] >= y1 && point[1] <= y2;
      if (inside && !layers.hidden([point[0] - 1, y1, point[0] + 1, y2])) return items[index];
    } else if (object && hitsObject(object, point, tolerance)) return items[index];
  }
  return undefined;
}

/**
 * The items that stand on one of the others, and what each stands on: those inside it that the
 * page paints after it. Text painted before a picture lies under it.
 */
export function standingOn(
  chosen: readonly PageItem[],
  all: readonly PageItem[],
  layers: Layers = NO_LAYERS,
): Map<PageItem, string> {
  const carriers = chosen.filter(({ object }) => object && !object.letters && !object.note);
  const found = new Map<PageItem, string>();
  for (const item of all) {
    if (chosen.includes(item) || item.object?.note) continue;
    const under = carriers
      .filter(
        (carrier) =>
          (item.object
            ? item.object.order > carrier.object!.order
            : (layers.drawnAt(item.run!.box) ?? Infinity) > carrier.object!.order) &&
          liesIn(boxOfItem(item), carrier.object!.box),
      )
      .sort((a, b) => b.object!.order - a.object!.order)[0];
    if (under) found.set(item, under.id);
  }
  return found;
}

export interface Lifted {
  /** The chosen items and those that stand on them, ready to be changed. */
  items: Annotation[];
  /** Items that cannot be seen, such as old text under an edit that was saved. */
  unseen: string[];
  /** Lines of which only some pieces can be seen. */
  broken: TextRun[];
  /** Replaced text inside a lifted picture: its cover is part of the picture now. */
  attached: Annotation[];
}

/** Takes items off the page so they can be changed, with the page as it was behind them. */
export async function liftItems(
  page: PDFPageProxy,
  chosen: readonly PageItem[],
  all: readonly PageItem[],
  annotations: readonly Annotation[],
  zoom: number,
  layers: Layers = NO_LAYERS,
): Promise<Lifted> {
  const replaced = all.filter((item) => isReplaced(item, annotations));
  const left = all.filter((item) => !replaced.includes(item));
  const carried = standingOn(chosen, left, layers);
  const items = [...chosen, ...carried.keys()];
  const lines = items.filter((item) => item.run);
  const objects = items.filter((item) => item.object);
  const covers = await coversFor(page, {
    hide: {
      lines: lines.map((item) => item.run!),
      objects: objects.map((item) => item.object!),
    },
    lines: all.flatMap((item) => item.run ?? []),
    hidden: {
      lines: replaced.flatMap((item) => item.run ?? []),
      objects: replaced.flatMap((item) => item.object ?? []),
    },
    zoom,
  });
  const result: Lifted = { items: [], unseen: [], broken: [], attached: [] };
  for (const [index, item] of objects.entries()) {
    const cover = covers.objects[index];
    const inside = annotations.filter(
      (other): other is TextEditAnnotation =>
        other.kind === "textEdit" &&
        Boolean(other.inPicture) &&
        item.object!.pictures.length > 0 &&
        liesIn(other.cover, item.object!.box),
    );
    const picture =
      cover &&
      (await pictureOfObject(
        page,
        item.object!,
        inside.map((other) => pageCover(other, true)!),
      ).catch((error: unknown) => {
        logError("A part of the page could not be taken off it:", error);
        return null;
      }));
    if (!cover || !picture) {
      result.unseen.push(item.id);
      continue;
    }
    const on = carried.get(item);
    result.items.push({
      ...(item.standIn as ImageAnnotation),
      ...picture,
      from: picture.box,
      lifted: cover,
      ...(item.object!.note && { note: { id: item.object!.note, from: picture.box } }),
      ...(on && { on }),
    });
    result.attached.push(...inside.map((other) => ({ ...other, on: item.id })));
  }
  for (const [index, item] of lines.entries()) {
    const behind = covers.lines[index];
    const run = item.run!;
    if (behind.hidden) result.unseen.push(item.id);
    else if (behind.partlyHidden && run.pieces) result.broken.push(run);
    else {
      const on = carried.get(item);
      const edit = editOfRun(run, behind, { id: item.id, page: page.pageNumber });
      result.items.push(withTextWidth({ ...edit, ...(on && { on }) }));
    }
  }
  return result;
}

/** Whether an item of the page was changed already, so an annotation stands in for it. */
export function isReplaced(item: PageItem, annotations: readonly Annotation[]): boolean {
  if (annotations.some((other) => other.id === item.id)) return true;
  return item.run !== undefined && isRunReplaced(item.run, annotations);
}

export function isRunReplaced(
  run: TextRun,
  annotations: readonly Annotation[],
  /** Its words, when known: then it is replaced only when all of them are. */
  words: readonly RunWord[] | null = run.words ?? null,
): boolean {
  const y = run.baseline + run.fontSize * 0.2;
  const coverOf = (item: Annotation) =>
    item.kind === "textEdit"
      ? item.cover
      : // Text inside a picture goes with the picture.
        item.kind === "image" && run.read
        ? item.lifted?.box
        : undefined;
  const covered = (x: number) =>
    annotations.filter((item) => {
      const cover = coverOf(item);
      return cover && x >= cover[0] && x <= cover[2] && y >= cover[1] && y <= cover[3];
    });
  if (words?.length) return words.every((word) => covered((word.x + word.end) / 2).length > 0);
  return covered(run.x + run.width / 2).some((item) => {
    if (item.kind !== "textEdit") return true;
    // Words replaced in the middle of a line leave the rest of it as it is.
    const across = Math.min(item.cover[2], run.x + run.width) - Math.max(item.cover[0], run.x);
    return across >= run.width * 0.6;
  });
}
