import type { TrakrSnapshot } from '../domain/types';
import { computeChecksum } from '../domain/backup';
import {
  StoredDataCorruptError,
  createEmptySnapshot,
  unwrapAndMigrateStoredData,
  wrapSnapshotEnvelope,
} from './migrations';

export { StoredDataCorruptError, createEmptySnapshot };

const DB_NAME = 'trakr_local_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const SNAPSHOT_KEY = 'snapshot_v1';
export const SYNC_CHANNEL_NAME = 'trakr_sync_v1';

/**
 * Historical localStorage keys that older Trakr builds could have written as a fallback.
 * Never written to by current builds; scanned read-only on startup for safe recovery.
 */
export const LEGACY_FALLBACK_KEYS = [
  'trakr_snapshot_v1',
  'trakr_local_fallback_v1',
  'trakr_fallback_v1',
  'snapshot_v1',
] as const;

export class RevisionConflictError extends Error {
  readonly expectedRevision: number;
  readonly actualRevision: number;
  readonly storedSnapshot: TrakrSnapshot | null;
  readonly storedEnvelope: unknown;

  constructor(
    expectedRevision: number,
    actualRevision: number,
    storedSnapshot: TrakrSnapshot | null,
    storedEnvelope: unknown
  ) {
    super(
      `Another tab saved newer changes (expected revision ${expectedRevision}, found ${actualRevision}). Your change was not saved so newer data is protected.`
    );
    this.name = 'RevisionConflictError';
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
    this.storedSnapshot = storedSnapshot;
    this.storedEnvelope = storedEnvelope;
  }
}

export function isRevisionConflictError(err: unknown): err is RevisionConflictError {
  return (
    err instanceof RevisionConflictError ||
    (Boolean(err) && typeof err === 'object' && (err as { name?: unknown }).name === 'RevisionConflictError')
  );
}

export interface LoadedSnapshotMeta {
  snapshot: TrakrSnapshot;
  revision: number;
  updated_at: number;
  hasRecord: boolean;
  migrated: boolean;
}

export interface SyncMessage {
  type: 'snapshot_updated';
  revision: number;
  updated_at: number;
  tabId: string;
}

export type LegacyFallbackEntry =
  | { status: 'none' }
  | {
      status: 'valid';
      key: string;
      rawString: string;
      snapshot: TrakrSnapshot;
      updated_at: number;
      revision: number;
      schema_version: number;
    }
  | {
      status: 'corrupt';
      key: string;
      rawString: string;
      error: string;
    };

export type LegacyComparisonResult =
  | 'use_primary'
  | 'offer_recovery_empty_primary'
  | 'offer_recovery_newer_fallback'
  | 'report_corrupt_fallback';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(
        new Error(
          'IndexedDB is unavailable in this browser. Trakr requires IndexedDB to store your data safely.'
        )
      );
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
      reject(
        new Error(
          'Local database upgrade is blocked by another open tab. Close other Trakr tabs and retry.'
        )
      );
  });
}

function readRawRecord(): Promise<unknown> {
  return openDb().then(async (db) => {
    try {
      return await new Promise<unknown>((resolve, reject) => {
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
  });
}

/**
 * Loads the persisted snapshot from IndexedDB (running non-destructive forward migrations if needed).
 * Never falls back to localStorage and never silently returns empty data when IndexedDB fails or data is corrupt.
 */
export async function loadSnapshotWithMeta(): Promise<LoadedSnapshotMeta> {
  const rawResult = await readRawRecord();

  if (rawResult === undefined || rawResult === null) {
    return {
      snapshot: createEmptySnapshot(),
      revision: 0,
      updated_at: 0,
      hasRecord: false,
      migrated: false,
    };
  }

  const { snapshot, revision, updated_at, migrated } = unwrapAndMigrateStoredData(rawResult);
  if (migrated) {
    const nextRevision = revision + 1;
    try {
      await saveSnapshotAtomic(snapshot, nextRevision, revision);
      return {
        snapshot,
        revision: nextRevision,
        updated_at: Date.now(),
        hasRecord: true,
        migrated: true,
      };
    } catch (err) {
      if (isRevisionConflictError(err)) {
        // Another tab updated IndexedDB while we were migrating; re-read once instead of overwriting
        const freshRaw = await readRawRecord();
        if (freshRaw !== undefined && freshRaw !== null) {
          const fresh = unwrapAndMigrateStoredData(freshRaw);
          return {
            snapshot: fresh.snapshot,
            revision: fresh.revision,
            updated_at: fresh.updated_at,
            hasRecord: true,
            migrated: fresh.migrated,
          };
        }
      }
      throw err;
    }
  }
  return { snapshot, revision, updated_at, hasRecord: true, migrated: false };
}

export async function loadSnapshot(): Promise<TrakrSnapshot> {
  const res = await loadSnapshotWithMeta();
  return res.snapshot;
}

/**
 * Writes the entire versioned snapshot envelope in a single atomic IndexedDB readwrite transaction.
 * When `expectedRevision` is provided, verifies the stored revision matches inside the same transaction
 * before putting (compare-and-swap). Rejects with `RevisionConflictError` without writing on mismatch,
 * or `StoredDataCorruptError` if the existing record cannot be validated safely.
 * Only resolves once `tx.oncomplete` fires (durable persistence confirmation).
 * Never falls back to localStorage.
 */
export async function saveSnapshotAtomic(
  snapshot: TrakrSnapshot,
  revision: number = 0,
  expectedRevision?: number
): Promise<void> {
  const nowMs = Date.now();
  const envelope = wrapSnapshotEnvelope(snapshot, nowMs, revision);
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      let guardError: Error | null = null;
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(guardError ?? tx.error ?? new Error('Database transaction failed.'));
      tx.onabort = () =>
        reject(guardError ?? tx.error ?? new Error('Database transaction was aborted.'));

      if (expectedRevision === undefined) {
        store.put(envelope, SNAPSHOT_KEY);
        return;
      }

      const getReq = store.get(SNAPSHOT_KEY);
      getReq.onerror = () => {
        guardError = getReq.error ?? new Error('Failed to verify local revision before saving.');
        try {
          tx.abort();
        } catch {
          // Already aborting
        }
      };
      getReq.onsuccess = () => {
        const existing = getReq.result;
        let actualRevision = 0;
        let existingSnapshot: TrakrSnapshot | null = null;

        if (existing !== undefined && existing !== null) {
          try {
            const parsed = unwrapAndMigrateStoredData(existing);
            actualRevision = parsed.revision;
            existingSnapshot = parsed.snapshot;
          } catch (err) {
            guardError =
              err instanceof Error
                ? err
                : new StoredDataCorruptError('Existing stored data could not be validated.', existing);
            try {
              tx.abort();
            } catch {
              // Already aborting
            }
            return;
          }
        }

        if (actualRevision !== expectedRevision) {
          guardError = new RevisionConflictError(
            expectedRevision,
            actualRevision,
            existingSnapshot,
            existing
          );
          try {
            tx.abort();
          } catch {
            // Already aborting
          }
          return;
        }

        store.put(envelope, SNAPSHOT_KEY);
      };
    });
  } finally {
    db.close();
  }
}

export function countSubstantiveRecords(snapshot: TrakrSnapshot): number {
  return (
    snapshot.projects.length +
    snapshot.milestones.length +
    snapshot.tasks.length +
    snapshot.inbox_items.length +
    snapshot.activity_records.length
  );
}

/**
 * Safely serializes arbitrary corrupt IndexedDB values for raw user recovery export.
 * Never throws on circular structures, BigInts, or non-JSON values.
 */
export function formatRawCorruptExport(rawData: unknown): string {
  const seen = new WeakSet<object>();
  const payload = {
    exported_at: new Date().toISOString(),
    note: 'Raw unparsed Trakr local database record preserved for recovery.',
    raw: rawData,
  };
  try {
    return JSON.stringify(
      payload,
      (_key, value: unknown) => {
        if (typeof value === 'bigint') return value.toString();
        if (value && typeof value === 'object') {
          if (seen.has(value)) return '[Circular]';
          seen.add(value);
        }
        return value;
      },
      2
    );
  } catch {
    return JSON.stringify(
      {
        exported_at: new Date().toISOString(),
        note: 'Raw Trakr local database record could not be JSON-serialized directly.',
        raw_string: String(rawData),
      },
      null,
      2
    );
  }
}

/**
 * Reads any legacy localStorage fallback record without modifying or deleting it.
 * Never writes to localStorage.
 */
export function readLegacyFallback(
  storage: Pick<Storage, 'getItem'> | null | undefined = typeof localStorage !== 'undefined'
    ? localStorage
    : null
): LegacyFallbackEntry {
  if (!storage) return { status: 'none' };

  for (const key of LEGACY_FALLBACK_KEYS) {
    let rawString: string | null = null;
    try {
      rawString = storage.getItem(key);
    } catch {
      return { status: 'none' };
    }
    if (rawString === null || rawString.trim() === '') continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawString);
    } catch {
      return {
        status: 'corrupt',
        key,
        rawString,
        error: `Legacy localStorage entry "${key}" contains invalid JSON.`,
      };
    }

    try {
      const migrated = unwrapAndMigrateStoredData(parsed);
      return {
        status: 'valid',
        key,
        rawString,
        snapshot: migrated.snapshot,
        updated_at: migrated.updated_at,
        revision: migrated.revision,
        schema_version: migrated.schema_version,
      };
    } catch (err) {
      return {
        status: 'corrupt',
        key,
        rawString,
        error:
          err instanceof Error
            ? err.message
            : `Legacy localStorage entry "${key}" failed validation.`,
      };
    }
  }

  return { status: 'none' };
}

/**
 * Pure comparison deciding whether startup should surface legacy localStorage recovery UI.
 */
export function compareLegacyWithPrimary(
  primary: Pick<LoadedSnapshotMeta, 'hasRecord' | 'snapshot' | 'updated_at' | 'revision'>,
  legacy: LegacyFallbackEntry
): LegacyComparisonResult {
  if (legacy.status === 'none') return 'use_primary';
  if (legacy.status === 'corrupt') return 'report_corrupt_fallback';

  const primaryCount = countSubstantiveRecords(primary.snapshot);
  const legacyCount = countSubstantiveRecords(legacy.snapshot);

  if ((!primary.hasRecord || primaryCount === 0) && legacyCount > 0) {
    return 'offer_recovery_empty_primary';
  }
  if (legacy.updated_at > 0 && legacy.updated_at > primary.updated_at) {
    return 'offer_recovery_newer_fallback';
  }
  if (legacy.updated_at === primary.updated_at && legacy.revision > primary.revision) {
    return 'offer_recovery_newer_fallback';
  }
  return 'use_primary';
}

function snapshotChecksum(snapshot: TrakrSnapshot): string {
  return computeChecksum(JSON.stringify(snapshot));
}

export interface ImportLegacyDeps {
  save?: (snapshot: TrakrSnapshot, revision: number, expectedRevision?: number) => Promise<void>;
  load?: () => Promise<LoadedSnapshotMeta>;
  storage?: Pick<Storage, 'removeItem'> | null;
}

/**
 * Imports a validated legacy localStorage snapshot into IndexedDB atomically, reads it back to verify
 * durable persistence, and ONLY removes the legacy localStorage key after verification succeeds.
 */
export async function importLegacyFallbackToIndexedDb(
  entry: Extract<LegacyFallbackEntry, { status: 'valid' }>,
  expectedRevision: number,
  deps: ImportLegacyDeps = {}
): Promise<LoadedSnapshotMeta> {
  const save = deps.save ?? saveSnapshotAtomic;
  const load = deps.load ?? loadSnapshotWithMeta;
  const storage =
    deps.storage !== undefined
      ? deps.storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;

  const nextRevision = expectedRevision + 1;
  await save(entry.snapshot, nextRevision, expectedRevision);

  const verified = await load();
  const expectedChecksum = snapshotChecksum(entry.snapshot);
  const actualChecksum = snapshotChecksum(verified.snapshot);

  if (!verified.hasRecord || verified.revision < nextRevision || expectedChecksum !== actualChecksum) {
    throw new Error(
      'Legacy data could not be verified after saving to IndexedDB. The original fallback record has been kept untouched.'
    );
  }

  try {
    storage?.removeItem(entry.key);
  } catch {
    // Removal failure is non-fatal since IndexedDB copy is verified; user keeps the backup key.
  }

  return verified;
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
