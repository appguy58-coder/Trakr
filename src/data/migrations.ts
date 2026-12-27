import {
  CURRENT_SCHEMA_VERSION,
  type TrakrSnapshot,
} from '../domain/types';

export interface StoredEnvelope {
  schema_version: number;
  updated_at: number;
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

function isArray(v: unknown): v is unknown[] {
  return Array.isArray(v);
}

/**
 * Pure, non-destructive forward migration runner.
 * Guarantees no table or record is ever dropped or destructively reset.
 * Throws if asked to open a future schema version newer than CURRENT_SCHEMA_VERSION.
 */
export function migrateSnapshot(
  raw: unknown,
  fromVersion: number = 0
): { schema_version: number; snapshot: TrakrSnapshot; migrated: boolean } {
  if (fromVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Local data uses schema version ${fromVersion}, which is newer than this app supports (${CURRENT_SCHEMA_VERSION}).`
    );
  }

  let version = fromVersion;
  let obj: Record<string, unknown> =
    raw && typeof raw === 'object' ? { ...(raw as Record<string, unknown>) } : {};
  let migrated = false;

  // v0 -> v1: normalize missing optional fields/tables safely without losing data
  if (version < 1) {
    const projects = isArray(obj.projects)
      ? obj.projects.map((p) => {
          const item = (p ?? {}) as Record<string, unknown>;
          return {
            ...item,
            description: item.description ?? null,
            start_date: item.start_date ?? null,
            deadline: item.deadline ?? null,
            next_action_task_id: item.next_action_task_id ?? null,
            notes: item.notes ?? null,
            completed_at: item.completed_at ?? null,
            archived_at: item.archived_at ?? null,
          };
        })
      : [];

    const milestones = isArray(obj.milestones)
      ? obj.milestones.map((m) => {
          const item = (m ?? {}) as Record<string, unknown>;
          return {
            ...item,
            description: item.description ?? null,
            completion_criteria: item.completion_criteria ?? null,
            target_date: item.target_date ?? null,
            sort_order: typeof item.sort_order === 'number' ? item.sort_order : 0,
            completed_at: item.completed_at ?? null,
            deleted_at: item.deleted_at ?? null,
          };
        })
      : [];

    const tasks = isArray(obj.tasks)
      ? obj.tasks.map((t) => {
          const item = (t ?? {}) as Record<string, unknown>;
          return {
            ...item,
            milestone_id: item.milestone_id ?? null,
            description: item.description ?? null,
            sort_order: typeof item.sort_order === 'number' ? item.sort_order : 0,
            scheduled_at: item.scheduled_at ?? null,
            due_at: item.due_at ?? null,
            notes: item.notes ?? null,
            completed_at: item.completed_at ?? null,
            deleted_at: item.deleted_at ?? null,
          };
        })
      : [];

    const inbox_items = isArray(obj.inbox_items)
      ? obj.inbox_items.map((i) => {
          const item = (i ?? {}) as Record<string, unknown>;
          return {
            ...item,
            project_id: item.project_id ?? null,
            remind_at: item.remind_at ?? null,
            notification_enabled: Boolean(item.notification_enabled),
            notification_state: item.notification_state ?? 'none',
            converted_entity_type: item.converted_entity_type ?? null,
            converted_entity_id: item.converted_entity_id ?? null,
            deleted_at: item.deleted_at ?? null,
          };
        })
      : [];

    const activity_records = isArray(obj.activity_records) ? obj.activity_records : [];
    const preferences = isArray(obj.preferences) ? obj.preferences : [];

    obj = {
      projects,
      milestones,
      tasks,
      inbox_items,
      activity_records,
      preferences,
    };
    version = 1;
    migrated = true;
  }

  return {
    schema_version: version,
    snapshot: obj as unknown as TrakrSnapshot,
    migrated,
  };
}

/**
 * Unwraps either a versioned StoredEnvelope or a legacy raw TrakrSnapshot.
 */
export function unwrapAndMigrateStoredData(stored: unknown): {
  snapshot: TrakrSnapshot;
  schema_version: number;
  migrated: boolean;
} {
  if (!stored || typeof stored !== 'object') {
    return {
      snapshot: createEmptySnapshot(),
      schema_version: CURRENT_SCHEMA_VERSION,
      migrated: false,
    };
  }
  const rec = stored as Record<string, unknown>;
  if (typeof rec.schema_version === 'number' && rec.snapshot && typeof rec.snapshot === 'object') {
    const res = migrateSnapshot(rec.snapshot, rec.schema_version);
    return res;
  }
  // Legacy unwrapped v0 snapshot
  return migrateSnapshot(rec, 0);
}

export function wrapSnapshotEnvelope(
  snapshot: TrakrSnapshot,
  nowMs: number = Date.now()
): StoredEnvelope {
  return {
    schema_version: CURRENT_SCHEMA_VERSION,
    updated_at: nowMs,
    snapshot,
  };
}
