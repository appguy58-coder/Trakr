import {
  type ActivityRecord,
  AttentionRole,
  type InboxItem,
  type Milestone,
  type PreferenceRecord,
  type Project,
  ProjectStatus,
  type Task,
  TaskStatus,
  type TrakrSnapshot,
} from './types';

export interface SnapshotDiff {
  projects: Project[];
  milestones: Milestone[];
  tasks: Task[];
  inbox_items: InboxItem[];
  activity_records: ActivityRecord[];
  preferences: PreferenceRecord[];
  totalCount: number;
}

export interface MergeResult {
  snapshot: TrakrSnapshot;
  conflictsResolved: number;
  changedFromLocal: boolean;
  changedFromRemote: boolean;
}

function stableEquals(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Computes only newly created or modified records between two snapshots.
 * Activity records are append-only so only unseen IDs are included.
 */
export function diffSnapshots(prev: TrakrSnapshot, next: TrakrSnapshot): SnapshotDiff {
  const prevProjects = new Map(prev.projects.map((p) => [p.id, p]));
  const prevMilestones = new Map(prev.milestones.map((m) => [m.id, m]));
  const prevTasks = new Map(prev.tasks.map((t) => [t.id, t]));
  const prevInbox = new Map(prev.inbox_items.map((i) => [i.id, i]));
  const prevActivityIds = new Set(prev.activity_records.map((a) => a.id));
  const prevPrefs = new Map(prev.preferences.map((p) => [p.key, p]));

  const projects = next.projects.filter((p) => {
    const old = prevProjects.get(p.id);
    return !old || !stableEquals(old, p);
  });
  const milestones = next.milestones.filter((m) => {
    const old = prevMilestones.get(m.id);
    return !old || !stableEquals(old, m);
  });
  const tasks = next.tasks.filter((t) => {
    const old = prevTasks.get(t.id);
    return !old || !stableEquals(old, t);
  });
  const inbox_items = next.inbox_items.filter((i) => {
    const old = prevInbox.get(i.id);
    return !old || !stableEquals(old, i);
  });
  const activity_records = next.activity_records.filter((a) => !prevActivityIds.has(a.id));
  const preferences = next.preferences.filter((p) => {
    const old = prevPrefs.get(p.key);
    return !old || !stableEquals(old, p);
  });

  const totalCount =
    projects.length +
    milestones.length +
    tasks.length +
    inbox_items.length +
    activity_records.length +
    preferences.length;

  return {
    projects,
    milestones,
    tasks,
    inbox_items,
    activity_records,
    preferences,
    totalCount,
  };
}

export function hasMeaningfulData(snapshot: TrakrSnapshot): boolean {
  return (
    snapshot.projects.length > 0 ||
    snapshot.milestones.length > 0 ||
    snapshot.tasks.length > 0 ||
    snapshot.inbox_items.length > 0
  );
}

export function countSnapshotRecords(snapshot: TrakrSnapshot) {
  return {
    projects: snapshot.projects.length,
    milestones: snapshot.milestones.filter((m) => m.deleted_at === null).length,
    tasks: snapshot.tasks.filter((t) => t.deleted_at === null).length,
    inboxItems: snapshot.inbox_items.filter((i) => i.deleted_at === null).length,
  };
}

function mergeByKeyLWW<T>(
  local: T[],
  remote: T[],
  getKey: (item: T) => string,
  getUpdatedAt: (item: T) => number
): { merged: T[]; changedFromLocal: boolean; changedFromRemote: boolean } {
  const localMap = new Map(local.map((item) => [getKey(item), item]));
  const remoteMap = new Map(remote.map((item) => [getKey(item), item]));
  const allKeys = new Set([...localMap.keys(), ...remoteMap.keys()]);

  const merged: T[] = [];
  let changedFromLocal = false;
  let changedFromRemote = false;

  for (const key of allKeys) {
    const loc = localMap.get(key);
    const rem = remoteMap.get(key);
    if (loc && !rem) {
      merged.push(loc);
      changedFromRemote = true;
    } else if (!loc && rem) {
      merged.push(rem);
      changedFromLocal = true;
    } else if (loc && rem) {
      if (stableEquals(loc, rem)) {
        merged.push(loc);
      } else {
        const locTime = getUpdatedAt(loc);
        const remTime = getUpdatedAt(rem);
        // Tie-break deterministically so both devices converge to the same record
        if (remTime > locTime) {
          merged.push(rem);
          changedFromLocal = true;
        } else if (locTime > remTime) {
          merged.push(loc);
          changedFromRemote = true;
        } else {
          // Equal timestamps: deterministic string compare favors lexicographically higher payload
          const remWins = JSON.stringify(rem) > JSON.stringify(loc);
          if (remWins) {
            merged.push(rem);
            changedFromLocal = true;
          } else {
            merged.push(loc);
            changedFromRemote = true;
          }
        }
      }
    }
  }

  return { merged, changedFromLocal, changedFromRemote };
}

function makeConflictActivity(
  id: string,
  projectId: string,
  summary: string,
  nowMs: number
): ActivityRecord {
  return {
    id,
    entity_type: 'project',
    entity_id: projectId,
    event_type: 'sync_conflict_resolved',
    summary,
    before_json: null,
    after_json: null,
    created_at: nowMs,
  };
}

/**
 * Merges a local and remote TrakrSnapshot deterministically using per-record Last-Write-Wins
 * while enforcing Trakr's attention-role and foreign-key invariants.
 */
export function mergeSnapshotsLWW(
  local: TrakrSnapshot,
  remote: TrakrSnapshot,
  nowMs: number = Date.now(),
  makeId: (suffix: string) => string = (suffix) => `sync_conflict_${nowMs}_${suffix}`
): MergeResult {
  const projRes = mergeByKeyLWW(local.projects, remote.projects, (p) => p.id, (p) => p.updated_at);
  const mileRes = mergeByKeyLWW(local.milestones, remote.milestones, (m) => m.id, (m) => m.updated_at);
  const taskRes = mergeByKeyLWW(local.tasks, remote.tasks, (t) => t.id, (t) => t.updated_at);
  const inboxRes = mergeByKeyLWW(
    local.inbox_items,
    remote.inbox_items,
    (i) => i.id,
    (i) => i.updated_at
  );
  const prefRes = mergeByKeyLWW(
    local.preferences,
    remote.preferences,
    (p) => p.key,
    (p) => p.updated_at
  );

  // Union immutable activity records by id
  const actMap = new Map<string, ActivityRecord>();
  let actChangedFromLocal = false;
  let actChangedFromRemote = false;
  const localActIds = new Set(local.activity_records.map((a) => a.id));
  const remoteActIds = new Set(remote.activity_records.map((a) => a.id));
  for (const act of local.activity_records) {
    actMap.set(act.id, act);
    if (!remoteActIds.has(act.id)) actChangedFromRemote = true;
  }
  for (const act of remote.activity_records) {
    if (!actMap.has(act.id)) {
      actMap.set(act.id, act);
      if (!localActIds.has(act.id)) actChangedFromLocal = true;
    }
  }

  let conflictsResolved = 0;
  let changedFromLocal =
    projRes.changedFromLocal ||
    mileRes.changedFromLocal ||
    taskRes.changedFromLocal ||
    inboxRes.changedFromLocal ||
    prefRes.changedFromLocal ||
    actChangedFromLocal;
  let changedFromRemote =
    projRes.changedFromRemote ||
    mileRes.changedFromRemote ||
    taskRes.changedFromRemote ||
    inboxRes.changedFromRemote ||
    prefRes.changedFromRemote ||
    actChangedFromRemote;

  const projects = projRes.merged.map((p) => ({ ...p }));
  const projectIds = new Set(projects.map((p) => p.id));

  // Enforce: non-active projects cannot hold attention roles
  for (const p of projects) {
    if (p.status !== ProjectStatus.Active && p.attention_role !== AttentionRole.None) {
      p.attention_role = AttentionRole.None;
      p.attention_slot = null;
      p.updated_at = Math.max(p.updated_at, nowMs);
      const act = makeConflictActivity(
        makeId(`role_inactive_${p.id}`),
        p.id,
        `Sync cleared attention role on ${p.status} project "${p.name}"`,
        nowMs
      );
      actMap.set(act.id, act);
      conflictsResolved++;
      changedFromLocal = true;
      changedFromRemote = true;
    }
    if (p.attention_role !== AttentionRole.Secondary && p.attention_slot !== null) {
      p.attention_slot = null;
      changedFromLocal = true;
      changedFromRemote = true;
    }
  }

  // Enforce: at most 1 Main project (newest updated_at wins; tie-break by id)
  const mainProjects = projects
    .filter((p) => p.attention_role === AttentionRole.Main)
    .sort((a, b) => b.updated_at - a.updated_at || a.id.localeCompare(b.id));
  for (let i = 1; i < mainProjects.length; i++) {
    const demoted = mainProjects[i];
    demoted.attention_role = AttentionRole.None;
    demoted.attention_slot = null;
    demoted.updated_at = Math.max(demoted.updated_at, nowMs);
    const act = makeConflictActivity(
      makeId(`main_${demoted.id}`),
      demoted.id,
      `Sync resolved Main conflict: kept "${mainProjects[0].name}" as Main`,
      nowMs
    );
    actMap.set(act.id, act);
    conflictsResolved++;
    changedFromLocal = true;
    changedFromRemote = true;
  }

  // Enforce: at most 2 Secondary projects with unique slots 1 and 2
  const secondaryProjects = projects
    .filter((p) => p.attention_role === AttentionRole.Secondary)
    .sort((a, b) => b.updated_at - a.updated_at || a.id.localeCompare(b.id));

  for (let i = 2; i < secondaryProjects.length; i++) {
    const demoted = secondaryProjects[i];
    demoted.attention_role = AttentionRole.None;
    demoted.attention_slot = null;
    demoted.updated_at = Math.max(demoted.updated_at, nowMs);
    const act = makeConflictActivity(
      makeId(`sec_${demoted.id}`),
      demoted.id,
      `Sync resolved Secondary slot limit: removed "${demoted.name}" from Home slots`,
      nowMs
    );
    actMap.set(act.id, act);
    conflictsResolved++;
    changedFromLocal = true;
    changedFromRemote = true;
  }

  const keptSecondary = secondaryProjects.slice(0, 2);
  const usedSlots = new Set<1 | 2>();
  for (const p of keptSecondary) {
    if ((p.attention_slot === 1 || p.attention_slot === 2) && !usedSlots.has(p.attention_slot)) {
      usedSlots.add(p.attention_slot);
    } else {
      const nextSlot: 1 | 2 = usedSlots.has(1) ? 2 : 1;
      p.attention_slot = nextSlot;
      usedSlots.add(nextSlot);
      changedFromLocal = true;
      changedFromRemote = true;
    }
  }

  // Keep only milestones and tasks belonging to existing projects
  const milestones = mileRes.merged
    .filter((m) => projectIds.has(m.project_id))
    .map((m) => ({ ...m }));
  const milestoneMap = new Map(milestones.map((m) => [m.id, m]));

  const tasks = taskRes.merged
    .filter((t) => projectIds.has(t.project_id))
    .map((t) => {
      if (t.milestone_id) {
        const m = milestoneMap.get(t.milestone_id);
        if (!m || m.project_id !== t.project_id || m.deleted_at !== null) {
          return { ...t, milestone_id: null };
        }
      }
      return { ...t };
    });
  const taskMap = new Map(tasks.map((t) => [t.id, t]));

  // Reconcile dangling project.next_action_task_id
  for (const p of projects) {
    if (!p.next_action_task_id) continue;
    const t = taskMap.get(p.next_action_task_id);
    const isOpen =
      t &&
      t.project_id === p.id &&
      t.deleted_at === null &&
      (t.status === TaskStatus.Todo || t.status === TaskStatus.InProgress);
    if (!isOpen) {
      p.next_action_task_id = null;
      changedFromLocal = true;
      changedFromRemote = true;
    }
  }

  const activity_records = Array.from(actMap.values()).sort((a, b) => b.created_at - a.created_at);

  return {
    snapshot: {
      projects,
      milestones,
      tasks,
      inbox_items: inboxRes.merged,
      activity_records,
      preferences: prefRes.merged,
    },
    conflictsResolved,
    changedFromLocal,
    changedFromRemote,
  };
}
