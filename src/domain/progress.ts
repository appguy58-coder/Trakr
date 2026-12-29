import {
  type Milestone,
  MilestoneStatus,
  type Project,
  type ProjectProgressContributor,
  type ProjectProgressResult,
  ProjectStatus,
  type Task,
  TaskStatus,
  type MilestoneProgressResult,
} from './types';

export function isTaskEligible(task: Task): boolean {
  return task.deleted_at === null && task.status !== TaskStatus.Cancelled;
}

export function isTaskOpen(task: Task): boolean {
  return (
    task.deleted_at === null &&
    (task.status === TaskStatus.Todo || task.status === TaskStatus.InProgress)
  );
}

export function formatPercent(value: number): string {
  return `${Math.round(value)}%`;
}

function joinNaturalList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * Computes progress for a single milestone per 04 Section 9.
 * - Cancelled & soft-deleted tasks are excluded from numerator and denominator.
 * - Empty milestone with status !== Completed returns percentage: null ("Not started").
 * - Empty milestone with status === Completed returns 100%.
 * - Milestone with >= 1 eligible task and 0 open tasks (and not yet Completed) sets readyToComplete = true.
 */
export function calculateMilestoneProgress(
  milestone: Milestone,
  allTasks: Task[]
): MilestoneProgressResult {
  const milestoneTasks = allTasks.filter(
    (t) => t.milestone_id === milestone.id && t.project_id === milestone.project_id && t.deleted_at === null
  );
  const eligible = milestoneTasks.filter((t) => t.status !== TaskStatus.Cancelled);
  const completedCount = eligible.filter((t) => t.status === TaskStatus.Completed).length;
  const openCount = eligible.filter(
    (t) => t.status === TaskStatus.Todo || t.status === TaskStatus.InProgress
  ).length;
  const eligibleCount = eligible.length;

  if (eligibleCount === 0) {
    if (milestone.status === MilestoneStatus.Completed) {
      return {
        milestoneId: milestone.id,
        percentage: 100,
        displayPercent: 100,
        completedCount: 0,
        eligibleCount: 0,
        openCount: 0,
        readyToComplete: false,
        label: '100%',
      };
    }
    return {
      milestoneId: milestone.id,
      percentage: null,
      displayPercent: null,
      completedCount: 0,
      eligibleCount: 0,
      openCount: 0,
      readyToComplete: false,
      label: 'Not started',
    };
  }

  const pct = (completedCount / eligibleCount) * 100;
  const rounded = Math.round(pct);
  const readyToComplete =
    milestone.status !== MilestoneStatus.Completed && openCount === 0 && completedCount === eligibleCount;

  return {
    milestoneId: milestone.id,
    percentage: pct,
    displayPercent: rounded,
    completedCount,
    eligibleCount,
    openCount,
    readyToComplete,
    label: `${rounded}%`,
  };
}

/**
 * Computes deterministic, explainable project progress per 04 Section 9.
 * - Completed project displays 100% as lifecycle state (callers can pass ignoreCompletedLifecycle: true
 *   to compute the pre-completion snapshot stored in activity history).
 * - If project has milestones: arithmetic mean of all non-deleted milestones
 *   (empty incomplete milestones count as 0% once the project has any measurable work;
 *   explicitly completed empty milestones count as 100%) PLUS project-level task group
 *   as one equal-weight group IF it contains >= 1 eligible task.
 * - If project has no milestones: completed eligible tasks / total eligible tasks * 100.
 * - If no eligible tasks AND no completed milestones: returns null ("Not started").
 */
export function calculateProjectProgress(
  project: Project,
  allMilestones: Milestone[],
  allTasks: Task[],
  options?: { ignoreCompletedLifecycle?: boolean }
): ProjectProgressResult {
  const milestones = allMilestones
    .filter((m) => m.project_id === project.id && m.deleted_at === null)
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at);

  const projectTasks = allTasks.filter(
    (t) => t.project_id === project.id && t.deleted_at === null
  );
  const eligibleTasks = projectTasks.filter((t) => t.status !== TaskStatus.Cancelled);
  const completedTasks = eligibleTasks.filter((t) => t.status === TaskStatus.Completed);
  const completedMilestones = milestones.filter((m) => m.status === MilestoneStatus.Completed).length;

  const isLifecycleCompleted =
    project.status === ProjectStatus.Completed && !options?.ignoreCompletedLifecycle;

  const hasMeasurableWork = eligibleTasks.length > 0 || completedMilestones > 0;

  if (isLifecycleCompleted) {
    return {
      percentage: 100,
      displayPercent: 100,
      isLifecycleCompleted: true,
      isMeasurable: true,
      explanation: 'Completed project (100% lifecycle result). Pre-completion progress is saved in history.',
      contributors: [],
      completedMilestones,
      totalMilestones: milestones.length,
      completedTasks: completedTasks.length,
      eligibleTasks: eligibleTasks.length,
    };
  }

  if (!hasMeasurableWork) {
    return {
      percentage: null,
      displayPercent: null,
      isLifecycleCompleted: false,
      isMeasurable: false,
      explanation:
        milestones.length > 0
          ? 'No measurable work yet. Add tasks or complete a milestone.'
          : 'No measurable work yet. Add a task or milestone to track progress.',
      contributors: [],
      completedMilestones,
      totalMilestones: milestones.length,
      completedTasks: 0,
      eligibleTasks: 0,
    };
  }

  if (milestones.length === 0) {
    const pct = (completedTasks.length / eligibleTasks.length) * 100;
    const rounded = Math.round(pct);
    return {
      percentage: pct,
      displayPercent: rounded,
      isLifecycleCompleted: false,
      isMeasurable: true,
      explanation: `${completedTasks.length} of ${eligibleTasks.length} task${eligibleTasks.length === 1 ? '' : 's'} completed`,
      contributors: [
        {
          kind: 'project_tasks',
          id: `${project.id}:tasks`,
          name: 'Project tasks',
          percentage: pct,
          displayPercent: rounded,
          isEmptyIncomplete: false,
          completedCount: completedTasks.length,
          eligibleCount: eligibleTasks.length,
        },
      ],
      completedMilestones: 0,
      totalMilestones: 0,
      completedTasks: completedTasks.length,
      eligibleTasks: eligibleTasks.length,
    };
  }

  const contributors: ProjectProgressContributor[] = [];

  for (const m of milestones) {
    const mp = calculateMilestoneProgress(m, projectTasks);
    const effectivePct = mp.percentage === null ? 0 : mp.percentage;
    contributors.push({
      kind: 'milestone',
      id: m.id,
      name: m.name,
      percentage: effectivePct,
      displayPercent: Math.round(effectivePct),
      isEmptyIncomplete: mp.percentage === null,
      completedCount: mp.completedCount,
      eligibleCount: mp.eligibleCount,
    });
  }

  // Project-level tasks (not assigned to any active milestone)
  const activeMilestoneIds = new Set(milestones.map((m) => m.id));
  const standaloneEligible = projectTasks.filter(
    (t) =>
      (t.milestone_id === null || !activeMilestoneIds.has(t.milestone_id)) &&
      t.status !== TaskStatus.Cancelled
  );
  if (standaloneEligible.length > 0) {
    const doneStandalone = standaloneEligible.filter((t) => t.status === TaskStatus.Completed).length;
    const standalonePct = (doneStandalone / standaloneEligible.length) * 100;
    contributors.push({
      kind: 'project_tasks',
      id: `${project.id}:standalone`,
      name: 'Project tasks',
      percentage: standalonePct,
      displayPercent: Math.round(standalonePct),
      isEmptyIncomplete: false,
      completedCount: doneStandalone,
      eligibleCount: standaloneEligible.length,
    });
  }

  const mean =
    contributors.reduce((sum, c) => sum + c.percentage, 0) / contributors.length;
  const rounded = Math.round(mean);

  const hasStandalone = contributors.some((c) => c.kind === 'project_tasks');
  const partLabels = contributors.map((c) => formatPercent(c.percentage));
  const explanation = hasStandalone
    ? `Average of ${milestones.length} milestone${milestones.length === 1 ? '' : 's'} + project tasks: ${joinNaturalList(partLabels)}`
    : `Average of ${milestones.length} milestone${milestones.length === 1 ? '' : 's'}: ${joinNaturalList(partLabels)}`;

  return {
    percentage: mean,
    displayPercent: rounded,
    isLifecycleCompleted: false,
    isMeasurable: true,
    explanation,
    contributors,
    completedMilestones,
    totalMilestones: milestones.length,
    completedTasks: completedTasks.length,
    eligibleTasks: eligibleTasks.length,
  };
}

/**
 * Returns local-time Monday 00:00:00.000 UTC epoch ms for the week containing `nowMs`.
 */
export function getWeekStartLocalMs(nowMs: number = Date.now()): number {
  const d = new Date(nowMs);
  const day = d.getDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diffToMonday, 0, 0, 0, 0);
  return monday.getTime();
}

/**
 * Returns milliseconds remaining until the next local Monday 00:00:00.000 boundary (minimum 1000ms).
 */
export function getMsUntilNextLocalWeekBoundary(nowMs: number = Date.now()): number {
  const weekStart = getWeekStartLocalMs(nowMs);
  const startDate = new Date(weekStart);
  const nextMonday = new Date(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate() + 7,
    0,
    0,
    0,
    0
  ).getTime();
  return Math.max(1000, nextMonday - nowMs);
}

/**
 * Weekly count per 04: tasks currently Completed, not deleted, with completed_at >= Monday 00:00 local time.
 */
export function countWeeklyCompletedTasks(tasks: Task[], nowMs: number = Date.now()): number {
  const weekStart = getWeekStartLocalMs(nowMs);
  return tasks.filter(
    (t) =>
      t.deleted_at === null &&
      t.status === TaskStatus.Completed &&
      t.completed_at !== null &&
      t.completed_at >= weekStart
  ).length;
}

/**
 * Milestones reached per 02 Section 4:
 * Completed, non-deleted milestones in non-archived projects.
 */
export function countReachedMilestones(projects: Project[], milestones: Milestone[]): number {
  const activeProjectIds = new Set(
    projects.filter((p) => p.status !== ProjectStatus.Archived).map((p) => p.id)
  );
  return milestones.filter(
    (m) =>
      m.deleted_at === null &&
      m.status === MilestoneStatus.Completed &&
      activeProjectIds.has(m.project_id)
  ).length;
}
