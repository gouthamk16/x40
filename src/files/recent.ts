import { FileSet } from "./fileset";

/** Keeps the last opened model in this browser, so it can be reopened with one click. */
export interface Recent { name: string; entry: string; when: number }
interface Stored extends Recent { files: [string, Blob][] }

const MAX_BYTES = 150e6;

function open(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const request = indexedDB.open("x40", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("recent");
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error);
  });
}
async function run<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, fail) => {
      const request = act(db.transaction("recent", mode).objectStore("recent"));
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
    });
  } finally { db.close(); }
}

/** Storage may be off or full. Losing this shortcut is not worth an error message. */
export async function remember(name: string, entry: string, files: FileSet): Promise<void> {
  const entries = files.entries();
  if (entries.reduce((sum, [, b]) => sum + b.size, 0) > MAX_BYTES) return;
  const stored: Stored = { name, entry, when: Date.now(), files: entries };
  await run("readwrite", s => s.put(stored, "last")).catch(() => undefined);
}
export async function lastOpened(): Promise<{ recent: Recent; files: FileSet } | null> {
  const stored = await run<Stored | undefined>("readonly", s => s.get("last")).catch(() => undefined);
  return stored ? { recent: stored, files: new FileSet(stored.files) } : null;
}
