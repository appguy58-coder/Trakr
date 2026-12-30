import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AttentionRole,
  type Milestone,
  MilestoneStatus,
  Priority,
  type Project,
  ProjectStatus,
  type Task,
  TaskStatus,
} from './types';
import { pickNextActionByTime, resolveProjectNextAction } from './nextAction';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    name: 'Test Project',
    description: null,
    desired_outcome: 'Ship it',
    priority: Priority.Medium,
    status: ProjectStatus.Active,
    attention_role: AttentionRole.Main,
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

function makeMilestone(overrides: Partial<Milestone> = {}): Milestone {
  return {
    id: 'm1',
    project_id: 'p1',
    name: 'Milestone 1',
    description: null,
    completion_criteria: null,
    start_date: null,
    target_date: null,
    sort_order: 0,
    status: MilestoneStatus.NotStarted,
    created_at: 1000,
    updated_at: 1000,
    completed_at: null,
    deleted_at: null,
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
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

test('pickNextActionByTime picks earliest scheduled_at or due_at open task', () => {
  const tasks = [
    makeTask({ id: 't-late', title: 'Later', scheduled_at: '2027-01-15', sort_order: 0 }),
    makeTask({ id: 't-due-early', title: 'Earlier due', due_at: '2027-01-05', sort_order: 1 }),
    makeTask({ id: 't-sched-mid', title: 'Mid scheduled', scheduled_at: '2027-01-09', sort_order: 2 }),
    makeTask({ id: 't-undated', title: 'No date', sort_order: 3 }),
  ];

  const picked = pickNextActionByTime('p1', tasks);
  assert.ok(picked);
  assert.equal(picked.task.id, 't-due-early');
  assert.equal(picked.effective.date, '2027-01-05');
  assert.equal(picked.effective.source, 'task_due');
});

test('pickNextActionByTime uses earlier of scheduled_at and due_at on the same task', () => {
  const tasks = [
    makeTask({ id: 't1', scheduled_at: '2027-01-12', due_at: '2027-01-06' }),
    makeTask({ id: 't2', scheduled_at: '2027-01-08', due_at: '2027-01-20' }),
  ];

  const picked = pickNextActionByTime('p1', tasks);
  assert.ok(picked);
  assert.equal(picked.task.id, 't1');
  assert.equal(picked.effective.date, '2027-01-06');
  assert.equal(picked.effective.source, 'task_due');
});

test('pickNextActionByTime ignores completed, cancelled, deleted, and other-project tasks', () => {
  const tasks = [
    makeTask({ id: 't-done', status: TaskStatus.Completed, scheduled_at: '2027-01-01', completed_at: 2000 }),
    makeTask({ id: 't-cancel', status: TaskStatus.Cancelled, due_at: '2027-01-02' }),
    makeTask({ id: 't-del', deleted_at: 2000, scheduled_at: '2027-01-03' }),
    makeTask({ id: 't-other', project_id: 'p2', scheduled_at: '2027-01-04' }),
    makeTask({ id: 't-valid', scheduled_at: '2027-01-10' }),
  ];

  const picked = pickNextActionByTime('p1', tasks);
  assert.ok(picked);
  assert.equal(picked.task.id, 't-valid');
});

test('pickNextActionByTime returns null when no open task has any date set', () => {
  const tasks = [
    makeTask({ id: 't1', scheduled_at: null, due_at: null }),
    makeTask({ id: 't2', scheduled_at: null, due_at: null }),
  ];
  assert.equal(pickNextActionByTime('p1', tasks), null);
});

test('pickNextActionByTime falls back to milestone dates and prefers direct task date on ties', () => {
  const milestones = [
    makeMilestone({ id: 'm1', start_date: '2027-01-05', target_date: '2027-01-12' }),
  ];
  const tasks = [
    makeTask({ id: 't-inherited', milestone_id: 'm1' }),
    makeTask({ id: 't-direct', scheduled_at: '2027-01-05' }),
  ];

  const picked = pickNextActionByTime('p1', tasks, milestones);
  assert.ok(picked);
  assert.equal(picked.task.id, 't-direct');
  assert.equal(picked.effective.rank, 0);

  // When only milestone-inherited task exists, it is still auto-picked
  const onlyInherited = pickNextActionByTime('p1', [tasks[0]], milestones);
  assert.ok(onlyInherited);
  assert.equal(onlyInherited.task.id, 't-inherited');
  assert.equal(onlyInherited.effective.source, 'milestone_start');
});

test('pickNextActionByTime breaks same-date ties by InProgress, priority, due date, then sort_order', () => {
  const tasks = [
    makeTask({ id: 't-todo-high', priority: Priority.High, scheduled_at: '2027-01-10', sort_order: 0 }),
    makeTask({ id: 't-ip-low', status: TaskStatus.InProgress, priority: Priority.Low, scheduled_at: '2027-01-10', sort_order: 1 }),
  ];
  assert.equal(pickNextActionByTime('p1', tasks)?.task.id, 't-ip-low');

  const sameStatus = [
    makeTask({ id: 't-med', priority: Priority.Medium, scheduled_at: '2027-01-10', sort_order: 0 }),
    makeTask({ id: 't-crit', priority: Priority.Critical, scheduled_at: '2027-01-10', sort_order: 1 }),
  ];
  assert.equal(pickNextActionByTime('p1', sameStatus)?.task.id, 't-crit');
});

test('resolveProjectNextAction honors manual override and falls back to auto-pick when cleared or closed', () => {
  const tasks = [
    makeTask({ id: 't-early', scheduled_at: '2027-01-03' }),
    makeTask({ id: 't-manual', scheduled_at: '2027-01-20' }),
  ];

  // Auto when project.next_action_task_id is null
  const autoProject = makeProject({ next_action_task_id: null });
  const autoRes = resolveProjectNextAction(autoProject, tasks);
  assert.equal(autoRes.source, 'auto');
  assert.equal(autoRes.task?.id, 't-early');

  // Manual override wins when valid and open
  const manualProject = makeProject({ next_action_task_id: 't-manual' });
  const manualRes = resolveProjectNextAction(manualProject, tasks);
  assert.equal(manualRes.source, 'manual');
  assert.equal(manualRes.task?.id, 't-manual');

  // Automatically advances to earliest open task once manual task completes
  const afterComplete = [
    tasks[0],
    { ...tasks[1], status: TaskStatus.Completed, completed_at: 3000 },
  ];
  const fallbackRes = resolveProjectNextAction(manualProject, afterComplete);
  assert.equal(fallbackRes.source, 'auto');
  assert.equal(fallbackRes.task?.id, 't-early');
});
