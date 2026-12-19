import { describe, expect, it } from "vitest";
import { MAX_POSITIONS, parsePositions, withPosition } from "../src/lib/readingPositions";

describe("reading positions", () => {
  it("keeps the newest page of each file", () => {
    let positions = withPosition([], "/a.pdf", 4);
    positions = withPosition(positions, "/b.pdf", 2);
    positions = withPosition(positions, "/a.pdf", 9);
    expect(positions).toEqual([
      ["/b.pdf", 2],
      ["/a.pdf", 9],
    ]);
    expect(withPosition(positions, "/a.pdf", 1)).toEqual([["/b.pdf", 2]]);
  });

  it("drops the oldest files", () => {
    let positions = parsePositions(null);
    for (let index = 0; index <= MAX_POSITIONS; index += 1) {
      positions = withPosition(positions, `/${index}.pdf`, 2);
    }
    expect(positions).toHaveLength(MAX_POSITIONS);
    expect(positions[0][0]).toBe("/1.pdf");
  });

  it("ignores damaged data", () => {
    expect(parsePositions("{")).toEqual([]);
    expect(parsePositions('{"a":1}')).toEqual([]);
    expect(parsePositions('[["/a.pdf",3],["/b.pdf","x"],[1,2],["/c.pdf",-1],null]')).toEqual([
      ["/a.pdf", 3],
    ]);
  });
});
