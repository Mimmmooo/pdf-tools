/**
 * The open PDF stays loaded behind the start, Convert and Create screens. Its keyboard shortcuts
 * must not change it while it cannot be seen.
 */
export const viewerCovered = (): boolean =>
  document.querySelector(".view-documents[hidden]") !== null;
