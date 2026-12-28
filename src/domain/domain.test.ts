import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AttentionRole,
  MilestoneStatus,
  Priority,
  ProjectStatus,
  TaskStatus,
  type Milestone,
  type Project,
  type Task,
} from './types';
import {
  calculateMilestoneProgress,
  calculateProjectProgress,
  countReachedMilestones,
  countWeeklyCompletedTasks,
  getWeekStartLocalMs,
} from './progress';
import {
  applyArchiveProject,
  applyCompleteMilestone,
  applyCompleteProjectWithResolutions,
  applyRestoreProject,
  applySetMainProject,
  applySetSecondaryProject,
  reconcileMilestoneStatus,
  reconcileNextAction,
} from './rules';
import { createBackupPayload, validateBackupJson } from './backup';

const NOW = Date.UTC(2026, 11, 27, 12, 0, 0);

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: overrides.id ?? 'p1',
    name: overrides.name ?? 'Portfolio website',
    description: null,
    desired_outcome: 'A live site',
    priority: Priority.Medium,
    status: ProjectStatus.Active,
    attention_role: AttentionRole.None,
    attention_slot: null,
    start_date: null,
    deadline: null,
    next_action_task_id: null,
    notes: null,
    created_at: NOW,
    updated_at: NOW,
    completed_at: null,
    archived_at: null,
    ...overrides,
  };
}

function makeMilestone(overrides: Partial<Milestone> = {}): Milestone {
  return {
    id: overrides.id ?? 'm1',
    project_id: overrides.project_id ?? 'p1',
    name: overrides.name ?? 'Design',
    description: null,
    completion_criteria: null,
    target_date: null,
    sort_order: 0,
    status: MilestoneStatus.NotStarted,
    created_at: NOW,
    updated_at: NOW,
    completed_at: null,
    deleted_at: null,
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: overrides.id ?? 't1',
    project_id: overrides.project_id ?? 'p1',
    milestone_id: null,
    title: overrides.title ?? 'Task',
    description: null,
    priority: Priority.Medium,
    status: TaskStatus.Todo,
    sort_order: 0,
    scheduled_at: null,
    due_at: null,
    notes: null,
    created_at: NOW,
    updated_at: NOW,
    completed_at: null,
    deleted_at: null,
    ...overrides,
  };
}

test('project progress: 3 milestones at 100%, 40%, 0% equals 46.7% (displays 47%)', () => {
  const project = makeProject();
  const milestones = [
    makeMilestone({ id: 'm1', name: 'Design', sort_order: 0, status: MilestoneStatus.Completed }),
    makeMilestone({ id: 'm2', name: 'Content', sort_order: 1, status: MilestoneStatus.InProgress }),
    makeMilestone({ id: 'm3', name: 'Launch', sort_order: 2, status: MilestoneStatus.NotStarted }),
  ];
  const tasks = [
    makeTask({ id: 't1', milestone_id: 'm1', status: TaskStatus.Completed }),
    makeTask({ id: 't2', milestone_id: 'm2', status: TaskStatus.Completed }),
    makeTask({ id: 't3', milestone_id: 'm2', status: TaskStatus.Completed }),
    makeTask({ id: 't4', milestone_id: 'm2', status: TaskStatus.Todo }),
    makeTask({ id: 't5', milestone_id: 'm2', status: TaskStatus.Todo }),
    makeTask({ id: 't6', milestone_id: 'm2', status: TaskStatus.Todo }),
    // Cancelled task must be excluded from numerator and denominator
    makeTask({ id: 't7', milestone_id: 'm2', status: TaskStatus.Cancelled }),
    makeTask({ id: 't8', milestone_id: 'm3', status: TaskStatus.Todo }),
  ];

  const result = calculateProjectProgress(project, milestones, tasks);
  assert.equal(result.isMeasurable, true);
  assert.ok(result.percentage !== null && Math.abs(result.percentage - 140 / 3) < 0.001);
  assert.equal(result.displayPercent, 47);
  assert.equal(result.explanation, 'Average of 3 milestones: 100%, 40% and 0%');
});

test('project progress: 2 milestones (50%, 100%) + project-level task group (0%) equals 50%', () => {
  const project = makeProject();
  const milestones = [
    makeMilestone({ id: 'm1', sort_order: 0, status: MilestoneStatus.InProgress }),
    makeMilestone({ id: 'm2', sort_order: 1, status: MilestoneStatus.Completed }),
  ];
  const tasks = [
    makeTask({ id: 't1', milestone_id: 'm1', status: TaskStatus.Completed }),
    makeTask({ id: 't2', milestone_id: 'm1', status: TaskStatus.Todo }),
    makeTask({ id: 't3', milestone_id: 'm2', status: TaskStatus.Completed }),
    makeTask({ id: 't4', milestone_id: null, status: TaskStatus.Todo }),
  ];

  const result = calculateProjectProgress(project, milestones, tasks);
  assert.equal(result.displayPercent, 50);
  assert.ok(result.explanation.includes('project tasks'));
});

test('project progress: empty incomplete milestones count as 0% once project has measurable work', () => {
  const project = makeProject();
  const milestones = [
    makeMilestone({ id: 'm1', sort_order: 0, status: MilestoneStatus.Completed }),
    makeMilestone({ id: 'm2', sort_order: 1 }),
    makeMilestone({ id: 'm3', sort_order: 2 }),
    makeMilestone({ id: 'm4', sort_order: 3 }),
    makeMilestone({ id: 'm5', sort_order: 4 }),
  ];
  const tasks = [makeTask({ id: 't1', milestone_id: 'm1', status: TaskStatus.Completed })];
  const result = calculateProjectProgress(project, milestones, tasks);
  assert.equal(result.displayPercent, 20);

  const emptyM = calculateMilestoneProgress(milestones[1], tasks);
  assert.equal(emptyM.percentage, null);
  assert.equal(emptyM.label, 'Not started');
});

test('project progress: empty project with no tasks and no completed milestones is not measurable', () => {
  const project = makeProject();
  const milestones = [makeMilestone({ id: 'm1', status: MilestoneStatus.NotStarted })];
  const result = calculateProjectProgress(project, milestones, []);
  assert.equal(result.isMeasurable, false);
  assert.equal(result.percentage, null);
  assert.equal(result.displayPercent, null);
});

test('milestone rules: readyToComplete prompt, block completing with open tasks, reopen when open task added', () => {
  const m = makeMilestone({ id: 'm1', status: MilestoneStatus.InProgress });
  const doneTasks = [makeTask({ id: 't1', milestone_id: 'm1', status: TaskStatus.Completed })];
  const mp = calculateMilestoneProgress(m, doneTasks);
  assert.equal(mp.readyToComplete, true);

  const openTasks = [...doneTasks, makeTask({ id: 't2', milestone_id: 'm1', status: TaskStatus.Todo })];
  assert.throws(() => applyCompleteMilestone(m, openTasks, NOW));

  const completedM = applyCompleteMilestone(m, doneTasks, NOW);
  assert.equal(completedM.status, MilestoneStatus.Completed);

  const reconciled = reconcileMilestoneStatus(completedM, openTasks, NOW + 100);
  assert.equal(reconciled.returnedToInProgress, true);
  assert.equal(reconciled.milestone.status, MilestoneStatus.InProgress);
  assert.equal(reconciled.milestone.completed_at, null);
});

test('attention role rules: atomic Main switch and Secondary full slot check', () => {
  const p1 = makeProject({ id: 'p1', name: 'One', attention_role: AttentionRole.Main });
  const p2 = makeProject({ id: 'p2', name: 'Two', attention_role: AttentionRole.Secondary });
  const p3 = makeProject({ id: 'p3', name: 'Three', attention_role: AttentionRole.Secondary });
  const p4 = makeProject({ id: 'p4', name: 'Four', attention_role: AttentionRole.None });
  const planned = makeProject({ id: 'p5', name: 'Five', status: ProjectStatus.Planned });

  // Planned cannot become Main without explicit activation
  assert.throws(() => applySetMainProject([p1, planned], 'p5', NOW));

  // Existing Main requires explicit outcome
  assert.throws(() => applySetMainProject([p1, p2, p3, p4], 'p4', NOW));

  // Moving previous Main to Secondary when both Secondary slots are occupied requires displacement choice
  assert.throws(() =>
    applySetMainProject([p1, p2, p3, p4], 'p4', NOW, {
      previousMainOutcome: { kind: 'secondary' },
    })
  );

  // Displacing p2 succeeds atomically
  const switched = applySetMainProject([p1, p2, p3, p4], 'p4', NOW + 1, {
    previousMainOutcome: { kind: 'secondary', displaceSecondaryId: 'p2' },
  });
  assert.equal(switched.projects.find((p) => p.id === 'p4')?.attention_role, AttentionRole.Main);
  assert.equal(switched.projects.find((p) => p.id === 'p1')?.attention_role, AttentionRole.Secondary);
  assert.equal(switched.projects.find((p) => p.id === 'p2')?.attention_role, AttentionRole.None);

  // Setting Secondary when full requires displacement
  assert.throws(() => applySetSecondaryProject([p1, p2, p3, p4], 'p4', NOW));
});

test('archive & restore preserves completed status and clears attention role', () => {
  const completed = makeProject({
    id: 'p1',
    status: ProjectStatus.Completed,
    completed_at: NOW - 1000,
    attention_role: AttentionRole.None,
  });
  const archived = applyArchiveProject(completed, NOW);
  assert.equal(archived.status, ProjectStatus.Archived);
  assert.equal(archived.attention_role, AttentionRole.None);
  assert.equal(archived.archived_at, NOW);

  const restored = applyRestoreProject(archived, NOW + 500);
  assert.equal(restored.status, ProjectStatus.Completed);
  assert.equal(restored.attention_role, AttentionRole.None);
  assert.equal(restored.archived_at, null);

  const activeMain = makeProject({ id: 'p2', attention_role: AttentionRole.Main });
  const restoredActive = applyRestoreProject(applyArchiveProject(activeMain, NOW), NOW + 500);
  assert.equal(restoredActive.status, ProjectStatus.Active);
  assert.equal(restoredActive.attention_role, AttentionRole.None);
});

test('next action is cleared when referenced task completes, cancels, deletes, or moves', () => {
  const p = makeProject({ id: 'p1', next_action_task_id: 't1' });
  const open = [makeTask({ id: 't1', project_id: 'p1', status: TaskStatus.Todo })];
  assert.equal(reconcileNextAction(p, open, NOW).cleared, false);

  const done = [makeTask({ id: 't1', project_id: 'p1', status: TaskStatus.Completed, completed_at: NOW })];
  assert.equal(reconcileNextAction(p, done, NOW).cleared, true);
  assert.equal(reconcileNextAction(p, done, NOW).project.next_action_task_id, null);

  const moved = [makeTask({ id: 't1', project_id: 'p2', status: TaskStatus.Todo })];
  assert.equal(reconcileNextAction(p, moved, NOW).cleared, true);
});

test('complete project workflow handles every open task explicitly without deleting data', () => {
  const p1 = makeProject({ id: 'p1', attention_role: AttentionRole.Main });
  const p2 = makeProject({ id: 'p2' });
  const tasks = [
    makeTask({ id: 't1', project_id: 'p1', status: TaskStatus.Todo }),
    makeTask({ id: 't2', project_id: 'p1', status: TaskStatus.InProgress }),
    makeTask({ id: 't3', project_id: 'p1', status: TaskStatus.Todo }),
  ];

  // Missing resolution throws
  assert.throws(() =>
    applyCompleteProjectWithResolutions([p1, p2], [], tasks, 'p1', {}, NOW)
  );

  const res = applyCompleteProjectWithResolutions(
    [p1, p2],
    [],
    tasks,
    'p1',
    {
      t1: { action: 'complete' },
      t2: { action: 'leave_open' },
      t3: { action: 'move', targetProjectId: 'p2' },
    },
    NOW
  );
  assert.equal(res.projects.find((p) => p.id === 'p1')?.status, ProjectStatus.Completed);
  assert.equal(res.projects.find((p) => p.id === 'p1')?.attention_role, AttentionRole.None);
  assert.equal(res.tasks.find((t) => t.id === 't1')?.status, TaskStatus.Completed);
  assert.equal(res.tasks.find((t) => t.id === 't2')?.status, TaskStatus.InProgress);
  assert.equal(res.tasks.find((t) => t.id === 't3')?.project_id, 'p2');
});

test('weekly completed count uses local Monday 00:00 and excludes archived milestones from reached count', () => {
  const weekStart = getWeekStartLocalMs(NOW);
  const tasks = [
    makeTask({ id: 't1', status: TaskStatus.Completed, completed_at: weekStart }),
    makeTask({ id: 't2', status: TaskStatus.Completed, completed_at: weekStart + 3600 }),
    makeTask({ id: 't3', status: TaskStatus.Completed, completed_at: weekStart - 1 }),
    makeTask({ id: 't4', status: TaskStatus.Completed, completed_at: weekStart + 3600, deleted_at: NOW }),
  ];
  assert.equal(countWeeklyCompletedTasks(tasks, NOW), 2);

  const projects = [
    makeProject({ id: 'p1', status: ProjectStatus.Active }),
    makeProject({ id: 'p2', status: ProjectStatus.Archived }),
  ];
  const milestones = [
    makeMilestone({ id: 'm1', project_id: 'p1', status: MilestoneStatus.Completed }),
    makeMilestone({ id: 'm2', project_id: 'p2', status: MilestoneStatus.Completed }),
  ];
  assert.equal(countReachedMilestones(projects, milestones), 1);
});

test('backup round-trip validates checksum and rejects newer schema or corruption', () => {
  const snapshot = {
    projects: [makeProject({ id: 'p1', attention_role: AttentionRole.Main })],
    milestones: [],
    tasks: [],
    inbox_items: [],
    activity_records: [],
    preferences: [{ key: 'weekly_task_target', value: '6', updated_at: NOW }],
  };
  const payload = createBackupPayload(snapshot, NOW);
  const json = JSON.stringify(payload);
  const valid = validateBackupJson(json);
  assert.equal(valid.ok, true);

  const corrupted = validateBackupJson(json.replace('Portfolio website', 'Hacked'));
  assert.equal(corrupted.ok, false);

  const newer = validateBackupJson(JSON.stringify({ ...payload, schema_version: 99 }));
  assert.equal(newer.ok, false);
});
