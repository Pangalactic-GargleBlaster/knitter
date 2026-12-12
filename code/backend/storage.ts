// Saved patterns live in IndexedDB on her device (the app asks the browser to keep it
// permanently; see main.ts). One object store, keyed by pattern id.

import type { SavedPattern } from './pattern';

const DB_NAME = 'knitter';
const DB_VERSION = 1;
const PATTERNS = 'patterns';

let database: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(PATTERNS, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    database = null; // let the next call try again
    throw error;
  });
  return database;
}

/** Run one request in its own transaction; resolves once the transaction has committed. */
async function run<T>(mode: IDBTransactionMode, makeRequest: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(PATTERNS, mode);
    const request = makeRequest(transaction.objectStore(PATTERNS));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** All saved patterns, most recently updated first. */
export async function listPatterns(): Promise<SavedPattern[]> {
  const patterns = await run<SavedPattern[]>('readonly', (store) => store.getAll());
  return patterns.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getPattern(id: string): Promise<SavedPattern | undefined> {
  return run<SavedPattern | undefined>('readonly', (store) => store.get(id));
}

/** Add a pattern, or replace the saved one with the same id. */
export async function putPattern(pattern: SavedPattern): Promise<void> {
  await run('readwrite', (store) => store.put(pattern));
}
