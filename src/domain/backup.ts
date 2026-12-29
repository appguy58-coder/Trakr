import {
  AttentionRole,
  CURRENT_FORMAT_VERSION,
  CURRENT_SCHEMA_VERSION,
  InboxItemType,
  InboxProcessingStatus,
  MilestoneStatus,
  Priority,
  ProjectStatus,
  TaskStatus,
  type BackupPayload,
  type TrakrSnapshot,
} from './types';
import { isValidDateOnly } from './rules';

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

const VALID_PROJECT_STATUSES = new Set<string>(Object.values(ProjectStatus));
const VALID_ATTENTION_ROLES = new Set<string>(Object.values(AttentionRole));
const VALID_PRIORITIES = new Set<string>(Object.values(Priority));
const VALID_MILESTONE_STATUSES = new Set<string>(Object.values(MilestoneStatus));
const VALID_TASK_STATUSES = new Set<string>(Object.values(TaskStatus));
const VALID_INBOX_TYPES = new Set<string>(Object.values(InboxItemType));
const VALID_INBOX_STATUSES = new Set<string>(Object.values(InboxProcessingStatus));
const VALID_CONVERTED_TYPES = new Set<string>(['task', 'project']);
const VALID_ACTIVITY_ENTITY_TYPES = new Set<string>([
  'project',
  'milestone',
  'task',
  'inbox_item',
  'preference',
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isFiniteTimestamp(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function isNullableTimestamp(v: unknown): boolean {
  return v === null || v === undefined || isFiniteTimestamp(v);
}

function isNullableString(v: unknown): boolean {
  return v === null || v === undefined || typeof v === 'string';
}

function isNullableDateOnly(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  return typeof v === 'string' && isValidDateOnly(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

export type SnapshotValidationResult =
  | { ok: true; snapshot: TrakrSnapshot }
  | { ok: false; error: string };

/**
 * Shared full integrity validator for both imported backup files and snapshots loaded from IndexedDB.
 * Checks required tables, field types, enum values, dates, timestamps, duplicate IDs, portfolio limits,
 * foreign-key relationships, next-action eligibility, and Inbox conversion links.
 */
export function validateSnapshotIntegrity(
  rawTables: unknown,
  label: string = 'Backup'
): SnapshotValidationResult {
  if (!isPlainObject(rawTables)) {
    return { ok: false, error: `${label} is missing data tables.` };
  }

  const tables = rawTables;
  for (const key of REQUIRED_TABLES) {
    if (!Array.isArray(tables[key])) {
      return { ok: false, error: `${label} is missing table "${key}".` };
    }
  }

  // Validate projects
  const projects = tables.projects as unknown[];
  const projectMap = new Map<string, Record<string, unknown>>();
  let mainCount = 0;
  let secondaryCount = 0;
  const usedSecondarySlots = new Set<number>();

  for (let i = 0; i < projects.length; i++) {
    const p = projects[i];
    if (!isPlainObject(p)) {
      return { ok: false, error: `${label} contains an invalid project record at index ${i}.` };
    }
    if (!isNonEmptyString(p.id) || !isNonEmptyString(p.name) || !isNonEmptyString(p.desired_outcome)) {
      return { ok: false, error: `${label} contains a project with missing required text at index ${i}.` };
    }
    if (projectMap.has(p.id)) {
      return { ok: false, error: `${label} contains duplicate project IDs.` };
    }
    if (
      !VALID_PRIORITY(p.priority) ||
      !VALID_PROJECT_STATUSES.has(String(p.status)) ||
      !VALID_ATTENTION_ROLES.has(String(p.attention_role))
    ) {
      return { ok: false, error: `${label} project "${p.name}" has an invalid status, priority, or role.` };
    }
    if (
      !isNullableString(p.description) ||
      !isNullableString(p.notes) ||
      !isNullableString(p.next_action_task_id)
    ) {
      return { ok: false, error: `${label} project "${p.name}" has invalid text fields.` };
    }
    if (!isNullableDateOnly(p.start_date) || !isNullableDateOnly(p.deadline)) {
      return { ok: false, error: `${label} project "${p.name}" contains an invalid date.` };
    }
    if (
      !isFiniteTimestamp(p.created_at) ||
      !isFiniteTimestamp(p.updated_at) ||
      !isNullableTimestamp(p.completed_at) ||
      !isNullableTimestamp(p.archived_at)
    ) {
      return { ok: false, error: `${label} project "${p.name}" contains an invalid timestamp.` };
    }
    if (p.attention_role === AttentionRole.Main) mainCount++;
    if (p.attention_role === AttentionRole.Secondary) {
      secondaryCount++;
      if (p.attention_slot !== undefined && p.attention_slot !== null) {
        if (p.attention_slot !== 1 && p.attention_slot !== 2) {
          return { ok: false, error: `${label} project "${p.name}" has an invalid Secondary slot.` };
        }
        if (usedSecondarySlots.has(p.attention_slot)) {
          return { ok: false, error: `${label} has two Secondary projects assigned to the same Home slot.` };
        }
        usedSecondarySlots.add(p.attention_slot);
      }
    } else if (p.attention_slot !== undefined && p.attention_slot !== null) {
      return { ok: false, error: `${label} project "${p.name}" has a Secondary slot without Secondary role.` };
    }
    if (p.status !== ProjectStatus.Active && p.attention_role !== AttentionRole.None) {
      return { ok: false, error: `${label} project "${p.name}" has an attention role while ${String(p.status)}.` };
    }
    projectMap.set(p.id, p);
  }
  if (mainCount > 1 || secondaryCount > 2) {
    return { ok: false, error: `${label} violates Main (max 1) or Secondary (max 2) portfolio limits.` };
  }

  // Validate milestones
  const milestones = tables.milestones as unknown[];
  const milestoneMap = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < milestones.length; i++) {
    const m = milestones[i];
    if (!isPlainObject(m)) {
      return { ok: false, error: `${label} contains an invalid milestone record at index ${i}.` };
    }
    if (!isNonEmptyString(m.id) || !isNonEmptyString(m.project_id) || !isNonEmptyString(m.name)) {
      return { ok: false, error: `${label} contains a milestone with missing required fields at index ${i}.` };
    }
    if (milestoneMap.has(m.id)) {
      return { ok: false, error: `${label} contains duplicate milestone IDs.` };
    }
    if (!projectMap.has(m.project_id)) {
      return { ok: false, error: `${label} milestone "${m.name}" references a missing project.` };
    }
    if (!VALID_MILESTONE_STATUSES.has(String(m.status))) {
      return { ok: false, error: `${label} milestone "${m.name}" has an invalid status.` };
    }
    if (
      !isNullableString(m.description) ||
      !isNullableString(m.completion_criteria) ||
      !isNullableDateOnly(m.start_date) ||
      !isNullableDateOnly(m.target_date)
    ) {
      return { ok: false, error: `${label} milestone "${m.name}" has invalid fields.` };
    }
    if (typeof m.sort_order !== 'number' || !Number.isFinite(m.sort_order)) {
      return { ok: false, error: `${label} milestone "${m.name}" has an invalid sort order.` };
    }
    if (
      !isFiniteTimestamp(m.created_at) ||
      !isFiniteTimestamp(m.updated_at) ||
      !isNullableTimestamp(m.completed_at) ||
      !isNullableTimestamp(m.deleted_at)
    ) {
      return { ok: false, error: `${label} milestone "${m.name}" has an invalid timestamp.` };
    }
    milestoneMap.set(m.id, m);
  }

  // Validate tasks
  const tasks = tables.tasks as unknown[];
  const taskMap = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    if (!isPlainObject(t)) {
      return { ok: false, error: `${label} contains an invalid task record at index ${i}.` };
    }
    if (!isNonEmptyString(t.id) || !isNonEmptyString(t.project_id) || !isNonEmptyString(t.title)) {
      return { ok: false, error: `${label} contains a task with missing required fields at index ${i}.` };
    }
    if (taskMap.has(t.id)) {
      return { ok: false, error: `${label} contains duplicate task IDs.` };
    }
    if (!projectMap.has(t.project_id)) {
      return { ok: false, error: `${label} task "${t.title}" references a missing project.` };
    }
    if (t.milestone_id !== null && t.milestone_id !== undefined) {
      if (typeof t.milestone_id !== 'string') {
        return { ok: false, error: `${label} task "${t.title}" has an invalid milestone reference.` };
      }
      const ms = milestoneMap.get(t.milestone_id);
      if (!ms || ms.project_id !== t.project_id) {
        return { ok: false, error: `${label} task "${t.title}" references a missing or mismatched milestone.` };
      }
    }
    if (!VALID_PRIORITY(t.priority) || !VALID_TASK_STATUSES.has(String(t.status))) {
      return { ok: false, error: `${label} task "${t.title}" has an invalid status or priority.` };
    }
    if (
      !isNullableString(t.description) ||
      !isNullableString(t.notes) ||
      !isNullableDateOnly(t.scheduled_at) ||
      !isNullableDateOnly(t.due_at)
    ) {
      return { ok: false, error: `${label} task "${t.title}" has invalid fields or dates.` };
    }
    if (typeof t.sort_order !== 'number' || !Number.isFinite(t.sort_order)) {
      return { ok: false, error: `${label} task "${t.title}" has an invalid sort order.` };
    }
    if (
      !isFiniteTimestamp(t.created_at) ||
      !isFiniteTimestamp(t.updated_at) ||
      !isNullableTimestamp(t.completed_at) ||
      !isNullableTimestamp(t.deleted_at)
    ) {
      return { ok: false, error: `${label} task "${t.title}" has an invalid timestamp.` };
    }
    taskMap.set(t.id, t);
  }

  // Validate project.next_action_task_id references an open non-deleted task in the same project
  for (const p of projectMap.values()) {
    if (p.next_action_task_id === null || p.next_action_task_id === undefined) continue;
    const task = taskMap.get(String(p.next_action_task_id));
    if (
      !task ||
      task.project_id !== p.id ||
      task.deleted_at !== null ||
      (task.status !== TaskStatus.Todo && task.status !== TaskStatus.InProgress)
    ) {
      return {
        ok: false,
        error: `${label} project "${String(p.name)}" points to an invalid or closed next action task.`,
      };
    }
  }

  // Validate inbox_items (accepts optional legacy v1 notification fields gracefully)
  const inboxItems = tables.inbox_items as unknown[];
  const inboxIds = new Set<string>();
  for (let i = 0; i < inboxItems.length; i++) {
    const item = inboxItems[i];
    if (!isPlainObject(item)) {
      return { ok: false, error: `${label} contains an invalid Inbox item at index ${i}.` };
    }
    if (!isNonEmptyString(item.id) || !isNonEmptyString(item.content)) {
      return { ok: false, error: `${label} contains an Inbox item with missing fields at index ${i}.` };
    }
    if (inboxIds.has(item.id)) {
      return { ok: false, error: `${label} contains duplicate Inbox item IDs.` };
    }
    inboxIds.add(item.id);
    if (
      !VALID_INBOX_TYPES.has(String(item.type)) ||
      !VALID_INBOX_STATUSES.has(String(item.processing_status))
    ) {
      return { ok: false, error: `${label} Inbox item "${item.id}" has an invalid type or status.` };
    }
    if (item.project_id !== null && item.project_id !== undefined) {
      if (typeof item.project_id !== 'string' || !projectMap.has(item.project_id)) {
        return { ok: false, error: `${label} Inbox item "${item.id}" references a missing project.` };
      }
    }
    if (!isNullableTimestamp(item.remind_at)) {
      return { ok: false, error: `${label} Inbox item "${item.id}" has an invalid reminder timestamp.` };
    }
    if (
      !isFiniteTimestamp(item.created_at) ||
      !isFiniteTimestamp(item.updated_at) ||
      !isNullableTimestamp(item.deleted_at)
    ) {
      return { ok: false, error: `${label} Inbox item "${item.id}" has an invalid timestamp.` };
    }
    const isConverted = item.processing_status === InboxProcessingStatus.Converted;
    const convType = item.converted_entity_type;
    const convId = item.converted_entity_id;
    if (isConverted) {
      if (
        typeof convType !== 'string' ||
        !VALID_CONVERTED_TYPES.has(convType) ||
        !isNonEmptyString(convId)
      ) {
        return { ok: false, error: `${label} Inbox item "${item.id}" is marked converted without a valid link.` };
      }
      if (convType === 'task' && !taskMap.has(convId)) {
        return { ok: false, error: `${label} Inbox item "${item.id}" links to a missing task.` };
      }
      if (convType === 'project' && !projectMap.has(convId)) {
        return { ok: false, error: `${label} Inbox item "${item.id}" links to a missing project.` };
      }
    } else if ((convType !== null && convType !== undefined) || (convId !== null && convId !== undefined)) {
      if (typeof convType !== 'string' || !VALID_CONVERTED_TYPES.has(convType) || !isNonEmptyString(convId)) {
        return { ok: false, error: `${label} Inbox item "${item.id}" has a malformed conversion link.` };
      }
    }
  }

  // Validate activity_records
  const activities = tables.activity_records as unknown[];
  const activityIds = new Set<string>();
  for (let i = 0; i < activities.length; i++) {
    const act = activities[i];
    if (!isPlainObject(act)) {
      return { ok: false, error: `${label} contains an invalid activity record at index ${i}.` };
    }
    if (
      !isNonEmptyString(act.id) ||
      !VALID_ACTIVITY_ENTITY_TYPES.has(String(act.entity_type)) ||
      !isNonEmptyString(act.entity_id) ||
      !isNonEmptyString(act.event_type) ||
      typeof act.summary !== 'string'
    ) {
      return { ok: false, error: `${label} contains an invalid activity record at index ${i}.` };
    }
    if (activityIds.has(act.id)) {
      return { ok: false, error: `${label} contains duplicate activity record IDs.` };
    }
    activityIds.add(act.id);
    if (!isNullableString(act.before_json) || !isNullableString(act.after_json)) {
      return { ok: false, error: `${label} activity record "${act.id}" has invalid JSON payload fields.` };
    }
    if (!isFiniteTimestamp(act.created_at)) {
      return { ok: false, error: `${label} activity record "${act.id}" has an invalid timestamp.` };
    }
  }

  // Validate preferences
  const preferences = tables.preferences as unknown[];
  const prefKeys = new Set<string>();
  for (let i = 0; i < preferences.length; i++) {
    const pref = preferences[i];
    if (!isPlainObject(pref)) {
      return { ok: false, error: `${label} contains an invalid preference at index ${i}.` };
    }
    if (!isNonEmptyString(pref.key) || typeof pref.value !== 'string') {
      return { ok: false, error: `${label} contains an invalid preference entry at index ${i}.` };
    }
    if (prefKeys.has(pref.key)) {
      return { ok: false, error: `${label} contains duplicate preference keys.` };
    }
    prefKeys.add(pref.key);
    if (!isFiniteTimestamp(pref.updated_at)) {
      return { ok: false, error: `${label} preference "${pref.key}" has an invalid timestamp.` };
    }
  }

  return {
    ok: true,
    snapshot: tables as unknown as TrakrSnapshot,
  };
}

export function validateBackupJson(rawJson: string): BackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'Backup file format is invalid.' };
  }

  const obj = parsed;
  if (
    typeof obj.format_version !== 'number' ||
    !Number.isInteger(obj.format_version) ||
    typeof obj.schema_version !== 'number' ||
    !Number.isInteger(obj.schema_version)
  ) {
    return { ok: false, error: 'Backup is missing valid version information.' };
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
  if (!isFiniteTimestamp(obj.exported_at)) {
    return { ok: false, error: 'Backup is missing a valid export timestamp.' };
  }
  if (typeof obj.checksum !== 'string' || !obj.checksum) {
    return { ok: false, error: 'Backup is missing its integrity checksum.' };
  }
  if (!isPlainObject(obj.tables)) {
    return { ok: false, error: 'Backup is missing data tables.' };
  }

  const expectedChecksum = computeChecksum(JSON.stringify(obj.tables));
  if (expectedChecksum !== obj.checksum) {
    return { ok: false, error: 'Backup checksum mismatch. The file may be corrupted or edited.' };
  }

  const snapshotCheck = validateSnapshotIntegrity(obj.tables, 'Backup');
  if (!snapshotCheck.ok) {
    return snapshotCheck;
  }

  return {
    ok: true,
    payload: obj as unknown as BackupPayload,
  };
}

function VALID_PRIORITY(v: unknown): boolean {
  return VALID_PRIORITIES.has(String(v));
}
