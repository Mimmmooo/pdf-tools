/**
 * The desktop app delivers dropped files to the window, not to the element under the pointer.
 * A screen that wants dropped files for itself (such as a Convert tool) registers here; when
 * nothing is registered, dropped PDFs open as documents.
 */
type DropHandler = (paths: string[]) => void;

let handler: DropHandler | null = null;

export function setDropHandler(next: DropHandler | null): void {
  handler = next;
}

export function getDropHandler(): DropHandler | null {
  return handler;
}
