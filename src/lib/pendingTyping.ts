/**
 * Text that is still being typed on a page belongs to the document too. Saving, closing a tab and
 * quitting first put it there, so it is neither left out nor lost without a question.
 */
const typing = new Set<() => void>();

/** Register what finishes the typing that is going on. Returns a function that removes it. */
export function onFinishTyping(finish: () => void): () => void {
  typing.add(finish);
  return () => void typing.delete(finish);
}

export function finishTyping(): void {
  for (const finish of [...typing]) finish();
}
