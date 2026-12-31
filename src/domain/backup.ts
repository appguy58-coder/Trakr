import {
  AttentionRole,
  CANONICAL_CHECKSUM_ALGORITHM,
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

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr32(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function encodeUtf8Bytes(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input);
  }
  const out: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const low = input.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(out);
}

/**
 * Synchronous pure-TS SHA-256 hex digest (UTF-8 input) for verifying legacy Android backups
 * without requiring async `crypto.subtle` or Node-only imports.
 */
export function sha256Hex(input: string): string {
  const bytes = encodeUtf8Bytes(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => (n >>> 0).toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Produces deterministic compact JSON with recursively sorted object keys so Web (TypeScript)
 * and Android (Kotlin) compute the exact same byte/code-unit input regardless of field order
 * or pretty-printing.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'null';
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort();
    const parts = keys.map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`);
    return `{${parts.join(',')}}`;
  }
  return 'null';
}

export function createBackupPayload(snapshot: TrakrSnapshot, nowMs: number = Date.now()): BackupPayload {
  const canonicalTables = canonicalJsonStringify(snapshot);
  return {
    format_version: CURRENT_FORMAT_VERSION,
    schema_version: CURRENT_SCHEMA_VERSION,
    exported_at: nowMs,
    checksum_algorithm: CANONICAL_CHECKSUM_ALGORITHM,
    checksum: computeChecksum(canonicalTables),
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

  const canonicalTables = canonicalJsonStringify(obj.tables);
  const canonicalChecksum = computeChecksum(canonicalTables);
  const rawTables = JSON.stringify(obj.tables);

  const matchesLegacySha256 = (expectedHex: string): boolean => {
    const normalized = expectedHex.toLowerCase();
    return (
      sha256Hex(canonicalTables) === normalized || sha256Hex(rawTables) === normalized
    );
  };

  if (obj.checksum_algorithm !== undefined && obj.checksum_algorithm !== null) {
    const alg = String(obj.checksum_algorithm).toLowerCase();
    if (alg === CANONICAL_CHECKSUM_ALGORITHM) {
      if (canonicalChecksum !== obj.checksum) {
        return { ok: false, error: 'Backup checksum mismatch. The file may be corrupted or edited.' };
      }
    } else if (alg === 'sha-256' || alg === 'sha256') {
      if (!/^[0-9a-f]{64}$/i.test(obj.checksum) || !matchesLegacySha256(obj.checksum)) {
        return {
          ok: false,
          error: 'Legacy SHA-256 backup checksum mismatch. The file may be corrupted or modified.',
        };
      }
    } else {
      return {
        ok: false,
        error: `Unsupported backup checksum algorithm "${String(obj.checksum_algorithm)}".`,
      };
    }
  } else {
    // Backward compatibility with legacy v1 web backups (FNV-1a over JSON.stringify order)
    // and legacy Android backups (SHA-256 over compact JSON or canonical sorted-key JSON).
    const legacyWebChecksum = computeChecksum(rawTables);
    if (canonicalChecksum !== obj.checksum && legacyWebChecksum !== obj.checksum) {
      if (/^[0-9a-f]{64}$/i.test(obj.checksum)) {
        if (!matchesLegacySha256(obj.checksum)) {
          return {
            ok: false,
            error:
              'Legacy SHA-256 backup checksum mismatch. The file may be corrupted or modified.',
          };
        }
      } else {
        return { ok: false, error: 'Backup checksum mismatch. The file may be corrupted or edited.' };
      }
    }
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
