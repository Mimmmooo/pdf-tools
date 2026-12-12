import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { fileNameFromPath, isPdfFile, looksLikePdf } from "../pdfFiles";
import { logInfo } from "./log";

/** A file loaded into memory, with its path when it came from the desktop. */
export interface OpenedFile {
  name: string;
  path: string | null;
  bytes: Uint8Array;
}

const PDF_FILTER = { name: "PDF documents", extensions: ["pdf"] };

export const isDesktop = (): boolean => isTauri();

/** Show the native Open dialog. Returns an empty list when cancelled. */
export async function pickPdfPaths(multiple = true): Promise<string[]> {
  const result = await open({ multiple, directory: false, filters: [PDF_FILTER] });
  if (result === null) return [];
  return Array.isArray(result) ? result : [result];
}

export async function readPdfPath(path: string): Promise<OpenedFile> {
  const buffer = await invoke<ArrayBuffer>("read_pdf", { path });
  return { name: fileNameFromPath(path), path, bytes: new Uint8Array(buffer) };
}

export async function readBrowserFile(file: File): Promise<OpenedFile> {
  if (!isPdfFile(file.name, file.type)) {
    throw new Error(`${file.name} is not a PDF file.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLikePdf(bytes)) {
    throw new Error(`${file.name} does not look like a valid PDF.`);
  }
  return { name: file.name, path: null, bytes };
}

/** PDF paths the app was launched with ("Open with", file associations). */
export async function getLaunchPdfPaths(): Promise<string[]> {
  if (!isDesktop()) return [];
  return invoke<string[]>("launch_pdf_paths");
}

/**
 * Ask where to save and write the bytes. On the desktop the native Save dialog
 * is used and the file is written atomically; in a browser it is downloaded.
 * Returns the saved path or file name, or null when the user cancelled.
 */
export async function saveBytes(bytes: Uint8Array, suggestedName: string): Promise<string | null> {
  if (!isDesktop()) {
    downloadBytes(bytes, suggestedName);
    return suggestedName;
  }

  logInfo(`Save dialog opening for "${suggestedName}" (${bytes.byteLength} bytes)`);
  const path = await save({ defaultPath: suggestedName, filters: [PDF_FILTER] });
  if (!path) {
    logInfo("Save dialog cancelled");
    return null;
  }
  logInfo(`Writing ${bytes.byteLength} bytes to ${path}`);
  await invoke("write_file", bytes, { headers: { "x-path": encodeURIComponent(path) } });
  logInfo(`Saved ${path}`);
  return path;
}

function downloadBytes(bytes: Uint8Array, fileName: string): void {
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
