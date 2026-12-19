/**
 * Tables that are drawn with lines: their rows, columns and merged cells come from the lines, so
 * long and wrapped text, empty cells and cells over several columns all stay in their place.
 * Pure functions, so they can be tested without pdf.js.
 */

/** A straight line on the page, in points from the bottom left. */
export interface Segment {
  /** Runs from left to right; otherwise from bottom to top. */
  across: boolean;
  /** Its height on the page, or its distance from the left for upright lines. */
  at: number;
  from: number;
  to: number;
  /** #rrggbb */
  color?: string;
}

export interface GridCell<P> {
  row: number;
  column: number;
  rowSpan: number;
  colSpan: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  pieces: P[];
}

export interface Grid<P> {
  /** Edges of the columns, left to right. */
  xs: number[];
  /** Edges of the rows, top to bottom. */
  ys: number[];
  cells: Array<GridCell<P>>;
  color: string;
}

interface Placed {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
}

/** How far lines may miss each other and still meet. */
const REACH = 3;

/** Joins pieces of the same line (cell borders are often drawn cell by cell). */
function joinSegments(segments: Segment[]): Segment[] {
  const joined: Segment[] = [];
  const sorted = [...segments].sort(
    (a, b) => Number(a.across) - Number(b.across) || a.at - b.at || a.from - b.from,
  );
  for (const segment of sorted) {
    const same = joined.find(
      (other) =>
        other.across === segment.across &&
        Math.abs(other.at - segment.at) <= 1.5 &&
        segment.from <= other.to + REACH &&
        segment.to >= other.from - REACH,
    );
    if (same) {
      same.from = Math.min(same.from, segment.from);
      same.to = Math.max(same.to, segment.to);
    } else joined.push({ ...segment });
  }
  return joined;
}

/** Values closer than `reach` as one, in rising order. */
function distinct(values: number[], reach: number): number[] {
  const result: number[] = [];
  for (const value of [...values].sort((a, b) => a - b)) {
    if (result.length === 0 || value - result.at(-1)! > reach) result.push(value);
  }
  return result;
}

/** Lines that touch each other, directly or through others. */
function connected(segments: Segment[]): Segment[][] {
  const group = segments.map((_, index) => index);
  const find = (index: number): number => {
    while (group[index] !== index) index = group[index] = group[group[index]];
    return index;
  };
  const across = segments.flatMap((segment, index) => (segment.across ? [index] : []));
  const upright = segments.flatMap((segment, index) => (segment.across ? [] : [index]));
  for (const a of across) {
    for (const b of upright) {
      const [row, column] = [segments[a], segments[b]];
      if (
        column.at >= row.from - REACH &&
        column.at <= row.to + REACH &&
        row.at >= column.from - REACH &&
        row.at <= column.to + REACH
      ) {
        group[find(a)] = find(b);
      }
    }
  }
  const groups = new Map<number, Segment[]>();
  segments.forEach((segment, index) => {
    const root = find(index);
    const list = groups.get(root);
    if (list) list.push(segment);
    else groups.set(root, [segment]);
  });
  return [...groups.values()];
}

/** The tables drawn on a page, with the pieces of text in each cell, and all other pieces. */
export function findGrids<P extends Placed>(
  segments: Segment[],
  pieces: P[],
  page: { width: number; height: number },
): { grids: Array<Grid<P>>; rest: P[] } {
  const grids: Array<Grid<P>> = [];
  // Drawings with thousands of lines (maps, plans) are not tables.
  if (segments.length < 3 || segments.length > 6000) return { grids, rest: pieces };
  let rest = pieces;
  const groups = connected(joinSegments(segments)).sort(
    (a, b) => Math.max(...b.map(topOf)) - Math.max(...a.map(topOf)),
  );
  for (const group of groups) {
    const rows = group.filter((segment) => segment.across);
    const columns = group.filter((segment) => !segment.across);
    if (rows.length < 2 || columns.length < 1) continue;
    // Tables without lines at the sides end where their rows end.
    const xs = distinct(
      [...columns.map(({ at }) => at), ...rows.flatMap(({ from, to }) => [from, to])],
      REACH * 1.5,
    );
    const ys = distinct(
      [...rows.map(({ at }) => at), ...columns.flatMap(({ from, to }) => [from, to])],
      REACH,
    ).reverse();
    const [across, down] = [xs.length - 1, ys.length - 1];
    if (across < 2 || down < 1 || across > 40 || down > 200) continue;

    const covers = (segment: Segment, value: number) =>
      segment.from - 1 <= value && segment.to + 1 >= value;
    const lineRightOf = (row: number, column: number) =>
      columns.some(
        (segment) =>
          Math.abs(segment.at - xs[column + 1]) <= REACH * 1.5 &&
          covers(segment, (ys[row] + ys[row + 1]) / 2),
      );
    const lineBelow = (row: number, column: number) =>
      rows.some(
        (segment) =>
          Math.abs(segment.at - ys[row + 1]) <= REACH &&
          covers(segment, (xs[column] + xs[column + 1]) / 2),
      );

    const taken = ys.map(() => xs.map(() => false));
    const cells: Array<GridCell<P>> = [];
    for (let row = 0; row < down; row += 1) {
      for (let column = 0; column < across; column += 1) {
        if (taken[row][column]) continue;
        let colSpan = 1;
        while (
          column + colSpan < across &&
          !taken[row][column + colSpan] &&
          !lineRightOf(row, column + colSpan - 1)
        ) {
          colSpan += 1;
        }
        let rowSpan = 1;
        const spanned = Array.from({ length: colSpan }, (_, index) => column + index);
        while (
          row + rowSpan < down &&
          spanned.every(
            (at, index) =>
              !lineBelow(row + rowSpan - 1, at) &&
              !taken[row + rowSpan][at] &&
              (index === colSpan - 1 || !lineRightOf(row + rowSpan, at)),
          )
        ) {
          rowSpan += 1;
        }
        for (let r = row; r < row + rowSpan; r += 1) {
          for (const at of spanned) taken[r][at] = true;
        }
        cells.push({
          row,
          column,
          rowSpan,
          colSpan,
          left: xs[column],
          right: xs[column + colSpan],
          top: ys[row],
          bottom: ys[row + rowSpan],
          pieces: [],
        });
      }
    }
    if (cells.length < 2) continue;

    const outside: P[] = [];
    for (const piece of rest) {
      const x = piece.x + Math.min(piece.width / 2, piece.size);
      const y = piece.y + piece.size * 0.3;
      const cell = cells.find(
        ({ left, right, top, bottom }) => x >= left && x <= right && y >= bottom && y <= top,
      );
      if (cell) cell.pieces.push(piece);
      else outside.push(piece);
    }
    const filled = cells.filter((cell) => cell.pieces.some((piece) => piece.text.trim())).length;
    // The axes and grid lines of a chart have no text between them; a frame around a whole page
    // is not a table either.
    const area = ((xs.at(-1)! - xs[0]) * (ys[0] - ys.at(-1)!)) / (page.width * page.height);
    if (filled < 2 || filled < cells.length * 0.2 || (area > 0.7 && filled <= 4)) continue;
    rest = outside;
    const colors = rows.map(({ color }) => color ?? "#000000");
    grids.push({
      xs,
      ys,
      cells,
      color: colors.sort(
        (a, b) =>
          colors.filter((color) => color === b).length -
          colors.filter((color) => color === a).length,
      )[0],
    });
  }
  return { grids, rest };
}

const topOf = (segment: Segment) => (segment.across ? segment.at : segment.to);
