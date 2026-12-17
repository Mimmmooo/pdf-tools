import { isTauri } from "@tauri-apps/api/core";
import { error as writeError, info as writeInfo } from "@tauri-apps/plugin-log";

/**
 * Write to the app's log file on the desktop (macOS: ~/Library/Logs/com.pdfstudio.desktop),
 * and to the console everywhere. Logging must never break the app, so failures are ignored.
 */
export function logInfo(message: string): void {
  console.info(message);
  if (isTauri()) void writeInfo(message).catch(() => undefined);
}

export function logError(message: string, cause?: unknown): void {
  const detail =
    cause instanceof Error ? `${cause.name}: ${cause.message}\n${cause.stack ?? ""}` : cause;
  const text = detail === undefined ? message : `${message} ${String(detail)}`;
  console.error(text);
  if (isTauri()) void writeError(text).catch(() => undefined);
}

/** Record uncaught errors and rejected promises so silent failures show up in the log. */
export function installGlobalErrorLogging(): void {
  window.addEventListener("error", (event) =>
    logError("Uncaught error:", event.error ?? event.message),
  );
  window.addEventListener("unhandledrejection", (event) =>
    logError("Unhandled promise rejection:", event.reason),
  );
}
