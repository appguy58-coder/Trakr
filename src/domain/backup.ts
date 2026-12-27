import {
  CURRENT_FORMAT_VERSION,
  CURRENT_SCHEMA_VERSION,
  type BackupPayload,
  type TrakrSnapshot,
} from './types';

/**
 * Deterministic SHA-256-free FNV-1a 64-bit hex checksum (works synchronously in Node & browsers,
 * including non-secure contexts and unit tests without crypto.subtle dependencies).
 */
export function computeChecksum(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export function createBackupPayload(snapshot: TrakrSnapshot, nowMs: number = Date.now()): BackupPayload {
  const serializedTables = JSON.stringify(snapshot);
  return {
    format_version: CURRENT_FORMAT_VERSION,
    schema_version: CURRENT_SCHEMA_VERSION,
    exported_at: nowMs,
    checksum: computeChecksum(serializedTables),
    tables: snapshot,
  };
}

export type BackupValidationResult =
  | { ok: true; payload: BackupPayload }
  | { ok: false; error: string };

const REQUIRED_TABLES: (keyof TrakrSnapshot)[] = [
  'projects',
  'milestones',
  'tasks',
  'inbox_items',
  'activity_records',
  'preferences',
];

export function validateBackupJson(rawJson: string): BackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Backup file format is invalid.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (typeof obj.format_version !== 'number' || typeof obj.schema_version !== 'number') {
    return { ok: false, error: 'Backup is missing version information.' };
  }
  if (obj.schema_version > CURRENT_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `This backup uses schema version ${obj.schema_version}, which is newer than this app supports (${CURRENT_SCHEMA_VERSION}).`,
    };
  }
  if (obj.schema_version < 1 || obj.format_version < 1) {
    return { ok: false, error: 'Backup version number is invalid.' };
  }
  if (typeof obj.checksum !== 'string' || !obj.checksum) {
    return { ok: false, error: 'Backup is missing its integrity checksum.' };
  }
  if (!obj.tables || typeof obj.tables !== 'object') {
    return { ok: false, error: 'Backup is missing data tables.' };
  }

  const tables = obj.tables as Record<string, unknown>;
  for (const key of REQUIRED_TABLES) {
    if (!Array.isArray(tables[key])) {
      return { ok: false, error: `Backup is missing table "${key}".` };
    }
  }

  const expectedChecksum = computeChecksum(JSON.stringify(obj.tables));
  if (expectedChecksum !== obj.checksum) {
    return { ok: false, error: 'Backup checksum mismatch. The file may be corrupted or edited.' };
  }

  // Basic entity integrity checks
  const projectIds = new Set<string>();
  let mainCount = 0;
  let secondaryCount = 0;
  for (const p of tables.projects as Array<Record<string, unknown>>) {
    if (typeof p.id !== 'string' || typeof p.name !== 'string' || typeof p.desired_outcome !== 'string') {
      return { ok: false, error: 'Backup contains an invalid project record.' };
    }
    if (projectIds.has(p.id)) {
      return { ok: false, error: 'Backup contains duplicate project IDs.' };
    }
    projectIds.add(p.id);
    if (p.attention_role === 'main') mainCount++;
    if (p.attention_role === 'secondary') secondaryCount++;
    if (p.status !== 'active' && p.attention_role !== 'none') {
      return { ok: false, error: `Backup project "${p.name}" has an attention role while ${String(p.status)}.` };
    }
  }
  if (mainCount > 1 || secondaryCount > 2) {
    return { ok: false, error: 'Backup violates Main (max 1) or Secondary (max 2) portfolio limits.' };
  }

  return {
    ok: true,
    payload: obj as unknown as BackupPayload,
  };
}
