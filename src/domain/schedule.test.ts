import { describe, it } from 'node:test';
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
  doesDateRangeOverlapWeek,
  formatLocalDateIso,
  getCurrentWeekDateRange,
  getProjectWeekSchedule,
} from './schedule';
import { calculateProjectProgress } from './progress';
import { parseProjectMarkdown } from './importMarkdown';
import { validateSnapshotIntegrity } from './backup';
import { createEmptySnapshot } from '../data/migrations';
import {
  createMilestoneMut,
  createProjectMut,
  importProjectFromMarkdownMut,
  updateMilestoneMut,
} from '../data/mutations';

// Local Tuesday 2026-12-29 12:00:00 -> week is Mon 2026-12-28 .. Sun 2027-01-03
const TUE_NOW_MS = new Date(2026, 11, 29, 12, 0, 0, 0).getTime();
const SUN_NOW_MS = new Date(2027, 0, 3, 23, 59, 0, 0).getTime();
const NEXT_MON_MS = new Date(2027, 0, 4, 0, 0, 0, 0).getTime();

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    name: 'Website',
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

function makeMilestone(overrides: Partial<Milestone> = {}): Milestone {
  return {
    id: 'm1',
    project_id: 'p1',
    name: 'Milestone',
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
    title: 'Task',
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

describe('schedule helpers', () => {
  it('computes local Monday–Sunday week range across year boundary', () => {
    const tueWeek = getCurrentWeekDateRange(TUE_NOW_MS);
    assert.equal(tueWeek.startIso, '2026-12-28');
    assert.equal(tueWeek.endIso, '2027-01-03');
    assert.equal(tueWeek.label, 'Dec 28 – Jan 3');

    const sunWeek = getCurrentWeekDateRange(SUN_NOW_MS);
    assert.equal(sunWeek.startIso, '2026-12-28');
    assert.equal(sunWeek.endIso, '2027-01-03');

    const nextWeek = getCurrentWeekDateRange(NEXT_MON_MS);
    assert.equal(nextWeek.startIso, '2027-01-04');
    assert.equal(nextWeek.endIso, '2027-01-10');
    assert.equal(formatLocalDateIso(NEXT_MON_MS), '2027-01-04');
  });

  it('checks date range overlap accurately including edges and spanning ranges', () => {
    const ws = '2026-12-28';
    const we = '2027-01-03';
    assert.equal(doesDateRangeOverlapWeek(null, null, ws, we), false);
    assert.equal(doesDateRangeOverlapWeek('2026-12-27', null, ws, we), false);
    assert.equal(doesDateRangeOverlapWeek('2026-12-28', null, ws, we), true);
    assert.equal(doesDateRangeOverlapWeek(null, '2027-01-03', ws, we), true);
    assert.equal(doesDateRangeOverlapWeek(null, '2027-01-04', ws, we), false);
    assert.equal(doesDateRangeOverlapWeek('2026-12-20', '2027-01-15', ws, we), true);
    assert.equal(doesDateRangeOverlapWeek('2026-12-20', '2026-12-27', ws, we), false);
    assert.equal(doesDateRangeOverlapWeek('2027-01-04', '2027-01-10', ws, we), false);
  });

  it('returns all milestones and tasks when project has no durations/dates', () => {
    const m1 = makeMilestone({ id: 'm1', name: 'A' });
    const m2 = makeMilestone({ id: 'm2', name: 'B', sort_order: 1 });
    const t1 = makeTask({ id: 't1', milestone_id: 'm1', title: 'One' });
    const t2 = makeTask({ id: 't2', milestone_id: null, title: 'Two' });

    const schedule = getProjectWeekSchedule('p1', [m1, m2], [t1, t2], TUE_NOW_MS);
    assert.equal(schedule.hasSchedule, false);
    assert.equal(schedule.milestones.length, 2);
    assert.equal(schedule.tasks.length, 2);
  });

  it('shows only current week milestones and tasks when project has durations', () => {
    const p = makeProject();
    const mThisWeek = makeMilestone({
      id: 'm-now',
      name: 'Week 1',
      start_date: '2026-12-28',
      target_date: '2027-01-03',
      sort_order: 0,
    });
    const mNextWeek = makeMilestone({
      id: 'm-next',
      name: 'Week 2',
      start_date: '2027-01-04',
      target_date: '2027-01-10',
      sort_order: 1,
    });
    const mUndatedWithCurrentTask = makeMilestone({
      id: 'm-undated-hit',
      name: 'Ongoing hit',
      sort_order: 2,
    });
    const mUndatedWithFutureTask = makeMilestone({
      id: 'm-undated-miss',
      name: 'Ongoing miss',
      sort_order: 3,
    });

    const tInheritNow = makeTask({
      id: 't-inherit-now',
      milestone_id: 'm-now',
      title: 'Draft copy',
      status: TaskStatus.Completed,
    });
    const tInheritNext = makeTask({
      id: 't-inherit-next',
      milestone_id: 'm-next',
      title: 'Launch site',
    });
    const tOverrideFutureOnCurrentMs = makeTask({
      id: 't-override-future',
      milestone_id: 'm-now',
      title: 'Polish later',
      scheduled_at: '2027-01-05',
      due_at: '2027-01-06',
    });
    const tStandaloneUndated = makeTask({
      id: 't-standalone-undated',
      milestone_id: null,
      title: 'Backlog item',
    });
    const tUndatedMsCurrent = makeTask({
      id: 't-undated-ms-now',
      milestone_id: 'm-undated-hit',
      title: 'Check DNS',
      due_at: '2027-01-01',
    });
    const tUndatedMsFuture = makeTask({
      id: 't-undated-ms-next',
      milestone_id: 'm-undated-miss',
      title: 'Post announcement',
      due_at: '2027-01-10',
    });

    const allMilestones = [mThisWeek, mNextWeek, mUndatedWithCurrentTask, mUndatedWithFutureTask];
    const allTasks = [
      tInheritNow,
      tInheritNext,
      tOverrideFutureOnCurrentMs,
      tStandaloneUndated,
      tUndatedMsCurrent,
      tUndatedMsFuture,
    ];

    const schedule = getProjectWeekSchedule('p1', allMilestones, allTasks, TUE_NOW_MS);
    assert.equal(schedule.hasSchedule, true);
    assert.deepEqual(
      schedule.milestones.map((m) => m.id),
      ['m-now', 'm-undated-hit']
    );
    assert.deepEqual(
      schedule.tasks.map((t) => t.id),
      ['t-inherit-now', 't-undated-ms-now']
    );
    assert.equal(schedule.allMilestonesCount, 4);
    assert.equal(schedule.allTasksCount, 6);

    // Total project progress stays over ALL milestones/tasks (m-now = 1/2 = 50%, others = 0% -> 10% across 5 contributors)
    const progress = calculateProjectProgress(p, allMilestones, allTasks);
    assert.equal(progress.displayPercent, 10);
  });

  it('returns empty current-week arrays when all dated work is in another week', () => {
    const mFuture = makeMilestone({
      id: 'm-future',
      start_date: '2027-02-01',
      target_date: '2027-02-07',
    });
    const tFuture = makeTask({
      id: 't-future',
      milestone_id: 'm-future',
      title: 'Future task',
    });
    const schedule = getProjectWeekSchedule('p1', [mFuture], [tFuture], TUE_NOW_MS);
    assert.equal(schedule.hasSchedule, true);
    assert.equal(schedule.milestones.length, 0);
    assert.equal(schedule.tasks.length, 0);
  });

  it('ignores deleted items when determining hasSchedule', () => {
    const mDeleted = makeMilestone({
      id: 'm-del',
      start_date: '2027-02-01',
      deleted_at: 5000,
    });
    const tActive = makeTask({ id: 't-active', title: 'Keep visible' });
    const schedule = getProjectWeekSchedule('p1', [mDeleted], [tActive], TUE_NOW_MS);
    assert.equal(schedule.hasSchedule, false);
    assert.deepEqual(schedule.tasks.map((t) => t.id), ['t-active']);
  });
});

describe('milestone durations in markdown import, mutations, and backup validation', () => {
  it('parses milestone start/target/scheduled/due dates and escaped pipes', () => {
    const md = `# Launch plan
Outcome: Ship product

## Week 1 \\| Setup | start 2026-12-28 | target 2027-01-03
- [ ] Prepare repo

## Week 2 | due 2027-01-10 | scheduled 2027-01-04
- [ ] Build MVP

## Undated
- [ ] Brainstorm`;

    const res = parseProjectMarkdown(md);
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.draft.milestones.length, 3);
    assert.deepEqual(res.draft.milestones[0], {
      name: 'Week 1 | Setup',
      start_date: '2026-12-28',
      target_date: '2027-01-03',
    });
    assert.deepEqual(res.draft.milestones[1], {
      name: 'Week 2',
      start_date: '2027-01-04',
      target_date: '2027-01-10',
    });
    assert.deepEqual(res.draft.milestones[2], {
      name: 'Undated',
      start_date: null,
      target_date: null,
    });

    const imported = importProjectFromMarkdownMut(createEmptySnapshot(), res.draft, TUE_NOW_MS);
    assert.equal(imported.milestones[0].start_date, '2026-12-28');
    assert.equal(imported.milestones[0].target_date, '2027-01-03');
    assert.equal(imported.milestones[1].start_date, '2027-01-04');
    assert.equal(imported.milestones[1].target_date, '2027-01-10');

    const schedule = getProjectWeekSchedule(
      imported.project.id,
      imported.snapshot.milestones,
      imported.snapshot.tasks,
      TUE_NOW_MS
    );
    assert.equal(schedule.hasSchedule, true);
    assert.deepEqual(schedule.milestones.map((m) => m.name), ['Week 1 | Setup']);
    assert.deepEqual(schedule.tasks.map((t) => t.title), ['Prepare repo']);
  });

  it('rejects invalid, duplicate, unknown, or inverted milestone dates with line numbers', () => {
    const md = `# Bad plan
Outcome: Test errors

## One | start 2027-02-10 | target 2027-02-01
## Two | start 2027-02-30
## Three | banana
## Four | start 2027-01-01 | scheduled 2027-01-02`;

    const res = parseProjectMarkdown(md);
    assert.equal(res.ok, false);
    if (res.ok) return;
    assert.deepEqual(
      res.errors.map((e) => e.line),
      [4, 5, 6, 7]
    );
  });

  it('validates milestone start_date ordering in createMilestoneMut and updateMilestoneMut', () => {
    const { snapshot, project } = createProjectMut(createEmptySnapshot(), {
      name: 'Schedule test',
      desired_outcome: 'Verify dates',
    });

    assert.throws(() => {
      createMilestoneMut(snapshot, {
        project_id: project.id,
        name: 'Inverted',
        start_date: '2027-01-10',
        target_date: '2027-01-05',
      });
    }, /cannot be after target date/i);

    const created = createMilestoneMut(snapshot, {
      project_id: project.id,
      name: 'Valid',
      start_date: '2026-12-28',
      target_date: '2027-01-03',
    });
    assert.equal(created.milestone.start_date, '2026-12-28');

    assert.throws(() => {
      updateMilestoneMut(created.snapshot, created.milestone.id, {
        start_date: '2027-01-20',
      });
    }, /cannot be after target date/i);
  });

  it('accepts optional start_date in backup validation and rejects invalid dates', () => {
    const { snapshot, project } = createProjectMut(createEmptySnapshot(), {
      name: 'Backup test',
      desired_outcome: 'Verify backward compat',
    });
    const created = createMilestoneMut(snapshot, {
      project_id: project.id,
      name: 'With dates',
      start_date: '2026-12-28',
      target_date: '2027-01-03',
    });
    assert.equal(validateSnapshotIntegrity(created.snapshot).ok, true);

    const legacySnapshot = {
      ...created.snapshot,
      milestones: created.snapshot.milestones.map((m) => {
        const copy = { ...m };
        delete copy.start_date;
        return copy;
      }),
    };
    assert.equal(validateSnapshotIntegrity(legacySnapshot).ok, true);

    const invalidSnapshot = {
      ...created.snapshot,
      milestones: created.snapshot.milestones.map((m) => ({
        ...m,
        start_date: '2027-02-31',
      })),
    };
    assert.equal(validateSnapshotIntegrity(invalidSnapshot).ok, false);
  });
});
