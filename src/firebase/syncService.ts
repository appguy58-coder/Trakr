import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  type ActivityRecord,
  CURRENT_SCHEMA_VERSION,
  type InboxItem,
  type Milestone,
  type PreferenceRecord,
  type Project,
  type Task,
  type TrakrSnapshot,
} from '../domain/types';
import { diffSnapshots, type SnapshotDiff } from '../domain/sync';
import { paginateCollection } from '../domain/syncPagination';
import { createEmptySnapshot } from '../data/migrations';
import { db, handleFirestoreError, OperationType } from './config';
import {
  LIMITS,
  clampSortOrder,
  parseActivityJsonToMap,
  sanitizeInt,
  sanitizeNullableDateOnly,
  sanitizeNullableId,
  sanitizeNullableInt,
  sanitizeNullableString,
  serializeActivityMapToJson,
  truncateString,
} from './schema';
import type { CloudKnownIds } from './syncMeta';

const MAX_BATCH_OPS = 350;
const FULL_PAGE_SIZE = 250;
const DELTA_PAGE_SIZE = 200;
const ACTIVITY_PAGE_SIZE = 250;
/**
 * Defensive safety ceiling per collection per pull (40 x 250 = 10,000 docs; 40 x 100 = 4,000 prefs).
 * When reached with more docs still remaining, pagination returns `complete: false` so sync
 * NEVER silently truncates data or advances the checkpoint.
 */
const MAX_PAGES_PER_COLLECTION = 40;

interface PaginatedDocsResult {
  docs: QueryDocumentSnapshot<DocumentData>[];
  complete: boolean;
}

async function fetchAllPaginatedDocs(
  uid: string,
  collectionName: string,
  baseConstraints: QueryConstraint[],
  pageSize: number,
  maxPages: number = MAX_PAGES_PER_COLLECTION
): Promise<PaginatedDocsResult> {
  const colRef = collection(db, 'users', uid, collectionName);
  const res = await paginateCollection<QueryDocumentSnapshot<DocumentData>>({
    pageSize,
    maxPages,
    getKey: (d) => d.id,
    maxRetries: 1,
    fetchPage: async (cursor, take) => {
      const constraints: QueryConstraint[] = cursor
        ? [...baseConstraints, startAfter(cursor), limit(take)]
        : [...baseConstraints, limit(take)];
      const snap = await getDocs(query(colRef, ...constraints));
      return snap.docs;
    },
  });
  return {
    docs: res.items,
    complete: res.complete,
  };
}

export interface RemoteSyncMeta {
  schemaVersion: number;
  deviceId: string;
  clientUpdatedAt: number;
}

export interface PullResult {
  snapshot: TrakrSnapshot;
  knownIds: CloudKnownIds;
  remoteMeta: RemoteSyncMeta | null;
  maxUpdatedAt: number;
  complete: boolean;
  truncatedCollections: string[];
}

function userPath(uid: string, sub: string): string {
  return `users/${uid}/${sub}`;
}

// ---- Mappers: Local Domain <-> Firestore Document ----
function toProjectDoc(uid: string, p: Project, isCreate: boolean): Record<string, unknown> {
  const base: Record<string, unknown> = {
    name: truncateString(p.name.trim() || 'Untitled project', LIMITS.projectNameMax),
    description: sanitizeNullableString(p.description, LIMITS.projectDescMax),
    desired_outcome: truncateString(p.desired_outcome ?? '', LIMITS.projectOutcomeMax),
    priority: p.priority,
    status: p.status,
    attention_role: p.attention_role,
    attention_slot:
      p.attention_role === 'secondary' && (p.attention_slot === 1 || p.attention_slot === 2)
        ? p.attention_slot
        : null,
    start_date: sanitizeNullableDateOnly(p.start_date),
    deadline: sanitizeNullableDateOnly(p.deadline),
    next_action_task_id: sanitizeNullableId(p.next_action_task_id),
    notes: sanitizeNullableString(p.notes, LIMITS.notesMax),
    clientUpdatedAt: sanitizeInt(p.updated_at),
    completed_at: sanitizeNullableInt(p.completed_at),
    archived_at: sanitizeNullableInt(p.archived_at),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    return {
      ownerId: uid,
      id: p.id,
      clientCreatedAt: sanitizeInt(p.created_at),
      createdAt: serverTimestamp(),
      ...base,
    };
  }
  return base;
}

function fromProjectDoc(data: DocumentData): Project {
  return {
    id: String(data.id),
    name: String(data.name ?? ''),
    description: typeof data.description === 'string' ? data.description : null,
    desired_outcome: String(data.desired_outcome ?? ''),
    priority: data.priority,
    status: data.status,
    attention_role: data.attention_role,
    attention_slot: data.attention_slot === 1 || data.attention_slot === 2 ? data.attention_slot : null,
    start_date: typeof data.start_date === 'string' ? data.start_date : null,
    deadline: typeof data.deadline === 'string' ? data.deadline : null,
    next_action_task_id: typeof data.next_action_task_id === 'string' ? data.next_action_task_id : null,
    notes: typeof data.notes === 'string' ? data.notes : null,
    created_at: typeof data.clientCreatedAt === 'number' ? data.clientCreatedAt : 0,
    updated_at: typeof data.clientUpdatedAt === 'number' ? data.clientUpdatedAt : 0,
    completed_at: typeof data.completed_at === 'number' ? data.completed_at : null,
    archived_at: typeof data.archived_at === 'number' ? data.archived_at : null,
  };
}

function toMilestoneDoc(uid: string, m: Milestone, isCreate: boolean): Record<string, unknown> {
  const base: Record<string, unknown> = {
    name: truncateString(m.name.trim() || 'Untitled milestone', LIMITS.milestoneNameMax),
    description: sanitizeNullableString(m.description, LIMITS.milestoneDescMax),
    completion_criteria: sanitizeNullableString(m.completion_criteria, LIMITS.milestoneCriteriaMax),
    start_date: sanitizeNullableDateOnly(m.start_date ?? null),
    target_date: sanitizeNullableDateOnly(m.target_date),
    sort_order: clampSortOrder(m.sort_order),
    status: m.status,
    clientUpdatedAt: sanitizeInt(m.updated_at),
    completed_at: sanitizeNullableInt(m.completed_at),
    deleted_at: sanitizeNullableInt(m.deleted_at),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    return {
      ownerId: uid,
      id: m.id,
      project_id: m.project_id,
      clientCreatedAt: sanitizeInt(m.created_at),
      createdAt: serverTimestamp(),
      ...base,
    };
  }
  return base;
}

function fromMilestoneDoc(data: DocumentData): Milestone {
  return {
    id: String(data.id),
    project_id: String(data.project_id),
    name: String(data.name ?? ''),
    description: typeof data.description === 'string' ? data.description : null,
    completion_criteria:
      typeof data.completion_criteria === 'string' ? data.completion_criteria : null,
    start_date: typeof data.start_date === 'string' ? data.start_date : null,
    target_date: typeof data.target_date === 'string' ? data.target_date : null,
    sort_order: typeof data.sort_order === 'number' ? data.sort_order : 0,
    status: data.status,
    created_at: typeof data.clientCreatedAt === 'number' ? data.clientCreatedAt : 0,
    updated_at: typeof data.clientUpdatedAt === 'number' ? data.clientUpdatedAt : 0,
    completed_at: typeof data.completed_at === 'number' ? data.completed_at : null,
    deleted_at: typeof data.deleted_at === 'number' ? data.deleted_at : null,
  };
}

function toTaskDoc(uid: string, t: Task, isCreate: boolean): Record<string, unknown> {
  const base: Record<string, unknown> = {
    project_id: t.project_id,
    milestone_id: sanitizeNullableId(t.milestone_id),
    title: truncateString(t.title.trim() || 'Untitled task', LIMITS.taskTitleMax),
    description: sanitizeNullableString(t.description, LIMITS.taskDescMax),
    priority: t.priority,
    status: t.status,
    sort_order: clampSortOrder(t.sort_order),
    scheduled_at: sanitizeNullableDateOnly(t.scheduled_at),
    due_at: sanitizeNullableDateOnly(t.due_at),
    notes: sanitizeNullableString(t.notes, LIMITS.notesMax),
    clientUpdatedAt: sanitizeInt(t.updated_at),
    completed_at: sanitizeNullableInt(t.completed_at),
    deleted_at: sanitizeNullableInt(t.deleted_at),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    return {
      ownerId: uid,
      id: t.id,
      clientCreatedAt: sanitizeInt(t.created_at),
      createdAt: serverTimestamp(),
      ...base,
    };
  }
  return base;
}

function fromTaskDoc(data: DocumentData): Task {
  return {
    id: String(data.id),
    project_id: String(data.project_id),
    milestone_id: typeof data.milestone_id === 'string' ? data.milestone_id : null,
    title: String(data.title ?? ''),
    description: typeof data.description === 'string' ? data.description : null,
    priority: data.priority,
    status: data.status,
    sort_order: typeof data.sort_order === 'number' ? data.sort_order : 0,
    scheduled_at: typeof data.scheduled_at === 'string' ? data.scheduled_at : null,
    due_at: typeof data.due_at === 'string' ? data.due_at : null,
    notes: typeof data.notes === 'string' ? data.notes : null,
    created_at: typeof data.clientCreatedAt === 'number' ? data.clientCreatedAt : 0,
    updated_at: typeof data.clientUpdatedAt === 'number' ? data.clientUpdatedAt : 0,
    completed_at: typeof data.completed_at === 'number' ? data.completed_at : null,
    deleted_at: typeof data.deleted_at === 'number' ? data.deleted_at : null,
  };
}

function toInboxDoc(uid: string, i: InboxItem, isCreate: boolean): Record<string, unknown> {
  const base: Record<string, unknown> = {
    type: i.type,
    content: truncateString(i.content.trim() || 'Note', LIMITS.inboxContentMax),
    project_id: sanitizeNullableId(i.project_id),
    remind_at: sanitizeNullableInt(i.remind_at),
    processing_status: i.processing_status,
    converted_entity_type: i.converted_entity_type ?? null,
    converted_entity_id: sanitizeNullableId(i.converted_entity_id),
    clientUpdatedAt: sanitizeInt(i.updated_at),
    deleted_at: sanitizeNullableInt(i.deleted_at),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    return {
      ownerId: uid,
      id: i.id,
      clientCreatedAt: sanitizeInt(i.created_at),
      createdAt: serverTimestamp(),
      ...base,
    };
  }
  return base;
}

function fromInboxDoc(data: DocumentData): InboxItem {
  return {
    id: String(data.id),
    type: data.type,
    content: String(data.content ?? ''),
    project_id: typeof data.project_id === 'string' ? data.project_id : null,
    remind_at: typeof data.remind_at === 'number' ? data.remind_at : null,
    processing_status: data.processing_status,
    converted_entity_type:
      data.converted_entity_type === 'task' || data.converted_entity_type === 'project'
        ? data.converted_entity_type
        : null,
    converted_entity_id:
      typeof data.converted_entity_id === 'string' ? data.converted_entity_id : null,
    created_at: typeof data.clientCreatedAt === 'number' ? data.clientCreatedAt : 0,
    updated_at: typeof data.clientUpdatedAt === 'number' ? data.clientUpdatedAt : 0,
    deleted_at: typeof data.deleted_at === 'number' ? data.deleted_at : null,
  };
}

function toActivityDoc(uid: string, a: ActivityRecord): Record<string, unknown> {
  return {
    ownerId: uid,
    id: a.id,
    entity_type: a.entity_type,
    entity_id: a.entity_id,
    event_type: truncateString(a.event_type || 'updated', LIMITS.eventTypeMax),
    summary: truncateString(a.summary || 'Updated', LIMITS.summaryMax),
    before_data: parseActivityJsonToMap(a.before_json),
    after_data: parseActivityJsonToMap(a.after_json),
    clientCreatedAt: sanitizeInt(a.created_at),
    clientUpdatedAt: sanitizeInt(a.created_at),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function fromActivityDoc(data: DocumentData): ActivityRecord {
  return {
    id: String(data.id),
    entity_type: data.entity_type,
    entity_id: String(data.entity_id),
    event_type: String(data.event_type ?? ''),
    summary: String(data.summary ?? ''),
    before_json: serializeActivityMapToJson(data.before_data),
    after_json: serializeActivityMapToJson(data.after_data),
    created_at: typeof data.clientCreatedAt === 'number' ? data.clientCreatedAt : 0,
  };
}

function toPreferenceDoc(uid: string, p: PreferenceRecord, isCreate: boolean): Record<string, unknown> {
  const base: Record<string, unknown> = {
    value: truncateString(String(p.value), LIMITS.prefValueMax),
    clientUpdatedAt: sanitizeInt(p.updated_at),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    return {
      ownerId: uid,
      key: truncateString(p.key, LIMITS.prefKeyMax),
      createdAt: serverTimestamp(),
      ...base,
    };
  }
  return base;
}

function fromPreferenceDoc(data: DocumentData): PreferenceRecord {
  return {
    key: String(data.key),
    value: String(data.value ?? ''),
    updated_at: typeof data.clientUpdatedAt === 'number' ? data.clientUpdatedAt : 0,
  };
}

// ---- Profile ----
export async function ensureUserProfile(user: User, knownExists: boolean): Promise<void> {
  const path = userPath(user.uid, 'private/profile');
  const ref = doc(db, 'users', user.uid, 'private', 'profile');
  const email = truncateString(user.email ?? '', LIMITS.emailMax);
  const displayName = user.displayName ? truncateString(user.displayName, LIMITS.displayNameMax) : null;
  const photoURL = user.photoURL ? truncateString(user.photoURL, LIMITS.photoUrlMax) : null;

  try {
    let exists = knownExists;
    if (!exists) {
      const snap = await getDoc(ref);
      exists = snap.exists();
    }
    if (exists) {
      await updateDoc(ref, {
        email,
        displayName,
        photoURL,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: user.uid,
        email,
        displayName,
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ---- Pulls ----
export async function pullFullCloudSnapshot(uid: string): Promise<PullResult> {
  const snapshot = createEmptySnapshot();
  const knownIds: CloudKnownIds = {
    projects: [],
    milestones: [],
    tasks: [],
    inbox_items: [],
    activity_records: [],
    preferences: [],
    metaExists: false,
    profileExists: false,
  };
  let maxUpdatedAt = 0;

  const track = (ts: number) => {
    if (ts > maxUpdatedAt) maxUpdatedAt = ts;
  };

  try {
    const [projRes, mileRes, taskRes, inboxRes, actRes, prefRes, metaSnap] =
      await Promise.all([
        fetchAllPaginatedDocs(uid, 'projects', [orderBy(documentId())], FULL_PAGE_SIZE),
        fetchAllPaginatedDocs(uid, 'milestones', [orderBy(documentId())], FULL_PAGE_SIZE),
        fetchAllPaginatedDocs(uid, 'tasks', [orderBy(documentId())], FULL_PAGE_SIZE),
        fetchAllPaginatedDocs(uid, 'inboxItems', [orderBy(documentId())], FULL_PAGE_SIZE),
        fetchAllPaginatedDocs(
          uid,
          'activityRecords',
          [orderBy(documentId())],
          ACTIVITY_PAGE_SIZE
        ),
        fetchAllPaginatedDocs(uid, 'preferences', [orderBy(documentId())], 100),
        getDoc(doc(db, 'users', uid, 'sync', 'meta')),
      ]);

    const truncatedCollections: string[] = [];
    if (!projRes.complete) truncatedCollections.push('projects');
    if (!mileRes.complete) truncatedCollections.push('milestones');
    if (!taskRes.complete) truncatedCollections.push('tasks');
    if (!inboxRes.complete) truncatedCollections.push('inboxItems');
    if (!actRes.complete) truncatedCollections.push('activityRecords');
    if (!prefRes.complete) truncatedCollections.push('preferences');

    for (const d of projRes.docs) {
      const item = fromProjectDoc(d.data());
      snapshot.projects.push(item);
      knownIds.projects.push(item.id);
      track(item.updated_at);
    }
    for (const d of mileRes.docs) {
      const item = fromMilestoneDoc(d.data());
      snapshot.milestones.push(item);
      knownIds.milestones.push(item.id);
      track(item.updated_at);
    }
    for (const d of taskRes.docs) {
      const item = fromTaskDoc(d.data());
      snapshot.tasks.push(item);
      knownIds.tasks.push(item.id);
      track(item.updated_at);
    }
    for (const d of inboxRes.docs) {
      const item = fromInboxDoc(d.data());
      snapshot.inbox_items.push(item);
      knownIds.inbox_items.push(item.id);
      track(item.updated_at);
    }
    for (const d of actRes.docs) {
      const item = fromActivityDoc(d.data());
      snapshot.activity_records.push(item);
      knownIds.activity_records.push(item.id);
      track(item.created_at);
    }
    for (const d of prefRes.docs) {
      const item = fromPreferenceDoc(d.data());
      snapshot.preferences.push(item);
      knownIds.preferences.push(item.key);
      track(item.updated_at);
    }

    let remoteMeta: RemoteSyncMeta | null = null;
    if (metaSnap.exists()) {
      knownIds.metaExists = true;
      const md = metaSnap.data();
      remoteMeta = {
        schemaVersion: typeof md.schemaVersion === 'number' ? md.schemaVersion : CURRENT_SCHEMA_VERSION,
        deviceId: typeof md.deviceId === 'string' ? md.deviceId : '',
        clientUpdatedAt: typeof md.clientUpdatedAt === 'number' ? md.clientUpdatedAt : 0,
      };
      track(remoteMeta.clientUpdatedAt);
    }

    return {
      snapshot,
      knownIds,
      remoteMeta,
      maxUpdatedAt,
      complete: truncatedCollections.length === 0,
      truncatedCollections,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, userPath(uid, '*'));
  }
}

export async function pullDeltaCloudSnapshot(
  uid: string,
  sinceMs: number
): Promise<PullResult> {
  if (sinceMs <= 0) return pullFullCloudSnapshot(uid);

  const snapshot = createEmptySnapshot();
  const knownIds: CloudKnownIds = {
    projects: [],
    milestones: [],
    tasks: [],
    inbox_items: [],
    activity_records: [],
    preferences: [],
    metaExists: true,
    profileExists: true,
  };
  let maxUpdatedAt = sinceMs;
  const track = (ts: number) => {
    if (ts > maxUpdatedAt) maxUpdatedAt = ts;
  };

  try {
    // Use inclusive >= with ascending order + startAfter cursor so same-timestamp edits are never dropped.
    const deltaConstraints: QueryConstraint[] = [
      where('clientUpdatedAt', '>=', sinceMs),
      orderBy('clientUpdatedAt', 'asc'),
    ];
    const [projRes, mileRes, taskRes, inboxRes, actRes, prefRes] = await Promise.all([
      fetchAllPaginatedDocs(uid, 'projects', deltaConstraints, DELTA_PAGE_SIZE),
      fetchAllPaginatedDocs(uid, 'milestones', deltaConstraints, DELTA_PAGE_SIZE),
      fetchAllPaginatedDocs(uid, 'tasks', deltaConstraints, DELTA_PAGE_SIZE),
      fetchAllPaginatedDocs(uid, 'inboxItems', deltaConstraints, DELTA_PAGE_SIZE),
      fetchAllPaginatedDocs(uid, 'activityRecords', deltaConstraints, DELTA_PAGE_SIZE),
      fetchAllPaginatedDocs(uid, 'preferences', deltaConstraints, 100),
    ]);

    const truncatedCollections: string[] = [];
    if (!projRes.complete) truncatedCollections.push('projects');
    if (!mileRes.complete) truncatedCollections.push('milestones');
    if (!taskRes.complete) truncatedCollections.push('tasks');
    if (!inboxRes.complete) truncatedCollections.push('inboxItems');
    if (!actRes.complete) truncatedCollections.push('activityRecords');
    if (!prefRes.complete) truncatedCollections.push('preferences');

    for (const d of projRes.docs) {
      const item = fromProjectDoc(d.data());
      snapshot.projects.push(item);
      knownIds.projects.push(item.id);
      track(item.updated_at);
    }
    for (const d of mileRes.docs) {
      const item = fromMilestoneDoc(d.data());
      snapshot.milestones.push(item);
      knownIds.milestones.push(item.id);
      track(item.updated_at);
    }
    for (const d of taskRes.docs) {
      const item = fromTaskDoc(d.data());
      snapshot.tasks.push(item);
      knownIds.tasks.push(item.id);
      track(item.updated_at);
    }
    for (const d of inboxRes.docs) {
      const item = fromInboxDoc(d.data());
      snapshot.inbox_items.push(item);
      knownIds.inbox_items.push(item.id);
      track(item.updated_at);
    }
    for (const d of actRes.docs) {
      const item = fromActivityDoc(d.data());
      snapshot.activity_records.push(item);
      knownIds.activity_records.push(item.id);
      track(item.created_at);
    }
    for (const d of prefRes.docs) {
      const item = fromPreferenceDoc(d.data());
      snapshot.preferences.push(item);
      knownIds.preferences.push(item.key);
      track(item.updated_at);
    }

    return {
      snapshot,
      knownIds,
      remoteMeta: null,
      maxUpdatedAt,
      complete: truncatedCollections.length === 0,
      truncatedCollections,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, userPath(uid, 'delta'));
  }
}

// ---- Pushes ----
interface BatchOp {
  run: (batch: ReturnType<typeof writeBatch>) => void;
}

async function commitOpsInChunks(ops: BatchOp[]): Promise<void> {
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const op of chunk) op.run(batch);
    await batch.commit();
  }
}

export async function pushSnapshotDiff(
  uid: string,
  diff: SnapshotDiff,
  knownIds: CloudKnownIds,
  deviceId: string,
  nowMs: number = Date.now()
): Promise<CloudKnownIds> {
  if (diff.totalCount === 0) return knownIds;

  const knownProjects = new Set(knownIds.projects);
  const knownMilestones = new Set(knownIds.milestones);
  const knownTasks = new Set(knownIds.tasks);
  const knownInbox = new Set(knownIds.inbox_items);
  const knownActivities = new Set(knownIds.activity_records);
  const knownPrefs = new Set(knownIds.preferences);

  // Order matters for existsAfter(): always write projects first!
  const ops: BatchOp[] = [];

  for (const p of diff.projects) {
    const isCreate = !knownProjects.has(p.id);
    const ref = doc(db, 'users', uid, 'projects', p.id);
    const payload = toProjectDoc(uid, p, isCreate);
    ops.push({
      run: (batch) => (isCreate ? batch.set(ref, payload) : batch.update(ref, payload)),
    });
    knownProjects.add(p.id);
  }
  for (const m of diff.milestones) {
    const isCreate = !knownMilestones.has(m.id);
    const ref = doc(db, 'users', uid, 'milestones', m.id);
    const payload = toMilestoneDoc(uid, m, isCreate);
    ops.push({
      run: (batch) => (isCreate ? batch.set(ref, payload) : batch.update(ref, payload)),
    });
    knownMilestones.add(m.id);
  }
  for (const t of diff.tasks) {
    const isCreate = !knownTasks.has(t.id);
    const ref = doc(db, 'users', uid, 'tasks', t.id);
    const payload = toTaskDoc(uid, t, isCreate);
    ops.push({
      run: (batch) => (isCreate ? batch.set(ref, payload) : batch.update(ref, payload)),
    });
    knownTasks.add(t.id);
  }
  for (const item of diff.inbox_items) {
    const isCreate = !knownInbox.has(item.id);
    const ref = doc(db, 'users', uid, 'inboxItems', item.id);
    const payload = toInboxDoc(uid, item, isCreate);
    ops.push({
      run: (batch) => (isCreate ? batch.set(ref, payload) : batch.update(ref, payload)),
    });
    knownInbox.add(item.id);
  }
  for (const act of diff.activity_records) {
    if (knownActivities.has(act.id)) continue; // append-only immutable
    const ref = doc(db, 'users', uid, 'activityRecords', act.id);
    const payload = toActivityDoc(uid, act);
    ops.push({ run: (batch) => batch.set(ref, payload) });
    knownActivities.add(act.id);
  }
  for (const pref of diff.preferences) {
    const isCreate = !knownPrefs.has(pref.key);
    const ref = doc(db, 'users', uid, 'preferences', pref.key);
    const payload = toPreferenceDoc(uid, pref, isCreate);
    ops.push({
      run: (batch) => (isCreate ? batch.set(ref, payload) : batch.update(ref, payload)),
    });
    knownPrefs.add(pref.key);
  }

  // Update sync/meta sentinel in the same flow so other devices pull delta
  const metaRef = doc(db, 'users', uid, 'sync', 'meta');
  const metaPayload = knownIds.metaExists
    ? {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        deviceId,
        clientUpdatedAt: sanitizeInt(nowMs),
        updatedAt: serverTimestamp(),
      }
    : {
        ownerId: uid,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        deviceId,
        clientUpdatedAt: sanitizeInt(nowMs),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
  ops.push({
    run: (batch) =>
      knownIds.metaExists ? batch.update(metaRef, metaPayload) : batch.set(metaRef, metaPayload),
  });

  try {
    await commitOpsInChunks(ops);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath(uid, 'batch'));
  }

  return {
    projects: Array.from(knownProjects),
    milestones: Array.from(knownMilestones),
    tasks: Array.from(knownTasks),
    inbox_items: Array.from(knownInbox),
    activity_records: Array.from(knownActivities),
    preferences: Array.from(knownPrefs),
    metaExists: true,
    profileExists: knownIds.profileExists,
  };
}

export async function replaceCloudWithSnapshot(
  uid: string,
  localSnapshot: TrakrSnapshot,
  existingCloudSnapshot: TrakrSnapshot,
  existingKnownIds: CloudKnownIds,
  deviceId: string,
  nowMs: number = Date.now()
): Promise<CloudKnownIds> {
  const localProjectIds = new Set(localSnapshot.projects.map((p) => p.id));
  const localMilestoneIds = new Set(localSnapshot.milestones.map((m) => m.id));
  const localTaskIds = new Set(localSnapshot.tasks.map((t) => t.id));
  const localInboxIds = new Set(localSnapshot.inbox_items.map((i) => i.id));
  const localActivityIds = new Set(localSnapshot.activity_records.map((a) => a.id));
  const localPrefKeys = new Set(localSnapshot.preferences.map((p) => p.key));

  const deleteOps: BatchOp[] = [];
  for (const t of existingCloudSnapshot.tasks) {
    if (!localTaskIds.has(t.id)) {
      deleteOps.push({ run: (b) => b.delete(doc(db, 'users', uid, 'tasks', t.id)) });
    }
  }
  for (const m of existingCloudSnapshot.milestones) {
    if (!localMilestoneIds.has(m.id)) {
      deleteOps.push({ run: (b) => b.delete(doc(db, 'users', uid, 'milestones', m.id)) });
    }
  }
  for (const i of existingCloudSnapshot.inbox_items) {
    if (!localInboxIds.has(i.id)) {
      deleteOps.push({ run: (b) => b.delete(doc(db, 'users', uid, 'inboxItems', i.id)) });
    }
  }
  for (const a of existingCloudSnapshot.activity_records) {
    if (!localActivityIds.has(a.id)) {
      deleteOps.push({ run: (b) => b.delete(doc(db, 'users', uid, 'activityRecords', a.id)) });
    }
  }
  for (const pr of existingCloudSnapshot.preferences) {
    if (!localPrefKeys.has(pr.key)) {
      deleteOps.push({ run: (b) => b.delete(doc(db, 'users', uid, 'preferences', pr.key)) });
    }
  }
  for (const p of existingCloudSnapshot.projects) {
    if (!localProjectIds.has(p.id)) {
      deleteOps.push({ run: (b) => b.delete(doc(db, 'users', uid, 'projects', p.id)) });
    }
  }

  try {
    if (deleteOps.length > 0) {
      await commitOpsInChunks(deleteOps);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, userPath(uid, 'replace'));
  }

  const trimmedKnown: CloudKnownIds = {
    projects: existingKnownIds.projects.filter((id) => localProjectIds.has(id)),
    milestones: existingKnownIds.milestones.filter((id) => localMilestoneIds.has(id)),
    tasks: existingKnownIds.tasks.filter((id) => localTaskIds.has(id)),
    inbox_items: existingKnownIds.inbox_items.filter((id) => localInboxIds.has(id)),
    activity_records: existingKnownIds.activity_records.filter((id) => localActivityIds.has(id)),
    preferences: existingKnownIds.preferences.filter((k) => localPrefKeys.has(k)),
    metaExists: existingKnownIds.metaExists,
    profileExists: existingKnownIds.profileExists,
  };

  const diff = diffSnapshots(createEmptySnapshot(), localSnapshot);
  if (diff.totalCount === 0) {
    // Still bump meta so other devices know cloud changed
    const metaRef = doc(db, 'users', uid, 'sync', 'meta');
    const payload = trimmedKnown.metaExists
      ? {
          schemaVersion: CURRENT_SCHEMA_VERSION,
          deviceId,
          clientUpdatedAt: sanitizeInt(nowMs),
          updatedAt: serverTimestamp(),
        }
      : {
          ownerId: uid,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          deviceId,
          clientUpdatedAt: sanitizeInt(nowMs),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
    try {
      if (trimmedKnown.metaExists) await updateDoc(metaRef, payload);
      else await setDoc(metaRef, payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, userPath(uid, 'sync/meta'));
    }
    return { ...trimmedKnown, metaExists: true };
  }

  return pushSnapshotDiff(uid, diff, trimmedKnown, deviceId, nowMs);
}

// ---- Single-document real-time sentinel listener ----
export function subscribeSyncMeta(
  uid: string,
  onMetaUpdate: (meta: RemoteSyncMeta) => void,
  onError: (err: unknown) => void
): () => void {
  const path = userPath(uid, 'sync/meta');
  const ref = doc(db, 'users', uid, 'sync', 'meta');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      onMetaUpdate({
        schemaVersion: typeof d.schemaVersion === 'number' ? d.schemaVersion : CURRENT_SCHEMA_VERSION,
        deviceId: typeof d.deviceId === 'string' ? d.deviceId : '',
        clientUpdatedAt: typeof d.clientUpdatedAt === 'number' ? d.clientUpdatedAt : 0,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}
