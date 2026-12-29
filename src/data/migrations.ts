import {
  AttentionRole,
  CURRENT_SCHEMA_VERSION,
  ProjectStatus,
  type TrakrSnapshot,
} from '../domain/types';
import { validateSnapshotIntegrity } from '../domain/backup';

export class StoredDataCorruptError extends Error {
  readonly rawData: unknown;

  constructor(message: string, rawData: unknown) {
    super(message);
    this.name = 'StoredDataCorruptError';
    this.rawData = rawData;
  }
}

export interface StoredEnvelope {
  schema_version: number;
  updated_at: number;
  revision?: number;
  snapshot: TrakrSnapshot;
}

export function createEmptySnapshot(): TrakrSnapshot {
  return {
    projects: [],
    milestones: [],
    tasks: [],
    inbox_items: [],
    activity_records: [],
    preferences: [],
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function expectOptionalArray(
  obj: Record<string, unknown>,
  key: keyof TrakrSnapshot,
  allowMissing: boolean
): unknown[] {
  const val = obj[key];
  if (val === undefined) {
    if (allowMissing) return [];
    throw new Error(`Stored data is missing required table "${key}".`);
  }
  if (!Array.isArray(val)) {
    throw new Error(`Stored table "${key}" is corrupted (expected an array).`);
  }
  return val;
}

function assignDeterministicSecondarySlots(projects: Record<string, unknown>[]): Record<string, unknown>[] {
  const secondaryIndices = projects
    .map((p, idx) => ({ p, idx }))
    .filter(({ p }) => p.status === ProjectStatus.Active && p.attention_role === AttentionRole.Secondary)
    .sort((a, b) => {
      const ca = typeof a.p.created_at === 'number' ? a.p.created_at : 0;
      const cb = typeof b.p.created_at === 'number' ? b.p.created_at : 0;
      if (ca !== cb) return ca - cb;
      return String(a.p.id ?? '').localeCompare(String(b.p.id ?? ''));
    });

  const assigned = new Map<number, 1 | 2>();
  const usedSlots = new Set<1 | 2>();

  // Preserve valid unique slots first
  for (const { p, idx } of secondaryIndices) {
    if ((p.attention_slot === 1 || p.attention_slot === 2) && !usedSlots.has(p.attention_slot)) {
      assigned.set(idx, p.attention_slot);
      usedSlots.add(p.attention_slot);
    }
  }

  // Assign remaining secondary projects lowest available slot (1 or 2)
  for (const { idx } of secondaryIndices) {
    if (assigned.has(idx)) continue;
    const slot: 1 | 2 = usedSlots.has(1) ? 2 : 1;
    assigned.set(idx, slot);
    usedSlots.add(slot);
  }

  return projects.map((p, idx) => ({
    ...p,
    attention_slot: assigned.get(idx) ?? null,
  }));
}

/**
 * Pure, non-destructive forward migration runner.
 * Guarantees no table or record is ever silently dropped or replaced with empty defaults on corruption.
 * Throws if asked to open corrupt structures or a schema version newer than CURRENT_SCHEMA_VERSION.
 */
export function migrateSnapshot(
  raw: unknown,
  fromVersion: number = 0
): { schema_version: number; snapshot: TrakrSnapshot; migrated: boolean } {
  if (!Number.isInteger(fromVersion) || fromVersion < 0) {
    throw new Error(`Invalid local schema version: ${String(fromVersion)}.`);
  }
  if (fromVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Local data uses schema version ${fromVersion}, which is newer than this app supports (${CURRENT_SCHEMA_VERSION}).`
    );
  }
  if (!isPlainObject(raw)) {
    throw new Error('Stored data format is corrupted (expected an object).');
  }

  let version = fromVersion;
  let obj: Record<string, unknown> = { ...raw };
  let migrated = false;

  // v0 -> v1: normalize missing optional fields/tables safely without losing data
  if (version < 1) {
    const rawProjects = expectOptionalArray(obj, 'projects', true);
    const rawMilestones = expectOptionalArray(obj, 'milestones', true);
    const rawTasks = expectOptionalArray(obj, 'tasks', true);
    const rawInbox = expectOptionalArray(obj, 'inbox_items', true);
    const rawActivity = expectOptionalArray(obj, 'activity_records', true);
    const rawPrefs = expectOptionalArray(obj, 'preferences', true);

    const projects = rawProjects.map((p, i) => {
      if (!isPlainObject(p)) throw new Error(`Stored project at index ${i} is corrupted.`);
      return {
        ...p,
        description: p.description ?? null,
        start_date: p.start_date ?? null,
        deadline: p.deadline ?? null,
        next_action_task_id: p.next_action_task_id ?? null,
        notes: p.notes ?? null,
        completed_at: p.completed_at ?? null,
        archived_at: p.archived_at ?? null,
      };
    });

    const milestones = rawMilestones.map((m, i) => {
      if (!isPlainObject(m)) throw new Error(`Stored milestone at index ${i} is corrupted.`);
      return {
        ...m,
        description: m.description ?? null,
        completion_criteria: m.completion_criteria ?? null,
        start_date: m.start_date ?? null,
        target_date: m.target_date ?? null,
        sort_order: typeof m.sort_order === 'number' ? m.sort_order : 0,
        completed_at: m.completed_at ?? null,
        deleted_at: m.deleted_at ?? null,
      };
    });

    const tasks = rawTasks.map((t, i) => {
      if (!isPlainObject(t)) throw new Error(`Stored task at index ${i} is corrupted.`);
      return {
        ...t,
        milestone_id: t.milestone_id ?? null,
        description: t.description ?? null,
        sort_order: typeof t.sort_order === 'number' ? t.sort_order : 0,
        scheduled_at: t.scheduled_at ?? null,
        due_at: t.due_at ?? null,
        notes: t.notes ?? null,
        completed_at: t.completed_at ?? null,
        deleted_at: t.deleted_at ?? null,
      };
    });

    const inbox_items = rawInbox.map((item, i) => {
      if (!isPlainObject(item)) throw new Error(`Stored inbox item at index ${i} is corrupted.`);
      return {
        ...item,
        project_id: item.project_id ?? null,
        remind_at: item.remind_at ?? null,
        converted_entity_type: item.converted_entity_type ?? null,
        converted_entity_id: item.converted_entity_id ?? null,
        deleted_at: item.deleted_at ?? null,
      };
    });

    obj = {
      ...obj,
      projects,
      milestones,
      tasks,
      inbox_items,
      activity_records: rawActivity,
      preferences: rawPrefs,
    };
    version = 1;
    migrated = true;
  }

  // v1 -> v2: assign stable Secondary attention_slot (1 = violet, 2 = lime)
  // and remove web-only notification fields from inbox_items while keeping remind_at intact.
  if (version < 2) {
    const rawProjects = expectOptionalArray(obj, 'projects', false);
    const rawMilestones = expectOptionalArray(obj, 'milestones', false);
    const rawTasks = expectOptionalArray(obj, 'tasks', false);
    const rawInbox = expectOptionalArray(obj, 'inbox_items', false);
    const rawActivity = expectOptionalArray(obj, 'activity_records', false);
    const rawPrefs = expectOptionalArray(obj, 'preferences', false);

    const validatedProjects = rawProjects.map((p, i) => {
      if (!isPlainObject(p)) throw new Error(`Stored project at index ${i} is corrupted.`);
      return p;
    });
    const projects = assignDeterministicSecondarySlots(validatedProjects);

    const inbox_items = rawInbox.map((item, i) => {
      if (!isPlainObject(item)) throw new Error(`Stored inbox item at index ${i} is corrupted.`);
      const copy = { ...item };
      delete copy.notification_enabled;
      delete copy.notification_state;
      return {
        ...copy,
        project_id: copy.project_id ?? null,
        remind_at: copy.remind_at ?? null,
        converted_entity_type: copy.converted_entity_type ?? null,
        converted_entity_id: copy.converted_entity_id ?? null,
        deleted_at: copy.deleted_at ?? null,
      };
    });

    obj = {
      ...obj,
      projects,
      milestones: rawMilestones,
      tasks: rawTasks,
      inbox_items,
      activity_records: rawActivity,
      preferences: rawPrefs,
    };
    version = 2;
    migrated = true;
  }

  // Always verify required table shapes and full record/FK/invariant integrity even at CURRENT_SCHEMA_VERSION
  expectOptionalArray(obj, 'projects', false);
  expectOptionalArray(obj, 'milestones', false);
  expectOptionalArray(obj, 'tasks', false);
  expectOptionalArray(obj, 'inbox_items', false);
  expectOptionalArray(obj, 'activity_records', false);
  expectOptionalArray(obj, 'preferences', false);

  const validation = validateSnapshotIntegrity(obj, 'Stored data');
  if (!validation.ok) {
    throw new StoredDataCorruptError(validation.error, raw);
  }

  return {
    schema_version: version,
    snapshot: validation.snapshot,
    migrated,
  };
}

/**
 * Unwraps either a versioned StoredEnvelope or a legacy raw TrakrSnapshot.
 * Throws StoredDataCorruptError on corrupt structures, invalid records, or invalid revision metadata
 * so raw stored data can be preserved for user recovery/export.
 */
export function unwrapAndMigrateStoredData(stored: unknown): {
  snapshot: TrakrSnapshot;
  schema_version: number;
  revision: number;
  updated_at: number;
  migrated: boolean;
} {
  if (!isPlainObject(stored)) {
    throw new StoredDataCorruptError(
      'Stored database record is corrupted. Export recovery or clear storage only after review.',
      stored
    );
  }
  if ('schema_version' in stored) {
    if (typeof stored.schema_version !== 'number' || !isPlainObject(stored.snapshot)) {
      throw new StoredDataCorruptError('Stored snapshot envelope is corrupted.', stored);
    }
    let revision = 0;
    if ('revision' in stored && stored.revision !== undefined) {
      if (
        typeof stored.revision !== 'number' ||
        !Number.isInteger(stored.revision) ||
        stored.revision < 0
      ) {
        throw new StoredDataCorruptError(
          `Stored snapshot revision metadata is invalid (${String(stored.revision)}).`,
          stored
        );
      }
      revision = stored.revision;
    }
    if (
      'updated_at' in stored &&
      stored.updated_at !== undefined &&
      (typeof stored.updated_at !== 'number' ||
        !Number.isFinite(stored.updated_at) ||
        stored.updated_at < 0)
    ) {
      throw new StoredDataCorruptError('Stored snapshot timestamp metadata is invalid.', stored);
    }
    let res;
    try {
      res = migrateSnapshot(stored.snapshot, stored.schema_version);
    } catch (err) {
      if (err instanceof StoredDataCorruptError) {
        throw new StoredDataCorruptError(err.message, stored);
      }
      throw new StoredDataCorruptError(
        err instanceof Error ? err.message : 'Stored snapshot failed validation.',
        stored
      );
    }
    return {
      ...res,
      revision,
      updated_at: typeof stored.updated_at === 'number' ? stored.updated_at : 0,
    };
  }
  // Legacy unwrapped v0 snapshot
  try {
    const res = migrateSnapshot(stored, 0);
    return { ...res, revision: 0, updated_at: 0 };
  } catch (err) {
    if (err instanceof StoredDataCorruptError) {
      throw new StoredDataCorruptError(err.message, stored);
    }
    throw new StoredDataCorruptError(
      err instanceof Error ? err.message : 'Stored legacy snapshot failed validation.',
      stored
    );
  }
}

export function wrapSnapshotEnvelope(
  snapshot: TrakrSnapshot,
  nowMs: number = Date.now(),
  revision: number = 0
): StoredEnvelope {
  return {
    schema_version: CURRENT_SCHEMA_VERSION,
    updated_at: nowMs,
    revision,
    snapshot,
  };
}
