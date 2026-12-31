import { generateId } from '../data/storage';

const DB_NAME = 'trakr_local_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const SYNC_META_KEY = 'cloud_sync_meta_v1';

export interface CloudKnownIds {
  projects: string[];
  milestones: string[];
  tasks: string[];
  inbox_items: string[];
  activity_records: string[];
  preferences: string[];
  metaExists: boolean;
  profileExists: boolean;
}

export interface LocalCloudSyncMeta {
  deviceId: string;
  lastSyncedUid: string | null;
  lastPullAt: number;
  lastSyncedAt: number | null;
  pendingDirty: boolean;
  incompleteSync?: boolean;
  truncatedCollections?: string[];
  knownIds: CloudKnownIds;
}

export function createEmptyKnownIds(): CloudKnownIds {
  return {
    projects: [],
    milestones: [],
    tasks: [],
    inbox_items: [],
    activity_records: [],
    preferences: [],
    metaExists: false,
    profileExists: false,
  };
}

export function createDefaultSyncMeta(): LocalCloudSyncMeta {
  return {
    deviceId: generateId(),
    lastSyncedUid: null,
    lastPullAt: 0,
    lastSyncedAt: null,
    pendingDirty: false,
    incompleteSync: false,
    truncatedCollections: [],
    knownIds: createEmptyKnownIds(),
  };
}

function openSyncDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open local database.'));
  });
}

export async function loadLocalCloudSyncMeta(): Promise<LocalCloudSyncMeta> {
  try {
    const db = await openSyncDb();
    try {
      const raw = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(SYNC_META_KEY);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      if (!raw || typeof raw !== 'object') return createDefaultSyncMeta();
      const obj = raw as Partial<LocalCloudSyncMeta>;
      return {
        deviceId: typeof obj.deviceId === 'string' && obj.deviceId ? obj.deviceId : generateId(),
        lastSyncedUid: typeof obj.lastSyncedUid === 'string' ? obj.lastSyncedUid : null,
        lastPullAt: typeof obj.lastPullAt === 'number' ? obj.lastPullAt : 0,
        lastSyncedAt: typeof obj.lastSyncedAt === 'number' ? obj.lastSyncedAt : null,
        pendingDirty: Boolean(obj.pendingDirty),
        incompleteSync: Boolean(obj.incompleteSync),
        truncatedCollections: Array.isArray(obj.truncatedCollections)
          ? obj.truncatedCollections.filter((c): c is string => typeof c === 'string')
          : [],
        knownIds: {
          projects: Array.isArray(obj.knownIds?.projects) ? obj.knownIds.projects : [],
          milestones: Array.isArray(obj.knownIds?.milestones) ? obj.knownIds.milestones : [],
          tasks: Array.isArray(obj.knownIds?.tasks) ? obj.knownIds.tasks : [],
          inbox_items: Array.isArray(obj.knownIds?.inbox_items) ? obj.knownIds.inbox_items : [],
          activity_records: Array.isArray(obj.knownIds?.activity_records)
            ? obj.knownIds.activity_records
            : [],
          preferences: Array.isArray(obj.knownIds?.preferences) ? obj.knownIds.preferences : [],
          metaExists: Boolean(obj.knownIds?.metaExists),
          profileExists: Boolean(obj.knownIds?.profileExists),
        },
      };
    } finally {
      db.close();
    }
  } catch {
    return createDefaultSyncMeta();
  }
}

export async function saveLocalCloudSyncMeta(meta: LocalCloudSyncMeta): Promise<void> {
  const db = await openSyncDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(meta, SYNC_META_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save sync metadata.'));
    });
  } finally {
    db.close();
  }
}

export async function clearLocalCloudSyncMeta(preserveDeviceId?: string): Promise<LocalCloudSyncMeta> {
  const fresh = createDefaultSyncMeta();
  if (preserveDeviceId) fresh.deviceId = preserveDeviceId;
  await saveLocalCloudSyncMeta(fresh);
  return fresh;
}
