import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AttentionRole,
  CURRENT_SCHEMA_VERSION,
  InboxItemType,
  InboxProcessingStatus,
  Priority,
  ProjectStatus,
  TaskStatus,
} from '../domain/types';
import { createBackupPayload, validateBackupJson } from '../domain/backup';
import { countWeeklyCompletedTasks, getWeekStartLocalMs } from '../domain/progress';
import {
  createEmptySnapshot,
  migrateSnapshot,
  unwrapAndMigrateStoredData,
  wrapSnapshotEnvelope,
} from './migrations';
import {
  archiveProjectMut,
  completeProjectMut,
  convertInboxToProjectMut,
  convertInboxToTaskMut,
  createInboxItemMut,
  createMilestoneMut,
  createProjectMut,
  createTaskMut,
  deleteMilestoneMut,
  deleteTaskMut,
  getWeeklyTarget,
  reopenProjectMut,
  reorderTaskMut,
  setPreferenceMut,
  updateTaskMut,
} from './mutations';

test('reorderTaskMut reorders only siblings in the same milestone or standalone group', () => {
  let s = createEmptySnapshot();
  const p = createProjectMut(s, {
    name: 'Portfolio',
    desired_outcome: 'Ship it',
    priority: Priority.High,
    status: ProjectStatus.Active,
    attention_role: AttentionRole.Main,
  });
  s = p.snapshot;

  const ms = createMilestoneMut(s, { project_id: p.project.id, name: 'Build' });
  s = ms.snapshot;

  const t1 = createTaskMut(s, { project_id: p.project.id, milestone_id: ms.milestone.id, title: 'A' }, 100);
  s = t1.snapshot;
  const t2 = createTaskMut(s, { project_id: p.project.id, milestone_id: ms.milestone.id, title: 'B' }, 200);
  s = t2.snapshot;
  const t3 = createTaskMut(s, { project_id: p.project.id, milestone_id: ms.milestone.id, title: 'C' }, 300);
  s = t3.snapshot;
  const standalone = createTaskMut(s, { project_id: p.project.id, milestone_id: null, title: 'Solo' }, 400);
  s = standalone.snapshot;

  // Move C up -> [A, C, B]
  s = reorderTaskMut(s, t3.task.id, 'up', 500);
  const ordered = s.tasks
    .filter((t) => t.milestone_id === ms.milestone.id && t.deleted_at === null)
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at)
    .map((t) => t.title);
  assert.deepEqual(ordered, ['A', 'C', 'B']);

  // Move A up at boundary -> unchanged
  const unchanged = reorderTaskMut(s, t1.task.id, 'up', 600);
  const orderedAfterBoundary = unchanged.tasks
    .filter((t) => t.milestone_id === ms.milestone.id && t.deleted_at === null)
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at)
    .map((t) => t.title);
  assert.deepEqual(orderedAfterBoundary, ['A', 'C', 'B']);

  // Standalone task sort_order untouched
  const soloAfter = s.tasks.find((t) => t.id === standalone.task.id);
  assert.equal(soloAfter?.sort_order, 0);
});

test('migrateSnapshot upgrades legacy v0 data non-destructively and rejects future versions', () => {
  const legacyV0 = {
    projects: [
      {
        id: 'p1',
        name: 'Archived Book',
        desired_outcome: 'Finish draft',
        priority: Priority.Low,
        status: ProjectStatus.Archived,
        attention_role: AttentionRole.None,
        created_at: 1,
        updated_at: 2,
      },
    ],
    milestones: [
      {
        id: 'm1',
        project_id: 'p1',
        name: 'Chapter 1',
        status: 'not_started',
        created_at: 1,
        updated_at: 2,
        deleted_at: 99,
      },
    ],
    tasks: [
      {
        id: 't1',
        project_id: 'p1',
        title: 'Outline',
        priority: Priority.Medium,
        status: TaskStatus.Completed,
        created_at: 1,
        updated_at: 2,
      },
    ],
  };

  const migrated = unwrapAndMigrateStoredData(legacyV0);
  assert.equal(migrated.migrated, true);
  assert.equal(migrated.schema_version, CURRENT_SCHEMA_VERSION);
  assert.equal(migrated.snapshot.projects.length, 1);
  assert.equal(migrated.snapshot.projects[0].status, ProjectStatus.Archived);
  assert.equal(migrated.snapshot.projects[0].attention_slot, null);
  assert.equal(migrated.snapshot.projects[0].next_action_task_id, null);
  assert.equal(migrated.snapshot.milestones[0].deleted_at, 99);
  assert.equal(migrated.snapshot.tasks[0].sort_order, 0);
  assert.deepEqual(migrated.snapshot.inbox_items, []);
  assert.deepEqual(migrated.snapshot.activity_records, []);
  assert.deepEqual(migrated.snapshot.preferences, []);

  // Idempotent when already wrapped at v1
  const env = wrapSnapshotEnvelope(migrated.snapshot, 1234);
  const second = unwrapAndMigrateStoredData(env);
  assert.equal(second.migrated, false);
  assert.equal(second.schema_version, CURRENT_SCHEMA_VERSION);

  // Future schema version throws loudly
  assert.throws(
    () =>
      unwrapAndMigrateStoredData({
        schema_version: CURRENT_SCHEMA_VERSION + 1,
        updated_at: 1234,
        snapshot: createEmptySnapshot(),
      }),
    /newer than this app supports/i
  );
});

test('backup round-trip preserves archived projects, soft-deleted items, inbox conversions, and preferences', () => {
  let s = createEmptySnapshot();
  s = setPreferenceMut(s, 'weekly_task_target', '9');

  const pActive = createProjectMut(s, {
    name: 'Active App',
    desired_outcome: 'Launch MVP',
    priority: Priority.High,
    status: ProjectStatus.Active,
    attention_role: AttentionRole.Main,
  });
  s = pActive.snapshot;

  const pDone = createProjectMut(s, {
    name: 'Finished Guide',
    desired_outcome: 'Publish guide',
    priority: Priority.Medium,
    status: ProjectStatus.Active,
    attention_role: AttentionRole.None,
  });
  s = pDone.snapshot;
  s = completeProjectMut(s, pDone.project.id, {}, 500);
  s = archiveProjectMut(s, pDone.project.id, 600);

  const ms = createMilestoneMut(s, { project_id: pActive.project.id, name: 'Old MS' });
  s = ms.snapshot;
  s = deleteMilestoneMut(s, ms.milestone.id, 700);

  const t = createTaskMut(s, { project_id: pActive.project.id, title: 'Deleted task' });
  s = t.snapshot;
  s = deleteTaskMut(s, t.task.id, 800).snapshot;

  const idea = createInboxItemMut(s, {
    type: InboxItemType.Idea,
    content: 'Write launch notes',
  });
  s = idea.snapshot;
  s = convertInboxToTaskMut(s, idea.item.id, { project_id: pActive.project.id }, 900).snapshot;

  const json = JSON.stringify(createBackupPayload(s, 1000));
  const validated = validateBackupJson(json);
  assert.equal(validated.ok, true);
  if (!validated.ok) return;

  const restored = migrateSnapshot(validated.payload.tables, validated.payload.schema_version).snapshot;
  assert.equal(getWeeklyTarget(restored), 9);
  assert.equal(restored.projects.find((p) => p.id === pDone.project.id)?.status, ProjectStatus.Archived);
  assert.equal(restored.projects.find((p) => p.id === pDone.project.id)?.completed_at, 500);
  assert.equal(restored.milestones.find((m) => m.id === ms.milestone.id)?.deleted_at, 700);
  assert.equal(restored.tasks.find((task) => task.id === t.task.id)?.deleted_at, 800);
  assert.equal(
    restored.inbox_items.find((i) => i.id === idea.item.id)?.processing_status,
    InboxProcessingStatus.Converted
  );
});

test('Inbox conversions preserve original text and prevent duplicate conversions', () => {
  let s = createEmptySnapshot();
  const p = createProjectMut(s, {
    name: 'Studio',
    desired_outcome: 'Ship audio pack',
    priority: Priority.High,
    status: ProjectStatus.Active,
    attention_role: AttentionRole.Main,
  });
  s = p.snapshot;

  const idea = createInboxItemMut(s, { type: InboxItemType.Idea, content: 'Record synth pad' });
  s = idea.snapshot;
  const conv1 = convertInboxToTaskMut(s, idea.item.id, { project_id: p.project.id });
  s = conv1.snapshot;
  const inboxAfter1 = s.inbox_items.find((i) => i.id === idea.item.id);
  assert.equal(inboxAfter1?.content, 'Record synth pad');
  assert.equal(inboxAfter1?.processing_status, InboxProcessingStatus.Converted);
  assert.equal(inboxAfter1?.converted_entity_id, conv1.task.id);

  const conv2 = convertInboxToTaskMut(s, idea.item.id, { project_id: p.project.id });
  assert.equal(conv2.alreadyConverted, true);
  assert.equal(conv2.task.id, conv1.task.id);
  assert.equal(conv2.snapshot.tasks.length, 1);

  const prop = createInboxItemMut(s, { type: InboxItemType.Proposal, content: 'Vinyl reissue' });
  s = prop.snapshot;
  const propConv1 = convertInboxToProjectMut(s, prop.item.id, {
    desired_outcome: 'Press 200 copies',
  });
  s = propConv1.snapshot;
  assert.equal(propConv1.project.status, ProjectStatus.Planned);
  assert.equal(propConv1.project.attention_role, AttentionRole.None);

  const propConv2 = convertInboxToProjectMut(s, prop.item.id, {
    desired_outcome: 'Press 200 copies',
  });
  assert.equal(propConv2.alreadyConverted, true);
  assert.equal(propConv2.project.id, propConv1.project.id);
});

test('reopening a completed project clears completed_at and preserves tasks', () => {
  let s = createEmptySnapshot();
  const p = createProjectMut(s, {
    name: 'Garden',
    desired_outcome: 'Build raised beds',
    priority: Priority.Medium,
    status: ProjectStatus.Active,
    attention_role: AttentionRole.Secondary,
  });
  s = p.snapshot;
  const t = createTaskMut(s, { project_id: p.project.id, title: 'Buy cedar planks' });
  s = t.snapshot;
  s = updateTaskMut(s, t.task.id, { status: TaskStatus.Completed }).snapshot;
  s = completeProjectMut(s, p.project.id, {}, 2000);
  s = reopenProjectMut(s, p.project.id, 3000);

  const reopened = s.projects.find((proj) => proj.id === p.project.id);
  assert.equal(reopened?.status, ProjectStatus.Active);
  assert.equal(reopened?.attention_role, AttentionRole.None);
  assert.equal(reopened?.completed_at, null);
  assert.equal(s.tasks.filter((task) => task.project_id === p.project.id).length, 1);
});

test('weekly target clamps to 1..50 and counts over-target completions accurately', () => {
  let s = createEmptySnapshot();
  s = setPreferenceMut(s, 'weekly_task_target', '0');
  assert.equal(getWeeklyTarget(s), 1);

  s = setPreferenceMut(s, 'weekly_task_target', '120');
  assert.equal(getWeeklyTarget(s), 50);

  s = setPreferenceMut(s, 'weekly_task_target', '6');
  assert.equal(getWeeklyTarget(s), 6);

  const p = createProjectMut(s, {
    name: 'Writing',
    desired_outcome: 'Finish essays',
    priority: Priority.High,
    status: ProjectStatus.Active,
    attention_role: AttentionRole.Main,
  });
  s = p.snapshot;

  const weekStart = getWeekStartLocalMs(new Date('2026-12-16T12:00:00Z').getTime());
  for (let i = 0; i < 7; i++) {
    const t = createTaskMut(s, { project_id: p.project.id, title: `Essay ${i}` }, weekStart + 1000 + i);
    s = updateTaskMut(t.snapshot, t.task.id, { status: TaskStatus.Completed }, weekStart + 5000 + i).snapshot;
  }

  const completed = countWeeklyCompletedTasks(s.tasks, weekStart + 10000);
  assert.equal(completed, 7);
});
