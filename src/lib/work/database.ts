import type { KeptWork, Part } from "./pack";

/** Where work is kept on this computer: the app's own database, next to its settings. */
const NAME = "pdf-studio.work";
const WORKS = "works";
const PARTS = "parts";

let opening: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(WORKS, { keyPath: "id" });
      request.result.createObjectStore(PARTS);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("The database did not open."));
  }).catch((error: unknown) => {
    // Try again at the next change.
    opening = null;
    throw error;
  });
  return opening;
}

const partsOf = (id: string) => IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);

/** All of it or nothing: a crash in the middle leaves the work as it was before. */
async function change(update: (works: IDBObjectStore, parts: IDBObjectStore) => void) {
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction([WORKS, PARTS], "readwrite", { durability: "strict" });
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("The work was not kept."));
    update(transaction.objectStore(WORKS), transaction.objectStore(PARTS));
  });
}

async function read<T>(store: string, request: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const reading = request(db.transaction(store).objectStore(store));
    reading.onsuccess = () => resolve(reading.result);
    reading.onerror = () => reject(reading.error ?? new Error("The kept work was not read."));
  });
}

/** `replace`: none of the parts stored before are used any more. */
export const storeWork = (
  work: KeptWork,
  added: ReadonlyMap<number, Part>,
  removed: readonly number[],
  replace: boolean,
): Promise<void> =>
  change((works, parts) => {
    if (replace) parts.delete(partsOf(work.id));
    for (const key of removed) parts.delete([work.id, key]);
    for (const [key, part] of added) parts.put(part, [work.id, key]);
    works.put(work);
  });

/** Change what is said about a work, not its steps. */
export const updateWork = (work: KeptWork): Promise<void> => change((works) => works.put(work));

export const deleteWorks = (ids: readonly string[]): Promise<void> =>
  change((works, parts) => {
    for (const id of ids) {
      works.delete(id);
      parts.delete(partsOf(id));
    }
  });

export const readWorks = (): Promise<KeptWork[]> => read(WORKS, (store) => store.getAll());

export async function readParts(id: string): Promise<Map<number, Part>> {
  const [keys, values] = await Promise.all([
    read(PARTS, (store) => store.getAllKeys(partsOf(id))),
    read(PARTS, (store) => store.getAll(partsOf(id)) as IDBRequest<Part[]>),
  ]);
  return new Map(keys.map((key, index) => [(key as [string, number])[1], values[index]]));
}
