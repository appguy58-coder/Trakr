import type { TrakrSnapshot } from '../domain/types';
import {
  createEmptySnapshot,
  unwrapAndMigrateStoredData,
  wrapSnapshotEnvelope,
} from './migrations';

export { createEmptySnapshot };

const DB_NAME = 'trakr_local_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const SNAPSHOT_KEY = 'snapshot_v1';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open local database.'));
  });
}

/**
 * Loads the persisted snapshot from IndexedDB (running non-destructive forward migrations if needed).
 * Throws if the stored data uses a newer unsupported schema version so data is never silently reset.
 */
export async function loadSnapshot(): Promise<TrakrSnapshot> {
  let rawResult: unknown = undefined;
  let idbSucceeded = false;

  try {
    const db = await openDb();
    rawResult = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(SNAPSHOT_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to read local database.'));
    });
    db.close();
    idbSucceeded = true;
  } catch (err) {
    // Fallback for restricted private modes where IDB may throw
    try {
      const raw = localStorage.getItem(SNAPSHOT_KEY);
      if (raw) {
        rawResult = JSON.parse(raw);
      } else {
        return createEmptySnapshot();
      }
    } catch {
      throw err instanceof Error ? err : new Error('Unable to access local storage.');
    }
  }

  if (rawResult === undefined || rawResult === null) {
    if (idbSucceeded) {
      return createEmptySnapshot();
    }
    return createEmptySnapshot();
  }

  // Intentionally outside the IDB catch block so future-schema errors surface loudly
  const { snapshot, migrated } = unwrapAndMigrateStoredData(rawResult);
  if (migrated) {
    try {
      await saveSnapshotAtomic(snapshot);
    } catch {
      // Keep migrated in-memory snapshot usable even if opportunistic re-write fails
    }
  }
  return snapshot;
}

/**
 * Writes the entire versioned snapshot envelope in a single atomic IndexedDB readwrite transaction.
 * Only resolves once `tx.oncomplete` fires (durable persistence confirmation).
 */
export async function saveSnapshotAtomic(snapshot: TrakrSnapshot): Promise<void> {
  const envelope = wrapSnapshotEnvelope(snapshot);
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(envelope, SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Database transaction failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('Database transaction was aborted.'));
    });
    db.close();
  } catch (err) {
    try {
      localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(envelope));
    } catch {
      throw err instanceof Error ? err : new Error('Failed to save changes locally.');
    }
  }
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Trigger a browser file download for the exported JSON backup.
 */
export function downloadJsonFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
