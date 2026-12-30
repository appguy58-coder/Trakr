import {
  type Milestone,
  Priority,
  type Project,
  type Task,
  TaskStatus,
} from './types';
import { isTaskOpen } from './progress';

export type NextActionDateSource =
  | 'task_scheduled'
  | 'task_due'
  | 'milestone_start'
  | 'milestone_target';

export interface EffectiveTaskDate {
  date: string; // YYYY-MM-DD
  source: NextActionDateSource;
  rank: 0 | 1; // 0 = direct task date, 1 = inherited milestone date
  dueDate: string | null;
}

export interface ResolvedNextAction {
  task: Task | null;
  source: 'manual' | 'auto' | null;
  date: string | null;
  dateSource: NextActionDateSource | null;
}

const PRIORITY_RANK: Record<Priority, number> = {
  [Priority.Critical]: 0,
  [Priority.High]: 1,
  [Priority.Medium]: 2,
  [Priority.Low]: 3,
};

/**
 * Computes the effective date used to order open tasks for automatic next-action picking.
 * - Uses the earliest date between a task's own `scheduled_at` and `due_at`.
 * - Falls back to the parent milestone's earliest date (`start_date` / `target_date`)
 *   when the task itself has no date set.
 * - Returns null when neither the task nor its milestone has a date set.
 */
export function getEffectiveTaskDate(
  task: Task,
  milestoneById?: Map<string, Milestone>
): EffectiveTaskDate | null {
  const scheduled = task.scheduled_at || null;
  const due = task.due_at || null;

  if (scheduled && due) {
    if (due < scheduled) {
      return { date: due, source: 'task_due', rank: 0, dueDate: due };
    }
    return { date: scheduled, source: 'task_scheduled', rank: 0, dueDate: due };
  }
  if (scheduled) {
    return { date: scheduled, source: 'task_scheduled', rank: 0, dueDate: null };
  }
  if (due) {
    return { date: due, source: 'task_due', rank: 0, dueDate: due };
  }

  if (task.milestone_id && milestoneById) {
    const milestone = milestoneById.get(task.milestone_id);
    if (milestone && milestone.deleted_at === null && milestone.project_id === task.project_id) {
      const mStart = milestone.start_date || null;
      const mTarget = milestone.target_date || null;
      if (mStart && mTarget) {
        if (mTarget < mStart) {
          return { date: mTarget, source: 'milestone_target', rank: 1, dueDate: mTarget };
        }
        return { date: mStart, source: 'milestone_start', rank: 1, dueDate: mTarget };
      }
      if (mStart) {
        return { date: mStart, source: 'milestone_start', rank: 1, dueDate: null };
      }
      if (mTarget) {
        return { date: mTarget, source: 'milestone_target', rank: 1, dueDate: mTarget };
      }
    }
  }

  return null;
}

/**
 * Automatically selects the next open task for a project based on the earliest date set.
 * Returns null if no open task in the project has a date (or dated milestone).
 */
export function pickNextActionByTime(
  projectId: string,
  tasks: Task[],
  milestones?: Milestone[]
): { task: Task; effective: EffectiveTaskDate } | null {
  const milestoneById = milestones
    ? new Map(
        milestones
          .filter((m) => m.project_id === projectId && m.deleted_at === null)
          .map((m) => [m.id, m])
      )
    : undefined;

  const candidates: Array<{ task: Task; effective: EffectiveTaskDate }> = [];
  for (const task of tasks) {
    if (task.project_id !== projectId || !isTaskOpen(task)) continue;
    const effective = getEffectiveTaskDate(task, milestoneById);
    if (!effective) continue;
    candidates.push({ task, effective });
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (a.effective.date !== b.effective.date) {
      return a.effective.date < b.effective.date ? -1 : 1;
    }
    if (a.effective.rank !== b.effective.rank) {
      return a.effective.rank - b.effective.rank;
    }
    const aActive = a.task.status === TaskStatus.InProgress ? 0 : 1;
    const bActive = b.task.status === TaskStatus.InProgress ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;

    const aPrio = PRIORITY_RANK[a.task.priority] ?? 9;
    const bPrio = PRIORITY_RANK[b.task.priority] ?? 9;
    if (aPrio !== bPrio) return aPrio - bPrio;

    if (a.effective.dueDate && b.effective.dueDate && a.effective.dueDate !== b.effective.dueDate) {
      return a.effective.dueDate < b.effective.dueDate ? -1 : 1;
    }
    if (a.effective.dueDate && !b.effective.dueDate) return -1;
    if (!a.effective.dueDate && b.effective.dueDate) return 1;

    if (a.task.sort_order !== b.task.sort_order) return a.task.sort_order - b.task.sort_order;
    if (a.task.created_at !== b.task.created_at) return a.task.created_at - b.task.created_at;
    return a.task.id < b.task.id ? -1 : a.task.id > b.task.id ? 1 : 0;
  });

  return candidates[0];
}

/**
 * Resolves a project's effective Next Action:
 * - Honors a valid manual `project.next_action_task_id` override if present.
 * - Otherwise automatically picks the earliest dated open task via `pickNextActionByTime`.
 */
export function resolveProjectNextAction(
  project: Project | null | undefined,
  tasks: Task[],
  milestones?: Milestone[]
): ResolvedNextAction {
  if (!project) {
    return { task: null, source: null, date: null, dateSource: null };
  }

  const milestoneById = milestones
    ? new Map(
        milestones
          .filter((m) => m.project_id === project.id && m.deleted_at === null)
          .map((m) => [m.id, m])
      )
    : undefined;

  if (project.next_action_task_id) {
    const manual = tasks.find(
      (t) => t.id === project.next_action_task_id && t.project_id === project.id && isTaskOpen(t)
    );
    if (manual) {
      const effective = getEffectiveTaskDate(manual, milestoneById);
      return {
        task: manual,
        source: 'manual',
        date: effective?.date ?? null,
        dateSource: effective?.source ?? null,
      };
    }
  }

  const auto = pickNextActionByTime(project.id, tasks, milestones);
  if (!auto) {
    return { task: null, source: null, date: null, dateSource: null };
  }

  return {
    task: auto.task,
    source: 'auto',
    date: auto.effective.date,
    dateSource: auto.effective.source,
  };
}
