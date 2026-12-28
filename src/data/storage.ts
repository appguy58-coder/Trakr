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
export const SYNC_CHANNEL_NAME = 'trakr_sync_v1';

export interface LoadedSnapshotMeta {
  snapshot: TrakrSnapshot;
  revision: number;
  migrated: boolean;
}

export interface SyncMessage {
  type: 'snapshot_updated';
  revision: number;
  updated_at: number;
  tabId: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser. Trakr requires IndexedDB to store your data safely.'));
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
    req.onblocked = () =>
      reject(new Error('Local database upgrade is blocked by another open tab. Close other Trakr tabs and retry.'));
  });
}

/**
 * Loads the persisted snapshot from IndexedDB (running non-destructive forward migrations if needed).
 * Never falls back to localStorage and never silently returns empty data when IndexedDB fails or data is corrupt.
 */
export async function loadSnapshotWithMeta(): Promise<LoadedSnapshotMeta> {
  const db = await openDb();
  let rawResult: unknown = undefined;
  try {
    rawResult = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(SNAPSHOT_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to read local database.'));
      tx.onabort = () => reject(tx.error ?? new Error('Database read transaction was aborted.'));
    });
  } finally {
    db.close();
  }

  if (rawResult === undefined || rawResult === null) {
    return {
      snapshot: createEmptySnapshot(),
      revision: 0,
      migrated: false,
    };
  }

  const { snapshot, revision, migrated } = unwrapAndMigrateStoredData(rawResult);
  if (migrated) {
    const nextRevision = revision + 1;
    await saveSnapshotAtomic(snapshot, nextRevision);
    return { snapshot, revision: nextRevision, migrated: true };
  }
  return { snapshot, revision, migrated: false };
}

export async function loadSnapshot(): Promise<TrakrSnapshot> {
  const res = await loadSnapshotWithMeta();
  return res.snapshot;
}

/**
 * Writes the entire versioned snapshot envelope in a single atomic IndexedDB readwrite transaction.
 * Only resolves once `tx.oncomplete` fires (durable persistence confirmation).
 * Never falls back to localStorage.
 */
export async function saveSnapshotAtomic(
  snapshot: TrakrSnapshot,
  revision: number = 0
): Promise<void> {
  const nowMs = Date.now();
  const envelope = wrapSnapshotEnvelope(snapshot, nowMs, revision);
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(envelope, SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Database transaction failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('Database transaction was aborted.'));
    });
  } finally {
    db.close();
  }
}

/**
 * Requests durable persistent storage from the browser (fails gracefully if unsupported).
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return null;
  }
  try {
    const already = navigator.storage.persisted
      ? await navigator.storage.persisted()
      : false;
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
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
 * Delays revoking the object URL so mobile/Safari browsers finish initiating the download.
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
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
