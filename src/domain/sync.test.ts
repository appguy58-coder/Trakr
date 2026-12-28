import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AttentionRole,
  Priority,
  type Project,
  ProjectStatus,
  type Task,
  TaskStatus,
  type TrakrSnapshot,
} from './types';
import { diffSnapshots, hasMeaningfulData, mergeSnapshotsLWW } from './sync';

function emptySnapshot(): TrakrSnapshot {
  return {
    projects: [],
    milestones: [],
    tasks: [],
    inbox_items: [],
    activity_records: [],
    preferences: [],
  };
}

function makeProject(overrides: Partial<Project>): Project {
  return {
    id: 'p1',
    name: 'Project 1',
    description: null,
    desired_outcome: 'Ship it',
    priority: Priority.Medium,
    status: ProjectStatus.Active,
    attention_role: AttentionRole.None,
    attention_slot: null,
    start_date: null,
    deadline: null,
    next_action_task_id: null,
    notes: null,
    created_at: 1000,
    updated_at: 1000,
    completed_at: null,
    archived_at: null,
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: 't1',
    project_id: 'p1',
    milestone_id: null,
    title: 'Task 1',
    description: null,
    priority: Priority.Medium,
    status: TaskStatus.Todo,
    sort_order: 0,
    scheduled_at: null,
    due_at: null,
    notes: null,
    created_at: 1000,
    updated_at: 1000,
    completed_at: null,
    deleted_at: null,
    ...overrides,
  };
}

test('diffSnapshots returns only created or changed records and skips no-ops', () => {
  const base = emptySnapshot();
  base.projects.push(makeProject({ id: 'p1', name: 'Alpha' }));
  base.tasks.push(makeTask({ id: 't1', project_id: 'p1', title: 'Write specs' }));

  const sameDiff = diffSnapshots(base, structuredClone(base));
  assert.equal(sameDiff.totalCount, 0);

  const next = structuredClone(base);
  next.tasks[0].title = 'Write final specs';
  next.tasks[0].updated_at = 2000;
  next.tasks.push(makeTask({ id: 't2', project_id: 'p1', title: 'Review' }));

  const diff = diffSnapshots(base, next);
  assert.equal(diff.projects.length, 0);
  assert.equal(diff.tasks.length, 2);
  assert.equal(diff.totalCount, 2);
});

test('mergeSnapshotsLWW chooses newer edit per record and preserves non-overlapping items', () => {
  const local = emptySnapshot();
  local.projects.push(makeProject({ id: 'p1', name: 'Local older', updated_at: 1000 }));
  local.tasks.push(makeTask({ id: 't-local', project_id: 'p1', title: 'Local task' }));

  const remote = emptySnapshot();
  remote.projects.push(makeProject({ id: 'p1', name: 'Remote newer', updated_at: 5000 }));
  remote.tasks.push(makeTask({ id: 't-remote', project_id: 'p1', title: 'Remote task' }));

  const merged = mergeSnapshotsLWW(local, remote, 6000);
  assert.equal(merged.snapshot.projects[0].name, 'Remote newer');
  assert.equal(merged.snapshot.tasks.length, 2);
  assert.equal(merged.changedFromLocal, true);
  assert.equal(merged.changedFromRemote, true);
  assert.equal(merged.conflictsResolved, 0);
});

test('mergeSnapshotsLWW resolves two offline Main projects cleanly with activity log', () => {
  const local = emptySnapshot();
  local.projects.push(
    makeProject({ id: 'pA', name: 'Alpha', attention_role: AttentionRole.Main, updated_at: 2000 })
  );

  const remote = emptySnapshot();
  remote.projects.push(
    makeProject({ id: 'pB', name: 'Beta', attention_role: AttentionRole.Main, updated_at: 4000 })
  );

  const res = mergeSnapshotsLWW(local, remote, 5000, (s) => `act_${s}`);
  const mainList = res.snapshot.projects.filter((p) => p.attention_role === AttentionRole.Main);
  assert.equal(mainList.length, 1);
  assert.equal(mainList[0].id, 'pB');
  assert.equal(res.conflictsResolved, 1);
  assert.equal(
    res.snapshot.activity_records.some((a) => a.event_type === 'sync_conflict_resolved'),
    true
  );
});

test('mergeSnapshotsLWW limits Secondary projects to 2 and assigns unique slots 1 and 2', () => {
  const local = emptySnapshot();
  local.projects.push(
    makeProject({
      id: 's1',
      name: 'One',
      attention_role: AttentionRole.Secondary,
      attention_slot: 1,
      updated_at: 5000,
    }),
    makeProject({
      id: 's2',
      name: 'Two',
      attention_role: AttentionRole.Secondary,
      attention_slot: 1,
      updated_at: 4000,
    })
  );

  const remote = emptySnapshot();
  remote.projects.push(
    makeProject({
      id: 's3',
      name: 'Three',
      attention_role: AttentionRole.Secondary,
      attention_slot: 2,
      updated_at: 2000,
    })
  );

  const res = mergeSnapshotsLWW(local, remote, 6000, (s) => `act_${s}`);
  const kept = res.snapshot.projects.filter((p) => p.attention_role === AttentionRole.Secondary);
  assert.equal(kept.length, 2);
  const slots = kept.map((p) => p.attention_slot).sort();
  assert.deepEqual(slots, [1, 2]);
  const s3 = res.snapshot.projects.find((p) => p.id === 's3');
  assert.equal(s3?.attention_role, AttentionRole.None);
  assert.equal(s3?.attention_slot, null);
});

test('mergeSnapshotsLWW clears dangling next_action_task_id after task completion', () => {
  const local = emptySnapshot();
  local.projects.push(makeProject({ id: 'p1', next_action_task_id: 't1', updated_at: 2000 }));
  local.tasks.push(makeTask({ id: 't1', project_id: 'p1', status: TaskStatus.Todo, updated_at: 1000 }));

  const remote = emptySnapshot();
  remote.tasks.push(
    makeTask({ id: 't1', project_id: 'p1', status: TaskStatus.Completed, completed_at: 3000, updated_at: 3000 })
  );

  const res = mergeSnapshotsLWW(local, remote, 4000);
  assert.equal(res.snapshot.projects[0].next_action_task_id, null);
});

test('hasMeaningfulData ignores empty snapshots with only preferences', () => {
  const snap = emptySnapshot();
  snap.preferences.push({ key: 'onboarding_seen', value: 'true', updated_at: 1000 });
  assert.equal(hasMeaningfulData(snap), false);

  snap.projects.push(makeProject({ id: 'p1' }));
  assert.equal(hasMeaningfulData(snap), true);
});
