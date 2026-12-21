import type { RecognizedPage } from "./ocr";

/**
 * What was read from pictures, kept on this computer in the app's own database, so that a scan
 * opened again is searched and selected at once. Kept by what was on the picture, so a changed
 * page is read again; and by how it was read, so a better way of reading reads it again too.
 */

/** Change when reading gives different results. */
const VERSION = 2;
const NAME = "pdf-studio.reading";
const STORE = "pages";
/** Pages kept; the ones read longest ago go first. */
const MOST = 5000;

interface Kept {
  key: string;
  page: RecognizedPage;
  at: number;
}

let opening: Promise<IDBDatabase | null> | null = null;

function database(): Promise<IDBDatabase | null> {
  opening ??= new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "key" }).createIndex("at", "at");
    };
    request.onsuccess = () => resolve(request.result);
    // Without it, pages are read each time.
    request.onerror = () => resolve(null);
  });
  return opening;
}

const keyOf = (picture: string) => `${VERSION}:${picture}`;

/** What was read before from the picture whose key is `picture`, if anything. */
export async function keptReading(picture: string): Promise<RecognizedPage | undefined> {
  const db = await database();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORE).objectStore(STORE).get(keyOf(picture));
      request.onsuccess = () => resolve((request.result as Kept | undefined)?.page);
      request.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

/** Keep what was read from a picture; the oldest go when there are too many. */
export async function keepReading(picture: string, page: RecognizedPage): Promise<void> {
  const db = await database();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(STORE, "readwrite");
      const store = transaction.objectStore(STORE);
      store.put({ key: keyOf(picture), page, at: Date.now() } satisfies Kept);
      const counting = store.count();
      counting.onsuccess = () => {
        let extra = counting.result - MOST;
        if (extra <= 0) return;
        const oldest = store.index("at").openCursor();
        oldest.onsuccess = () => {
          const cursor = oldest.result;
          if (!cursor || extra <= 0) return;
          cursor.delete();
          extra -= 1;
          cursor.continue();
        };
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
