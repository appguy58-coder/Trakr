import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AttentionRole,
  InboxItemType,
  InboxProcessingStatus,
  MilestoneStatus,
  ProjectStatus,
  TaskStatus,
} from '../domain/types';
import { getDeletedItemsSummary, getProjectActivities } from '../domain/history';
import { getMsUntilNextLocalWeekBoundary, getWeekStartLocalMs } from '../domain/progress';
import { getSecondaryProjects } from '../domain/rules';
import { createEmptySnapshot } from './migrations';
import {
  archiveProjectMut,
  completeMilestoneMut,
  completeProjectMut,
  convertInboxToTaskMut,
  createInboxItemMut,
  createMilestoneMut,
  createProjectMut,
  createTaskMut,
  deleteInboxItemMut,
  deleteMilestoneMut,
  deleteTaskMut,
  restoreInboxItemMut,
  restoreMilestoneMut,
  restoreTaskMut,
  updateProjectMut,
  updateTaskMut,
} from './mutations';

test('project history includes moved tasks on both source and destination projects and records combined status + move updates', () => {
  let s = createEmptySnapshot();
  const projA = createProjectMut(s, { name: 'Alpha', desired_outcome: 'A' }, 100);
  s = projA.snapshot;
  const projB = createProjectMut(s, { name: 'Beta', desired_outcome: 'B' }, 110);
  s = projB.snapshot;

  const t1 = createTaskMut(s, { project_id: projA.project.id, title: 'Transfer me' }, 120);
  s = t1.snapshot;

  // Combined status + project change
  s = updateTaskMut(
    s,
    t1.task.id,
    { project_id: projB.project.id, status: TaskStatus.Completed },
    150
  ).snapshot;

  const at150 = s.activity_records.filter((a) => a.created_at === 150);
  assert.ok(at150.some((a) => a.event_type === 'task_status_changed'));
  assert.ok(at150.some((a) => a.event_type === 'task_moved'));

  const histA = getProjectActivities(projA.project.id, s.milestones, s.tasks, s.activity_records);
  const histB = getProjectActivities(projB.project.id, s.milestones, s.tasks, s.activity_records);

  assert.ok(histA.some((a) => a.event_type === 'task_moved' && a.entity_id === t1.task.id));
  assert.ok(histA.some((a) => a.event_type === 'task_status_changed' && a.entity_id === t1.task.id));
  assert.ok(histB.some((a) => a.event_type === 'task_moved' && a.entity_id === t1.task.id));
  assert.ok(histB.some((a) => a.event_type === 'task_status_changed' && a.entity_id === t1.task.id));

  // Move task during project completion remains visible in completed project's history
  const t2 = createTaskMut(s, { project_id: projA.project.id, title: 'Move on complete' }, 160);
  s = t2.snapshot;
  s = completeProjectMut(
    s,
    projA.project.id,
    { [t2.task.id]: { action: 'move', targetProjectId: projB.project.id } },
    200
  );
  const histAAfterComplete = getProjectActivities(
    projA.project.id,
    s.milestones,
    s.tasks,
    s.activity_records
  );
  assert.ok(histAAfterComplete.some((a) => a.event_type === 'task_moved' && a.entity_id === t2.task.id));

  // Soft-deleted task history remains visible on its project
  s = deleteTaskMut(s, t2.task.id, 250).snapshot;
  const histBAfterDelete = getProjectActivities(
    projB.project.id,
    s.milestones,
    s.tasks,
    s.activity_records
  );
  assert.ok(histBAfterDelete.some((a) => a.event_type === 'task_deleted' && a.entity_id === t2.task.id));
});

test('restore mutations recover deleted tasks, milestones, and Inbox items safely with validation', () => {
  let s = createEmptySnapshot();
  const p = createProjectMut(s, { name: 'Main', desired_outcome: 'Ship' }, 100);
  s = p.snapshot;
  const ms = createMilestoneMut(s, { project_id: p.project.id, name: 'Phase 1' }, 110);
  s = ms.snapshot;
  const t = createTaskMut(
    s,
    { project_id: p.project.id, milestone_id: ms.milestone.id, title: 'Build UI' },
    120
  );
  s = t.snapshot;

  // Complete task & milestone, delete task, restore task -> milestone returns to In progress if task is open
  s = updateTaskMut(s, t.task.id, { status: TaskStatus.Completed }, 130).snapshot;
  s = completeMilestoneMut(s, ms.milestone.id, 140);
  s = updateTaskMut(s, t.task.id, { status: TaskStatus.Todo }, 145).snapshot;
  // Milestone returned to InProgress, complete it again after deleting task
  s = deleteTaskMut(s, t.task.id, 150).snapshot;
  s = completeMilestoneMut(s, ms.milestone.id, 155);

  const summary1 = getDeletedItemsSummary(s);
  assert.equal(summary1.totalCount, 1);
  assert.equal(summary1.tasks[0].id, t.task.id);

  const restoredTask = restoreTaskMut(s, t.task.id, 160);
  s = restoredTask.snapshot;
  assert.equal(restoredTask.detachedFromMilestoneName, null);
  assert.deepEqual(restoredTask.returnedMilestoneNames, ['Phase 1']);
  assert.equal(s.milestones.find((m) => m.id === ms.milestone.id)?.status, MilestoneStatus.InProgress);

  // Deleting a milestone detaches tasks (including soft-deleted tasks) cleanly
  const t2 = createTaskMut(
    s,
    { project_id: p.project.id, milestone_id: ms.milestone.id, title: 'Orphaned later' },
    165
  );
  s = t2.snapshot;
  s = deleteTaskMut(s, t2.task.id, 170).snapshot;
  s = deleteMilestoneMut(s, ms.milestone.id, 175);
  assert.equal(s.tasks.find((x) => x.id === t2.task.id)?.milestone_id, null);

  // Restore task when a stale/merged deleted milestone_id is still attached -> detached explicitly
  const withStaleRef = {
    ...s,
    tasks: s.tasks.map((x) => (x.id === t2.task.id ? { ...x, milestone_id: ms.milestone.id } : x)),
  };
  const restoredDetached = restoreTaskMut(withStaleRef, t2.task.id, 180);
  s = restoredDetached.snapshot;
  assert.equal(restoredDetached.task.milestone_id, null);
  assert.equal(restoredDetached.detachedFromMilestoneName, 'Phase 1');

  // Restore milestone -> comes back cleanly with no invalid task links
  const restoredMs = restoreMilestoneMut(s, ms.milestone.id, 185);
  s = restoredMs.snapshot;
  assert.equal(restoredMs.milestone.deleted_at, null);
  assert.equal(s.tasks.find((x) => x.id === t2.task.id)?.milestone_id, null);

  // Inbox item restore preserves converted state safely
  const inbox = createInboxItemMut(s, { type: InboxItemType.Idea, content: 'Draft doc' }, 190);
  s = inbox.snapshot;
  const conv = convertInboxToTaskMut(s, inbox.item.id, { project_id: p.project.id }, 195);
  s = conv.snapshot;
  s = deleteInboxItemMut(s, inbox.item.id, 200);
  const restoredInbox = restoreInboxItemMut(s, inbox.item.id, 205);
  s = restoredInbox.snapshot;
  assert.equal(restoredInbox.item.deleted_at, null);
  assert.equal(restoredInbox.item.processing_status, InboxProcessingStatus.Converted);
  assert.equal(restoredInbox.item.converted_entity_id, conv.task.id);

  // Restoring task into Archived project is blocked
  const t3 = createTaskMut(s, { project_id: p.project.id, title: 'Archived guard' }, 210);
  s = deleteTaskMut(t3.snapshot, t3.task.id, 215).snapshot;
  s = archiveProjectMut(s, p.project.id, 220);
  assert.throws(() => restoreTaskMut(s, t3.task.id, 225), /archived project/i);
});

test('Secondary slot identity stays fixed after edits regardless of updated_at', () => {
  let s = createEmptySnapshot();
  const a = createProjectMut(
    s,
    { name: 'Violet', desired_outcome: 'V', status: ProjectStatus.Active, attention_role: AttentionRole.Secondary },
    100
  );
  s = a.snapshot;
  const b = createProjectMut(
    s,
    { name: 'Lime', desired_outcome: 'L', status: ProjectStatus.Active, attention_role: AttentionRole.Secondary },
    200
  );
  s = b.snapshot;

  s = updateProjectMut(s, a.project.id, { notes: 'Edited much later' }, 999999);
  const ordered = getSecondaryProjects(s.projects);
  assert.equal(ordered[0].id, a.project.id);
  assert.equal(ordered[0].attention_slot, 1);
  assert.equal(ordered[1].id, b.project.id);
  assert.equal(ordered[1].attention_slot, 2);
});

test('getMsUntilNextLocalWeekBoundary points precisely to next local Monday 00:00', () => {
  const sample = new Date(2026, 11, 27, 23, 50, 0, 0).getTime(); // Sunday 23:50 local
  const ms = getMsUntilNextLocalWeekBoundary(sample);
  const nextWeekStart = getWeekStartLocalMs(sample + ms);
  assert.equal(nextWeekStart, new Date(2026, 11, 28, 0, 0, 0, 0).getTime());
  assert.equal(ms, 10 * 60 * 1000);
});
