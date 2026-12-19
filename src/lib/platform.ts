import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { currentSystem } from "./changelog";
import { fileNameFromPath, isPdfFile, looksLikePdf } from "./pdf/pdfFiles";
import { logInfo } from "./log";

/** A file loaded into memory, with its path when it came from the desktop. */
export interface OpenedFile {
  name: string;
  path: string | null;
  bytes: Uint8Array;
}

export interface FileFilter {
  name: string;
  extensions: string[];
}

const PDF_FILTER: FileFilter = { name: "PDF documents", extensions: ["pdf"] };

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

/** Show the native Open dialog for any of the given file types. */
export async function pickFilePaths(filters: FileFilter[], multiple = true): Promise<string[]> {
  const result = await open({ multiple, directory: false, filters });
  if (result === null) return [];
  return Array.isArray(result) ? result : [result];
}

/** Show the native folder picker. Returns null when cancelled. */
export async function pickFolder(): Promise<string | null> {
  const result = await open({ multiple: false, directory: true });
  return typeof result === "string" ? result : null;
}

/** Read a document or image to convert (desktop). */
export async function readDocumentPath(path: string): Promise<OpenedFile> {
  const buffer = await invoke<ArrayBuffer>("read_document", { path });
  return { name: fileNameFromPath(path), path, bytes: new Uint8Array(buffer) };
}

/** Read any file chosen in a browser file input. */
export async function readAnyBrowserFile(file: File): Promise<OpenedFile> {
  return { name: file.name, path: null, bytes: new Uint8Array(await file.arrayBuffer()) };
}

/**
 * Where LibreOffice comes from: PDF Studio's installer, a download made in the app, or the
 * computer itself.
 */
export type ConverterSource = "included" | "downloaded" | "system";

export interface ConverterStatus {
  source: ConverterSource | null;
  /** Size of the download in bytes, or null when the app cannot add the converter here. */
  downloadSize: number | null;
}

/** Whether LibreOffice is available for document conversion (desktop only). */
export async function getConverterStatus(): Promise<ConverterStatus> {
  if (!isDesktop()) return { source: null, downloadSize: null };
  return invoke<ConverterStatus>("converter_status");
}

export type ConverterProgress =
  | { phase: "downloading"; received: number; total: number }
  | { phase: "checking" }
  | { phase: "installing" };

/** Download LibreOffice and add it to the app. Rejects with "cancelled" when stopped. */
export async function installConverter(
  onProgress: (progress: ConverterProgress) => void,
): Promise<void> {
  const channel = new Channel<ConverterProgress>();
  channel.onmessage = onProgress;
  await invoke("install_converter", { onProgress: channel });
}

export const cancelConverterInstall = (): Promise<void> => invoke("cancel_converter_install");

/** Delete the converter that was downloaded in the app. */
export const removeConverter = (): Promise<void> => invoke("remove_converter");

/** Convert a document with LibreOffice: "pdf", "docx", "odt", or "pptx". */
export async function officeConvert(
  bytes: Uint8Array,
  name: string,
  target: string,
): Promise<Uint8Array> {
  if (!isDesktop()) {
    throw new Error("Converting Office documents works in the PDF Studio desktop app.");
  }
  logInfo(`Office conversion of "${name}" to ${target} (${bytes.byteLength} bytes)`);
  const result = await invoke<ArrayBuffer>("office_convert", bytes, {
    headers: { "x-name": encodeURIComponent(name), "x-target": target },
  });
  return new Uint8Array(result);
}

/** Join a folder and a file name with the platform's separator. */
export function joinPath(folder: string, name: string): string {
  const separator = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return folder.endsWith(separator) ? folder + name : folder + separator + name;
}

/** Write a file to a path chosen earlier (desktop), atomically. */
export async function writeFileAt(path: string, bytes: Uint8Array): Promise<void> {
  await invoke("write_file", bytes, { headers: { "x-path": encodeURIComponent(path) } });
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

/** PDF paths the system asked the app to open ("Open with", double-click), each given once. */
export const takeOpenedPdfs = (): Promise<string[]> => invoke("take_opened_pdfs");

/** The path with the first extension added, unless it already ends in one of them. */
export function withExtension(path: string, extensions: string[]): string {
  const lower = path.toLowerCase();
  const there = extensions.some((extension) => lower.endsWith(`.${extension.toLowerCase()}`));
  return there || extensions.length === 0 ? path : `${path}.${extensions[0]}`;
}

/**
 * Ask where to save and write the bytes. On the desktop the native Save dialog
 * is used and the file is written atomically; in a browser it is downloaded.
 * Returns the saved path or file name, or null when the user cancelled.
 */
export async function saveBytes(
  bytes: Uint8Array,
  suggestedName: string,
  filter: FileFilter = PDF_FILTER,
): Promise<string | null> {
  if (!isDesktop()) {
    downloadBytes(bytes, suggestedName);
    return suggestedName;
  }

  logInfo(`Save dialog opening for "${suggestedName}" (${bytes.byteLength} bytes)`);
  let path = await save({ defaultPath: suggestedName, filters: [filter] });
  // The Linux dialog does not add the extension. Adding it here skips the dialog's "Replace this
  // file?" question, so when that file exists the dialog opens again with the complete name.
  while (path && currentSystem() === "Linux") {
    const complete = withExtension(path, filter.extensions);
    if (complete === path || !(await invoke<boolean>("file_exists", { path: complete }))) {
      path = complete;
      break;
    }
    path = await save({ defaultPath: complete, filters: [filter] });
  }
  if (!path) {
    logInfo("Save dialog cancelled");
    return null;
  }
  logInfo(`Writing ${bytes.byteLength} bytes to ${path}`);
  await invoke("write_file", bytes, { headers: { "x-path": encodeURIComponent(path) } });
  logInfo(`Saved ${path}`);
  return path;
}

export function downloadBytes(bytes: Uint8Array, fileName: string): void {
  const blob = new Blob([bytes as BlobPart], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A newer version of the app, found on GitHub. */
export interface AvailableUpdate {
  version: string;
  /** Release notes, in the format of CHANGELOG.md. */
  notes: string;
  downloaded: boolean;
}

/** Ask GitHub for a newer version (desktop only). Null when this one is up to date. */
export async function checkForUpdate(): Promise<AvailableUpdate | null> {
  if (!isDesktop()) throw new Error("Updates work in the PDF Studio desktop app.");
  return (await invoke<AvailableUpdate | null>("check_for_update")) ?? null;
}

/** Download the update found by the last check. Its signature is verified in Rust. */
export async function downloadUpdate(
  onProgress: (progress: { received: number; total: number | null }) => void,
): Promise<void> {
  const channel = new Channel<{ received: number; total: number | null }>();
  channel.onmessage = onProgress;
  await invoke("download_update", { onProgress: channel });
}

/** On Windows the installer closes the app, and opens the new version when `restart` is true. */
export const installUpdate = (restart: boolean): Promise<void> =>
  invoke("install_update", { restart });

export const restartApp = (): Promise<void> => invoke("restart_app");

/**
 * Show a PNG as the app's icon in the Dock or taskbar, and on a Mac also in Finder.
 * `standard`: this is the icon the app was installed with.
 */
export const setAppIcon = (png: Uint8Array, standard: boolean): Promise<void> =>
  invoke("set_app_icon", png, standard ? { headers: { "x-standard-icon": "1" } } : undefined);

/** Give the title bar the colours of the theme. Only Linux lets an app draw it. */
export async function setTitleBar(background: string, text: string): Promise<void> {
  if (isDesktop() && currentSystem() === "Linux") {
    await invoke("set_title_bar", { background, text });
  }
}

/** Open one of the addresses in links.rs in the browser or mail app. */
export const openLinkInSystem = (name: string): Promise<void> => invoke("open_link", { name });

/** Open a web page or e-mail address that a PDF links to. */
export const openWebLinkInSystem = (address: string): Promise<void> =>
  invoke("open_web_link", { address });

/**
 * Whether macOS keeps the app from changing its icon in Finder and Launchpad, because the
 * installer gave the app to the system.
 */
export async function iconLocked(): Promise<boolean> {
  return isDesktop() && invoke<boolean>("icon_locked");
}

/** Let the app change its own icon. macOS asks for an administrator's password. */
export const unlockIcon = (): Promise<void> => invoke("unlock_icon");

/** Macs print a PDF itself. Elsewhere the pages are drawn as pictures first (printPdf.ts). */
export const printsPdfs = (): boolean => isDesktop() && currentSystem() === "macOS";

/** Open the print window of macOS for a PDF. */
export const printPdfInSystem = (bytes: Uint8Array, password?: string): Promise<void> =>
  invoke(
    "print_pdf",
    bytes,
    password ? { headers: { "x-pdf-password": encodeURIComponent(password) } } : undefined,
  );

/** Open the system's print window for what the page shows when printed. */
export async function printWindow(): Promise<void> {
  if (isDesktop()) await invoke("print_window");
  else window.print();
}

/** Whether this copy of the app can start its own uninstaller. */
export async function canUninstall(): Promise<boolean> {
  return isDesktop() && invoke<boolean>("can_uninstall");
}

/** Start the uninstaller. It waits for the app to quit. */
export const startUninstall = (): Promise<void> => invoke("start_uninstall");
