import assert from 'node:assert/strict';
import test from 'node:test';
import { CommitQueue } from './commitQueue';
import { createEmptySnapshot } from './migrations';
import {
  createMilestoneMut,
  createProjectMut,
  createTaskMut,
  deleteMilestoneMut,
  deleteTaskMut,
  restoreMilestoneMut,
  restoreTaskMut,
  setProjectNextActionMut,
} from './mutations';
import { mergeSnapshotsLWW } from '../domain/sync';
import { AttentionRole, Priority, ProjectStatus, TaskStatus } from '../domain/types';

test('CommitQueue isolates thrown mutations and non-conflict save errors without corrupting revision', async () => {
  const initial = createEmptySnapshot();
  const committed: number[] = [];
  let failNextSave = false;

  const queue = new CommitQueue({
    initialSnapshot: initial,
    initialRevision: 3,
    save: async (_snap, _rev, expectedRev) => {
      if (failNextSave) {
        failNextSave = false;
        throw new Error('QuotaExceededError');
      }
      committed.push(expectedRev);
    },
  });

  // 1. Mutation callback throws before save runs
  const throwOutcome = await queue.enqueue(() => {
    throw new Error('Validation failed');
  });
  assert.equal(throwOutcome.ok, false);
  assert.match(throwOutcome.error?.message ?? '', /Validation failed/);
  assert.equal(queue.getRevision(), 3);
  assert.equal(committed.length, 0);

  // 2. Non-conflict storage failure leaves state & revision intact
  failNextSave = true;
  const saveFailOutcome = await queue.enqueue((latest) => {
    const next = createProjectMut(
      latest,
      { name: 'Should Roll Back', desired_outcome: 'Keep intact', priority: Priority.Medium },
      1000
    ).snapshot;
    return { snapshot: next };
  });
  assert.equal(saveFailOutcome.ok, false);
  assert.equal(saveFailOutcome.conflict, undefined);
  assert.match(saveFailOutcome.error?.message ?? '', /QuotaExceededError/);
  assert.equal(queue.getRevision(), 3);
  assert.equal(queue.getSnapshot().projects.length, 0);

  // 3. Subsequent mutation still succeeds against committed revision 3
  const okOutcome = await queue.enqueue((latest) => {
    const res = createProjectMut(
      latest,
      { name: 'Survives Errors', desired_outcome: 'Queue healthy', priority: Priority.High },
      2000
    );
    return { snapshot: res.snapshot, value: res.project.id };
  });
  assert.equal(okOutcome.ok, true);
  assert.equal(okOutcome.revision, 4);
  assert.equal(queue.getRevision(), 4);
  assert.deepEqual(committed, [3]);
  assert.equal(queue.getSnapshot().projects.length, 1);
  assert.equal(queue.getSnapshot().projects[0].name, 'Survives Errors');
});

test('milestone soft-delete detaches tasks safely and deleting next action clears project pointer', () => {
  let snap = createEmptySnapshot();
  const created = createProjectMut(
    snap,
    {
      name: 'Reliability Project',
      desired_outcome: 'Zero orphans',
      priority: Priority.High,
      status: ProjectStatus.Active,
      attention_role: AttentionRole.Main,
    },
    1000
  );
  snap = created.snapshot;
  const projectId = created.project.id;

  const ms = createMilestoneMut(snap, { project_id: projectId, name: 'Phase 1' }, 1100);
  snap = ms.snapshot;
  const milestoneId = ms.milestone.id;

  const t1 = createTaskMut(
    snap,
    {
      project_id: projectId,
      title: 'Primary task',
      milestone_id: milestoneId,
      priority: Priority.High,
    },
    1200
  );
  snap = t1.snapshot;
  const t2 = createTaskMut(
    snap,
    {
      project_id: projectId,
      title: 'Sibling task',
      milestone_id: milestoneId,
      priority: Priority.Medium,
    },
    1300
  );
  snap = t2.snapshot;
  snap = setProjectNextActionMut(snap, projectId, t1.task.id, 1400);

  // Deleting milestone keeps tasks intact inside project (detached from milestone)
  snap = deleteMilestoneMut(snap, milestoneId, 1500);
  assert.equal(snap.milestones[0].deleted_at, 1500);
  assert.equal(snap.tasks.filter((t) => t.deleted_at === null).length, 2);
  assert.ok(snap.tasks.every((t) => t.milestone_id === null));

  // Deleting the next-action task clears next_action_task_id and preserves sibling
  const delTask = deleteTaskMut(snap, t1.task.id, 1600);
  snap = delTask.snapshot;
  assert.deepEqual(delTask.nextActionClearedProjectIds, [projectId]);
  assert.equal(snap.projects[0].next_action_task_id, null);
  assert.equal(snap.tasks.find((t) => t.id === t2.task.id)?.deleted_at, null);

  // Restoring milestone and task brings both back cleanly
  snap = restoreMilestoneMut(snap, milestoneId, 1700).snapshot;
  snap = restoreTaskMut(snap, t1.task.id, 1800).snapshot;
  assert.equal(snap.milestones[0].deleted_at, null);
  assert.equal(snap.tasks.find((t) => t.id === t1.task.id)?.deleted_at, null);
});

test('mergeSnapshotsLWW clears attention role on archived/completed projects and honors newer soft-delete', () => {
  const local = createEmptySnapshot();
  const created = createProjectMut(
    local,
    {
      name: 'Main Active',
      desired_outcome: 'Ship safely',
      priority: Priority.High,
      status: ProjectStatus.Active,
      attention_role: AttentionRole.Main,
    },
    1000
  );
  let base = created.snapshot;
  const projectId = created.project.id;
  const taskRes = createTaskMut(
    base,
    { project_id: projectId, title: 'Tracked task', priority: Priority.Medium },
    1100
  );
  base = setProjectNextActionMut(taskRes.snapshot, projectId, taskRes.task.id, 1200);

  // Remote archives the project (newer timestamp) and soft-deletes the task
  const remote = structuredClone(base);
  remote.projects[0] = {
    ...remote.projects[0],
    status: ProjectStatus.Archived,
    attention_role: AttentionRole.Main, // stale role from buggy/older client
    attention_slot: null,
    archived_at: 3000,
    updated_at: 3000,
  };
  remote.tasks[0] = {
    ...remote.tasks[0],
    status: TaskStatus.Todo,
    deleted_at: 3000,
    updated_at: 3000,
  };

  const merged = mergeSnapshotsLWW(base, remote, 3500, (s) => `act_${s}`);
  assert.equal(merged.snapshot.projects[0].status, ProjectStatus.Archived);
  assert.equal(merged.snapshot.projects[0].attention_role, AttentionRole.None);
  assert.equal(merged.snapshot.projects[0].attention_slot, null);
  assert.equal(merged.snapshot.projects[0].next_action_task_id, null);
  assert.equal(merged.snapshot.tasks[0].deleted_at, 3000);
});
