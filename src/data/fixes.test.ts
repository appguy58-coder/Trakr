import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AttentionRole,
  CANONICAL_CHECKSUM_ALGORITHM,
  CURRENT_SCHEMA_VERSION,
  InboxItemType,
  InboxProcessingStatus,
  MilestoneStatus,
  Priority,
  ProjectStatus,
  TaskStatus,
} from '../domain/types';
import {
  applySetMainProject,
  applySetSecondaryProject,
  getSecondaryProjects,
  isValidDateOnly,
} from '../domain/rules';
import {
  canonicalJsonStringify,
  computeChecksum,
  createBackupPayload,
  validateBackupJson,
} from '../domain/backup';
import { createEmptySnapshot, unwrapAndMigrateStoredData } from './migrations';
import { CommitQueue } from './commitQueue';
import { loadSnapshotWithMeta, saveSnapshotAtomic } from './storage';
import {
  archiveInboxItemMut,
  archiveProjectMut,
  completeProjectMut,
  convertInboxToProjectMut,
  convertInboxToTaskMut,
  createInboxItemMut,
  createMilestoneMut,
  createProjectMut,
  createTaskMut,
  deleteInboxItemMut,
  deleteTaskMut,
  setMainProjectMut,
  setSecondaryProjectMut,
  updateInboxReminderMut,
  updateProjectMut,
  updateTaskMut,
} from './mutations';

test('CommitQueue serializes concurrent edits and retries safely against latest state', async () => {
  let s = createEmptySnapshot();
  const p = createProjectMut(s, {
    name: 'Focus',
    desired_outcome: 'Ship',
    status: ProjectStatus.Active,
    attention_role: AttentionRole.Main,
  });
  s = p.snapshot;
  const t1 = createTaskMut(s, { project_id: p.project.id, title: 'Task 1' });
  s = t1.snapshot;
  const t2 = createTaskMut(s, { project_id: p.project.id, title: 'Task 2' });
  s = t2.snapshot;

  const saves: number[] = [];
  let failOnce = true;

  const queue = new CommitQueue({
    initialSnapshot: s,
    initialRevision: 1,
    save: async (_snap, rev) => {
      await new Promise((r) => setTimeout(r, rev === 2 ? 15 : 5));
      if (rev === 3 && failOnce) {
        failOnce = false;
        throw new Error('Disk full');
      }
      saves.push(rev);
    },
  });

  // Fire two concurrent task toggles — both must be preserved
  const p1 = queue.enqueue((latest) => ({
    snapshot: updateTaskMut(latest, t1.task.id, { status: TaskStatus.Completed }).snapshot,
  }));
  const p2 = queue.enqueue((latest) => ({
    snapshot: updateTaskMut(latest, t2.task.id, { status: TaskStatus.Completed }).snapshot,
  }));

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, false);
  assert.equal(queue.getSnapshot().tasks.find((t) => t.id === t1.task.id)?.status, TaskStatus.Completed);
  assert.equal(queue.getSnapshot().tasks.find((t) => t.id === t2.task.id)?.status, TaskStatus.Todo);

  // Commit a third change while task 2 is still failed
  const r3 = await queue.enqueue((latest) => ({
    snapshot: updateProjectMut(latest, p.project.id, { notes: 'New note' }),
  }));
  assert.equal(r3.ok, true);

  // Retry task 2 against latest state — must keep both Task 1 AND 'New note'
  const retry2 = await queue.enqueue((latest) => ({
    snapshot: updateTaskMut(latest, t2.task.id, { status: TaskStatus.Completed }).snapshot,
  }));
  assert.equal(retry2.ok, true);
  assert.equal(queue.getSnapshot().tasks.find((t) => t.id === t1.task.id)?.status, TaskStatus.Completed);
  assert.equal(queue.getSnapshot().tasks.find((t) => t.id === t2.task.id)?.status, TaskStatus.Completed);
  assert.equal(queue.getSnapshot().projects.find((x) => x.id === p.project.id)?.notes, 'New note');
  assert.equal(saves.length, 3);
});

test('storage fails loudly without silent fallback when IndexedDB is unavailable', async () => {
  await assert.rejects(() => loadSnapshotWithMeta(), /IndexedDB is unavailable/i);
  await assert.rejects(() => saveSnapshotAtomic(createEmptySnapshot(), 1), /IndexedDB is unavailable/i);
});

test('v1 -> v2 migration assigns deterministic Secondary slots, strips notification fields, and rejects corruption', () => {
  const v1Envelope = {
    schema_version: 1,
    updated_at: 1000,
    snapshot: {
      projects: [
        {
          id: 'p-late',
          name: 'Second',
          description: null,
          desired_outcome: 'Done',
          priority: Priority.Medium,
          status: ProjectStatus.Active,
          attention_role: AttentionRole.Secondary,
          start_date: null,
          deadline: null,
          next_action_task_id: null,
          notes: null,
          created_at: 200,
          updated_at: 200,
          completed_at: null,
          archived_at: null,
        },
        {
          id: 'p-early',
          name: 'First',
          description: null,
          desired_outcome: 'Done',
          priority: Priority.Medium,
          status: ProjectStatus.Active,
          attention_role: AttentionRole.Secondary,
          start_date: null,
          deadline: null,
          next_action_task_id: null,
          notes: null,
          created_at: 100,
          updated_at: 999,
          completed_at: null,
          archived_at: null,
        },
      ],
      milestones: [],
      tasks: [],
      inbox_items: [
        {
          id: 'i1',
          type: InboxItemType.Reminder,
          content: 'Check mail',
          project_id: null,
          remind_at: 5000,
          notification_enabled: true,
          notification_state: 'scheduled',
          processing_status: InboxProcessingStatus.Unprocessed,
          converted_entity_type: null,
          converted_entity_id: null,
          created_at: 100,
          updated_at: 100,
          deleted_at: null,
        },
      ],
      activity_records: [],
      preferences: [],
    },
  };

  const res = unwrapAndMigrateStoredData(v1Envelope);
  assert.equal(res.migrated, true);
  assert.equal(res.schema_version, CURRENT_SCHEMA_VERSION);
  assert.equal(res.snapshot.projects.find((p) => p.id === 'p-early')?.attention_slot, 1);
  assert.equal(res.snapshot.projects.find((p) => p.id === 'p-late')?.attention_slot, 2);
  assert.equal(res.snapshot.inbox_items[0].remind_at, 5000);
  assert.equal('notification_enabled' in (res.snapshot.inbox_items[0] as unknown as Record<string, unknown>), false);
  assert.equal('notification_state' in (res.snapshot.inbox_items[0] as unknown as Record<string, unknown>), false);

  // Corrupt root and non-array table throw loudly instead of resetting
  assert.throws(() => unwrapAndMigrateStoredData('corrupt'), /corrupted/i);
  assert.throws(
    () =>
      unwrapAndMigrateStoredData({
        schema_version: 2,
        updated_at: 1,
        snapshot: { ...createEmptySnapshot(), projects: 'not-an-array' },
      }),
    /expected an array/i
  );
});

test('Secondary slot positions stay stable after editing a Secondary project', () => {
  let s = createEmptySnapshot();
  const a = createProjectMut(s, {
    name: 'Alpha',
    desired_outcome: 'Ship A',
    status: ProjectStatus.Active,
    attention_role: AttentionRole.Secondary,
  }, 100);
  s = a.snapshot;
  const b = createProjectMut(s, {
    name: 'Beta',
    desired_outcome: 'Ship B',
    status: ProjectStatus.Active,
    attention_role: AttentionRole.Secondary,
  }, 200);
  s = b.snapshot;

  assert.deepEqual(getSecondaryProjects(s.projects).map((p) => [p.name, p.attention_slot]), [
    ['Alpha', 1],
    ['Beta', 2],
  ]);

  // Edit Alpha much later — slot order must NOT swap
  s = updateProjectMut(s, a.project.id, { notes: 'Updated notes' }, 99999);
  assert.deepEqual(getSecondaryProjects(s.projects).map((p) => [p.name, p.attention_slot]), [
    ['Alpha', 1],
    ['Beta', 2],
  ]);

  // Replacing slot 1 assigns slot 1 to the newcomer
  const c = createProjectMut(s, {
    name: 'Gamma',
    desired_outcome: 'Ship C',
    status: ProjectStatus.Active,
    attention_role: AttentionRole.None,
  }, 300);
  const replaced = applySetSecondaryProject(c.snapshot.projects, c.project.id, 400, {
    displaceSecondaryId: a.project.id,
  });
  assert.deepEqual(getSecondaryProjects(replaced.projects).map((p) => [p.name, p.attention_slot]), [
    ['Gamma', 1],
    ['Beta', 2],
  ]);
  assert.equal(replaced.projects.find((p) => p.id === a.project.id)?.attention_slot, null);
});

test('backup validation catches invalid dates, duplicate IDs, orphan FKs, and bad next actions', () => {
  let s = createEmptySnapshot();
  const p = createProjectMut(s, {
    name: 'Core',
    desired_outcome: 'Launch',
    status: ProjectStatus.Active,
    attention_role: AttentionRole.Main,
  });
  s = p.snapshot;
  const t = createTaskMut(s, {
    project_id: p.project.id,
    title: 'Ship',
    setAsNextAction: true,
  });
  s = t.snapshot;

  const makeTamperedPayload = (tables: unknown) => {
    const body = {
      format_version: 1,
      schema_version: CURRENT_SCHEMA_VERSION,
      exported_at: 1000,
      checksum: computeChecksum(JSON.stringify(tables)),
      tables,
    };
    return JSON.stringify(body);
  };

  // Invalid calendar date
  const badDate = {
    ...s,
    projects: [{ ...s.projects[0], deadline: '2026-02-30' }],
  };
  assert.equal(validateBackupJson(makeTamperedPayload(badDate)).ok, false);
  assert.equal(isValidDateOnly('2024-02-29'), true);
  assert.equal(isValidDateOnly('2026-02-29'), false);

  // Orphan milestone project_id
  const orphanMs = {
    ...s,
    milestones: [
      {
        id: 'm-orphan',
        project_id: 'missing',
        name: 'Ghost',
        description: null,
        completion_criteria: null,
        target_date: null,
        sort_order: 0,
        status: MilestoneStatus.NotStarted,
        created_at: 1,
        updated_at: 1,
        completed_at: null,
        deleted_at: null,
      },
    ],
  };
  assert.equal(validateBackupJson(makeTamperedPayload(orphanMs)).ok, false);

  // Next action pointing to completed task
  const closedNext = {
    ...s,
    tasks: [{ ...s.tasks[0], status: TaskStatus.Completed, completed_at: 2 }],
  };
  assert.equal(validateBackupJson(makeTamperedPayload(closedNext)).ok, false);

  // Duplicate task IDs
  const dupTasks = {
    ...s,
    tasks: [s.tasks[0], { ...s.tasks[0] }],
  };
  assert.equal(validateBackupJson(makeTamperedPayload(dupTasks)).ok, false);

  // Valid round-trip still passes
  assert.equal(validateBackupJson(JSON.stringify(createBackupPayload(s, 1000))).ok, true);
});

test('lifecycle guards block adding milestones, tasks, moves, or inbox links to Completed or Archived projects', () => {
  let s = createEmptySnapshot();
  const active = createProjectMut(s, { name: 'Active', desired_outcome: 'Go' });
  s = active.snapshot;
  const completed = createProjectMut(s, { name: 'Done', desired_outcome: 'Finish' });
  s = completeProjectMut(completed.snapshot, completed.project.id, {}, 200);
  const archived = createProjectMut(s, { name: 'Old', desired_outcome: 'Archive' });
  s = archiveProjectMut(archived.snapshot, archived.project.id, 300);

  assert.throws(() => createMilestoneMut(s, { project_id: completed.project.id, name: 'Late MS' }));
  assert.throws(() => createMilestoneMut(s, { project_id: archived.project.id, name: 'Old MS' }));
  assert.throws(() => createTaskMut(s, { project_id: completed.project.id, title: 'Late task' }));
  assert.throws(() => createTaskMut(s, { project_id: archived.project.id, title: 'Old task' }));
  assert.throws(() =>
    createInboxItemMut(s, { type: InboxItemType.Idea, content: 'Idea', project_id: completed.project.id })
  );

  const task = createTaskMut(s, { project_id: active.project.id, title: 'Move me' });
  s = task.snapshot;
  assert.throws(() => updateTaskMut(s, task.task.id, { project_id: completed.project.id }));
  assert.throws(() => updateTaskMut(s, task.task.id, { project_id: archived.project.id }));
  assert.throws(() => createTaskMut(s, { project_id: active.project.id, title: 'Bad date', due_at: '2026-13-01' }));
});

test('Inbox mutations throw on missing IDs and guard Archived/broken conversion items', () => {
  let s = createEmptySnapshot();
  const p = createProjectMut(s, { name: 'Desk', desired_outcome: 'Tidy' });
  s = p.snapshot;

  assert.throws(() => updateInboxReminderMut(s, 'missing', 1000));
  assert.throws(() => archiveInboxItemMut(s, 'missing'));
  assert.throws(() => deleteInboxItemMut(s, 'missing'));

  const item = createInboxItemMut(s, { type: InboxItemType.Idea, content: 'Buy lamp' });
  s = archiveInboxItemMut(item.snapshot, item.item.id, 200);
  assert.throws(() => convertInboxToTaskMut(s, item.item.id, { project_id: p.project.id }));
  assert.throws(() => convertInboxToProjectMut(s, item.item.id, { desired_outcome: 'Light' }));

  // Broken converted link throws instead of silently creating a duplicate
  const item2 = createInboxItemMut(s, { type: InboxItemType.Idea, content: 'Order cable' });
  const conv = convertInboxToTaskMut(item2.snapshot, item2.item.id, { project_id: p.project.id });
  const deleted = deleteTaskMut(conv.snapshot, conv.task.id).snapshot;
  assert.throws(() => convertInboxToTaskMut(deleted, item2.item.id, { project_id: p.project.id }));
});

test('activity records capture displaced role changes, no-op update skips, and complete-project task/milestone changes', () => {
  let s = createEmptySnapshot();
  const p1 = createProjectMut(s, {
    name: 'One',
    desired_outcome: 'A',
    status: ProjectStatus.Active,
    attention_role: AttentionRole.Main,
  }, 100);
  s = p1.snapshot;
  const p2 = createProjectMut(s, {
    name: 'Two',
    desired_outcome: 'B',
    status: ProjectStatus.Active,
    attention_role: AttentionRole.None,
  }, 200);
  s = p2.snapshot;

  // No-op project edit produces no extra activity record
  const countBeforeNoop = s.activity_records.length;
  s = updateProjectMut(s, p1.project.id, { name: 'One' }, 250);
  assert.equal(s.activity_records.length, countBeforeNoop);

  // Promoting p2 while pausing p1 records activity for BOTH projects
  s = setMainProjectMut(s, p2.project.id, { previousMainOutcome: { kind: 'pause' } }, 300);
  const roleEventsAt300 = s.activity_records.filter((a) => a.created_at === 300 && a.event_type === 'attention_role_changed');
  assert.equal(roleEventsAt300.length, 2);

  // Setting p2 back to Secondary via separate project records activity
  const p3 = createProjectMut(s, { name: 'Three', desired_outcome: 'C' }, 310);
  s = setSecondaryProjectMut(p3.snapshot, p3.project.id, {}, 320);
  assert.ok(s.activity_records.some((a) => a.entity_id === p3.project.id && a.event_type === 'attention_role_changed'));

  // Completing project logs task completion, task move, and milestone reconciliation
  const ms = createMilestoneMut(s, { project_id: p2.project.id, name: 'Phase 1' }, 350);
  s = ms.snapshot;
  const tComplete = createTaskMut(s, { project_id: p2.project.id, milestone_id: ms.milestone.id, title: 'Finish A' }, 360);
  s = tComplete.snapshot;
  const tMove = createTaskMut(s, { project_id: p2.project.id, title: 'Move B' }, 370);
  s = tMove.snapshot;
  s = completeProjectMut(
    s,
    p2.project.id,
    {
      [tComplete.task.id]: { action: 'complete' },
      [tMove.task.id]: { action: 'move', targetProjectId: p3.project.id },
    },
    400
  );

  const at400 = s.activity_records.filter((a) => a.created_at === 400);
  assert.ok(at400.some((a) => a.event_type === 'project_completed' && a.entity_id === p2.project.id));
  assert.ok(at400.some((a) => a.event_type === 'task_status_changed' && a.entity_id === tComplete.task.id));
  assert.ok(at400.some((a) => a.event_type === 'task_moved' && a.entity_id === tMove.task.id));
  assert.ok(at400.some((a) => a.event_type === 'milestone_status_changed' && a.entity_id === ms.milestone.id));
});

test('applySetMainProject keeps target slot null when promoting a Secondary project', () => {
  let s = createEmptySnapshot();
  const main = createProjectMut(s, {
    name: 'Main',
    desired_outcome: 'M',
    attention_role: AttentionRole.Main,
  }, 100);
  s = main.snapshot;
  const sec = createProjectMut(s, {
    name: 'Sec',
    desired_outcome: 'S',
    attention_role: AttentionRole.Secondary,
  }, 200);
  s = sec.snapshot;

  const promoted = applySetMainProject(s.projects, sec.project.id, 300, {
    previousMainOutcome: { kind: 'secondary' },
  });
  assert.equal(promoted.projects.find((p) => p.id === sec.project.id)?.attention_role, AttentionRole.Main);
  assert.equal(promoted.projects.find((p) => p.id === sec.project.id)?.attention_slot, null);
  assert.equal(promoted.projects.find((p) => p.id === main.project.id)?.attention_role, AttentionRole.Secondary);
  assert.equal(promoted.projects.find((p) => p.id === main.project.id)?.attention_slot, 1);
});

test('golden cross-platform backup vector matches canonical-trakr-v1 spec and rejects tampered or unknown algorithms', () => {
  const goldenSnapshot = {
    projects: [
      {
        id: 'p-gold',
        name: 'Golden',
        description: null,
        desired_outcome: 'Sync cleanly',
        priority: Priority.High,
        status: ProjectStatus.Active,
        attention_role: AttentionRole.Main,
        attention_slot: null,
        start_date: '2026-06-01',
        deadline: null,
        next_action_task_id: null,
        notes: null,
        created_at: 1000,
        updated_at: 2000,
        completed_at: null,
        archived_at: null,
      },
    ],
    milestones: [],
    tasks: [],
    inbox_items: [],
    activity_records: [],
    preferences: [
      {
        key: 'weekly_task_target',
        value: '8',
        updated_at: 2000,
      },
    ],
  };

  const expectedCanonical =
    '{"activity_records":[],"inbox_items":[],"milestones":[],"preferences":[{"key":"weekly_task_target","updated_at":2000,"value":"8"}],"projects":[{"archived_at":null,"attention_role":"main","attention_slot":null,"completed_at":null,"created_at":1000,"deadline":null,"description":null,"desired_outcome":"Sync cleanly","id":"p-gold","name":"Golden","next_action_task_id":null,"notes":null,"priority":"high","start_date":"2026-06-01","status":"active","updated_at":2000}],"tasks":[]}';

  const canonical = canonicalJsonStringify(goldenSnapshot);
  assert.equal(canonical, expectedCanonical);
  assert.equal(computeChecksum(canonical), 'dbba0a77933d728a');

  const payload = createBackupPayload(goldenSnapshot, 3000);
  assert.equal(payload.checksum_algorithm, CANONICAL_CHECKSUM_ALGORITHM);
  assert.equal(payload.checksum, 'dbba0a77933d728a');
  assert.equal(validateBackupJson(JSON.stringify(payload)).ok, true);

  // Tampered tables must fail checksum validation
  const tampered = {
    ...payload,
    tables: {
      ...payload.tables,
      projects: [{ ...payload.tables.projects[0], name: 'Tampered' }],
    },
  };
  assert.equal(validateBackupJson(JSON.stringify(tampered)).ok, false);

  // Unknown checksum algorithm must be rejected loudly
  const unknownAlgo = {
    ...payload,
    checksum_algorithm: 'future-hash-v9',
  };
  assert.equal(validateBackupJson(JSON.stringify(unknownAlgo)).ok, false);
});

