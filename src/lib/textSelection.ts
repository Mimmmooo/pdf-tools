/**
 * Screen rectangles of the selected text inside pdf.js text layers, one or more per text node.
 * Element boxes are skipped (Range.getClientRects would also return the boxes of whole
 * elements, including the text layer itself).
 */
export function selectedTextRects(
  selection: Pick<Selection, "rangeCount" | "getRangeAt">,
): DOMRect[] {
  const rects: DOMRect[] = [];
  for (let index = 0; index < selection.rangeCount; index += 1) {
    const range = selection.getRangeAt(index);
    if (range.collapsed) continue;
    const common = range.commonAncestorContainer;
    const root = common.nodeType === Node.TEXT_NODE ? common.parentNode : common;
    if (!root) continue;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!range.intersectsNode(node)) continue;
      if (!node.parentElement?.closest(".textLayer")) continue;
      const part = document.createRange();
      part.selectNodeContents(node);
      if (node === range.startContainer) part.setStart(node, range.startOffset);
      if (node === range.endContainer) part.setEnd(node, range.endOffset);
      for (const rect of Array.from(part.getClientRects())) {
        if (rect.width > 0.5 && rect.height > 0.5) rects.push(rect);
      }
    }
  }
  return rects;
}
