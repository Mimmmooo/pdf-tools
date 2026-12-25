import { annotationBounds } from "./annotations";
import type { Annotation, Box, ImageAnnotation } from "./annotations";
import { logError } from "./log";
import { runPdfOperation } from "./pdfOperationsClient";
import { loadAnnotationFonts } from "./systemFonts";
import { useDocumentStore } from "../store/documentStore";

/**
 * A picture the user put on the page or moved there. Not a comment of the PDF that stands as a
 * picture, and not one that goes along with another item.
 */
export const isAddedPicture = (annotation: Annotation | undefined): annotation is ImageAnnotation =>
  annotation?.kind === "image" && annotation.src !== "" && !annotation.note && !annotation.on;

/** The picture with what stands on it, such as text changed inside it: they go in together. */
const withWhatIsOn = (picture: ImageAnnotation, annotations: readonly Annotation[]) => [
  picture,
  ...annotations.filter((other) => "on" in other && other.on === picture.id),
];

const touches = (a: Box, b: Box) =>
  Math.min(a[2], b[2]) > Math.max(a[0], b[0]) && Math.min(a[3], b[3]) > Math.max(a[1], b[1]);

/** All of the page that an annotation takes, also what it hides in its old place. */
function areasOf(annotation: Annotation): Box[] {
  const areas = [annotationBounds(annotation)];
  if (annotation.kind === "textEdit") areas.push(annotation.cover);
  if (annotation.kind === "image" && annotation.lifted) areas.push(annotation.lifted.box);
  return areas;
}

/**
 * Whether the picture can be written into its page on its own. Not when other changes still to
 * be written lie on it or stand on it: they were made with the page as it was.
 */
export function canWriteIn(picture: ImageAnnotation, annotations: readonly Annotation[]): boolean {
  const group = withWhatIsOn(picture, annotations);
  const areas = group.flatMap(areasOf);
  return annotations.every(
    (other) =>
      group.includes(other) ||
      other.page !== picture.page ||
      !areasOf(other).some((area) => areas.some((taken) => touches(area, taken))),
  );
}

/** Pictures being written into their page now, by id. */
const writing = new Set<string>();

/** Where pictures the user added were written into their page, by document. */
const placed = new Map<string, Array<{ page: number; box: Box }>>();

/** This far apart, in points, two boxes are the same place. */
const SAME_PLACE = 1;

/**
 * Whether a picture of the page at `box` is one the user added in this session and that was
 * written into it then: the eraser takes away its pixels, as it does for added pictures.
 */
export function wasPlaced(documentId: string, page: number, box: Box): boolean {
  return (placed.get(documentId) ?? []).some(
    (other) =>
      other.page === page &&
      other.box.every((value, index) => Math.abs(value - box[index]) <= SAME_PLACE),
  );
}

/**
 * Write a picture the user added into its page, as one step that can be undone. It is then part
 * of the page like its other pictures: its text is read, and can be selected, searched, edited
 * and moved. `wanted` says whether that is still so once the page is written. Gives whether it was
 * written.
 */
export async function writePictureIn(
  documentId: string,
  pictureId: string,
  wanted: () => boolean = () => true,
): Promise<boolean> {
  const find = () => useDocumentStore.getState().documents.find(({ id }) => id === documentId);
  const before = find();
  const picture = before?.annotations.find(({ id }) => id === pictureId);
  if (!before || !isAddedPicture(picture) || writing.has(pictureId)) return false;
  if (!canWriteIn(picture, before.annotations)) return false;
  const group = withWhatIsOn(picture, before.annotations);
  writing.add(pictureId);
  try {
    const fonts = await loadAnnotationFonts(group);
    const bytes = await runPdfOperation("applyAnnotations", before.bytes, group, fonts);
    const now = find();
    // Changed in the meantime: the picture stays as it is, and is written when the PDF is.
    if (
      !now ||
      now.bytes !== before.bytes ||
      group.some((item) => !now.annotations.includes(item)) ||
      !wanted()
    ) {
      return false;
    }
    useDocumentStore.getState().applyEdit(
      documentId,
      bytes,
      "Picture placed",
      now.annotations.filter((annotation) => !group.includes(annotation)),
    );
    placed.set(documentId, [
      ...(placed.get(documentId) ?? []),
      { page: picture.page, box: picture.box },
    ]);
    return true;
  } catch (error) {
    logError("The picture could not be written into the page:", error);
    return false;
  } finally {
    writing.delete(pictureId);
  }
}
