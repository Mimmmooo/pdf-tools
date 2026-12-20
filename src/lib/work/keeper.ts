import { documentFont, restoreDocumentFont } from "../documentFonts";
import { logError } from "../log";
import type { OpenedFile } from "../platform";
import { useDocumentStore } from "../../store/documentStore";
import type { PdfDocumentEntry } from "../../store/documentStore";
import { usePreferencesStore } from "../../store/preferencesStore";
import { useWorkStore } from "../../store/workStore";
import { deleteWorks, readParts, readWorks, storeWork, updateWork } from "./database";
import { fingerprint, unpackWork, WorkPacker } from "./pack";
import type { KeptWork } from "./pack";

/**
 * Keeps every change on this computer as soon as it is made, so it survives a crash, and brings
 * it back. The PDF file itself is only written by "Export".
 */

/** History of exported, closed PDFs is kept this long, and for this many of them. */
const KEEP_DAYS = 30;
const KEEP_FINISHED = 50;
/** An opened work that makes the app crash again must not be opened at every start. */
const SAFE_AFTER = 10_000;

type Job = { doc: PdfDocumentEntry; open: boolean } | "delete";

const jobs = new Map<string, Job>();
const packers = new Map<string, WorkPacker>();
const fingerprints = new Map<string, string>();
/** Closed with "Discard changes". */
const discarded = new Set<string>();
let running: Promise<void> | null = null;

const setWorks = (update: (works: KeptWork[]) => KeptWork[]) =>
  useWorkStore.setState((state) => ({ works: update(state.works) }));

async function write(id: string, job: Job): Promise<void> {
  if (job === "delete") {
    packers.delete(id);
    fingerprints.delete(id);
    await deleteWorks([id]);
    setWorks((works) => works.filter((work) => work.id !== id));
    return;
  }
  const { doc, open } = job;
  if (doc.fingerprint) fingerprints.set(id, doc.fingerprint);
  else if (!fingerprints.has(id)) {
    // The first step is the file as it was opened.
    fingerprints.set(id, fingerprint((doc.history[0] ?? doc).bytes));
  }
  const known = packers.get(id);
  const packer = known ?? new WorkPacker();
  packers.set(id, packer);
  const { work, added, removed } = packer.pack(doc, fingerprints.get(id)!, open, documentFont);
  await storeWork(work, added, removed, !known);
  if (!open) {
    packers.delete(id);
    fingerprints.delete(id);
  }
  setWorks((works) => [work, ...works.filter((other) => other.id !== id)]);
}

async function work(): Promise<void> {
  // Changes made together are written together.
  await Promise.resolve();
  while (jobs.size > 0) {
    const [id, job] = jobs.entries().next().value!;
    jobs.delete(id);
    try {
      await write(id, job);
      useWorkStore.setState(({ failed }) => ({ failed: failed.filter((other) => other !== id) }));
    } catch (error) {
      // What is stored is not known now: the next change writes everything.
      packers.delete(id);
      logError("The changes could not be kept:", error);
      if (!useWorkStore.getState().failed.includes(id)) {
        useWorkStore.setState(({ failed }) => ({ failed: [...failed, id] }));
        useDocumentStore
          .getState()
          .setError(
            "Your changes could not be kept on this computer. The disk may be full. Export your PDF so nothing is lost.",
          );
      }
    }
  }
}

function add(id: string, job: Job): void {
  jobs.set(id, job);
  running ??= work().finally(() => {
    running = null;
  });
}

/** Whether changes are still being written. */
export const isKeeping = (): boolean => running !== null;

/** Wait until every change is on disk, but never so long that the app cannot be closed. */
export async function finishKeeping(): Promise<void> {
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, 10_000));
  await Promise.race([running ?? Promise.resolve(), timeout]);
}

const hasWork = (doc: PdfDocumentEntry) =>
  doc.dirty || doc.history.length > 0 || doc.future.length > 0;

const KEPT_FIELDS = ["bytes", "annotations", "history", "future", "name", "path", "dirty"] as const;

function watch(): void {
  useDocumentStore.subscribe(({ documents }, { documents: before }) => {
    if (documents === before) return;
    const old = new Map(before.map((doc) => [doc.id, doc]));
    for (const doc of documents) {
      const previous = old.get(doc.id);
      old.delete(doc.id);
      // A document that was just brought back is stored already.
      if (!previous && doc.restored) continue;
      if (previous && KEPT_FIELDS.every((field) => previous[field] === doc[field])) continue;
      if (hasWork(doc)) add(doc.id, { doc, open: true });
    }
    if (old.size > 0) useWorkStore.setState({ restored: [] });
    for (const closed of old.values()) {
      const forget =
        discarded.delete(closed.id) ||
        (!closed.dirty && !usePreferencesStore.getState().preferences.rememberRecent);
      if (forget) add(closed.id, "delete");
      else if (hasWork(closed)) add(closed.id, { doc: closed, open: false });
    }
  });
}

/** The next time this document closes, its changes and history are deleted. */
export function discardOnClose(id: string): void {
  discarded.add(id);
}

async function load(kept: KeptWork): Promise<PdfDocumentEntry> {
  const { doc, fonts } = unpackWork(kept, await readParts(kept.id));
  await Promise.all(fonts.map(restoreDocumentFont));
  return doc;
}

function announce(docs: PdfDocumentEntry[]): void {
  const names = docs.filter((doc) => doc.dirty).map((doc) => doc.name);
  if (names.length > 0) useWorkStore.setState({ restored: names });
}

async function start(): Promise<void> {
  const works = (await readWorks()).sort((a, b) => b.changed - a.changed);
  const oldest = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000;
  const old = works
    .filter((kept) => !kept.dirty)
    .filter((kept, index) => index >= KEEP_FINISHED || kept.changed < oldest)
    .map((kept) => kept.id);
  if (old.length > 0) await deleteWorks(old);
  setWorks(() => works.filter((kept) => !old.includes(kept.id)));

  const reopened: KeptWork[] = [];
  const docs: PdfDocumentEntry[] = [];
  for (const kept of works.filter((entry) => entry.open && entry.dirty).reverse()) {
    try {
      await updateWork({ ...kept, open: false });
      docs.push(await load(kept));
      reopened.push(kept);
    } catch (error) {
      logError(`The work on ${kept.name} could not be opened:`, error);
    }
  }
  useDocumentStore.getState().restoreDocuments(docs);
  announce(docs);
  setTimeout(() => {
    for (const kept of reopened) {
      const doc = useDocumentStore.getState().documents.find((entry) => entry.id === kept.id);
      // A document changed since then has been stored as open already.
      if (doc?.restored) add(doc.id, { doc, open: true });
    }
  }, SAFE_AFTER);
}

let ready: Promise<void> = Promise.resolve();

/** Start keeping changes, and open what was being worked on when the app ended. */
export function startKeeping(): void {
  watch();
  ready = start().catch((error: unknown) => logError("The kept work could not be read:", error));
}

/** Resolves when the work of the last time has been opened. */
export const keptWorkReady = (): Promise<void> => ready;

/** Open a work from the start screen. */
export async function openWork(kept: KeptWork): Promise<void> {
  try {
    useDocumentStore.getState().restoreDocuments([await load(kept)]);
  } catch (error) {
    logError(`The work on ${kept.name} could not be opened:`, error);
    useDocumentStore.getState().setError(`The changes to ${kept.name} could not be opened.`);
  }
}

/**
 * Bring back the changes made to these files earlier. Returns the files without any: new ones,
 * and those that another app has changed since.
 */
export async function reopenWork(files: OpenedFile[]): Promise<OpenedFile[]> {
  const fresh: OpenedFile[] = [];
  for (const file of files) {
    const { documents, restoreDocuments } = useDocumentStore.getState();
    if (file.path && documents.some((doc) => doc.path === file.path)) {
      fresh.push(file);
      continue;
    }
    const candidates = useWorkStore
      .getState()
      .works.filter(
        (kept) =>
          kept.path === file.path &&
          kept.name === file.name &&
          !documents.some((doc) => doc.id === kept.id),
      );
    const print = candidates.length > 0 ? fingerprint(file.bytes) : "";
    const kept = candidates.find((entry) => entry.fingerprint === print);
    try {
      if (!kept) {
        fresh.push(file);
        continue;
      }
      const doc = await load(kept);
      restoreDocuments([doc]);
      announce([doc]);
    } catch (error) {
      logError(`The work on ${file.name} could not be opened:`, error);
      fresh.push(file);
    }
  }
  return fresh;
}

const isOpen = (id: string) => useDocumentStore.getState().documents.some((doc) => doc.id === id);

export function deleteWork(id: string): void {
  if (!isOpen(id)) add(id, "delete");
}

/** Closed PDFs without changes that still have to be exported. */
export const finishedWorks = (works: KeptWork[], openIds: readonly string[]): KeptWork[] =>
  works.filter((kept) => !kept.dirty && !openIds.includes(kept.id));

export function deleteFinishedWorks(): void {
  for (const kept of useWorkStore.getState().works) {
    if (!kept.dirty) deleteWork(kept.id);
  }
}
