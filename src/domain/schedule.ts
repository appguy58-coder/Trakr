import { type Milestone, type Task } from './types';
import { getWeekStartLocalMs } from './progress';

export interface WeekDateRange {
  startIso: string;
  endIso: string;
  label: string;
}

export interface ProjectWeekSchedule {
  hasSchedule: boolean;
  weekStartIso: string;
  weekEndIso: string;
  weekLabel: string;
  milestones: Milestone[];
  tasks: Task[];
  allMilestones: Milestone[];
  allTasks: Task[];
  allMilestonesCount: number;
  allTasksCount: number;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Formats an epoch timestamp as a local calendar YYYY-MM-DD string (never UTC-shifted).
 */
export function formatLocalDateIso(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Parses a YYYY-MM-DD date string into a concise deterministic label like "Dec 28"
 * (safe in both browsers and Node without locale drift).
 */
function formatIsoDayLabel(iso: string): string {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return iso;
  const monthIdx = parts[1] - 1;
  const monthName = SHORT_MONTHS[monthIdx];
  if (!monthName) return iso;
  return `${monthName} ${parts[2]}`;
}

/**
 * Formats a start/end ISO date range concisely (e.g. "Dec 28 – Jan 3").
 */
export function formatIsoRangeLabel(startIso: string, endIso: string): string {
  const startLabel = formatIsoDayLabel(startIso);
  const endLabel = formatIsoDayLabel(endIso);
  if (startIso === endIso) return startLabel;
  return `${startLabel} – ${endLabel}`;
}

/**
 * Returns the current local Monday–Sunday date range as YYYY-MM-DD strings.
 */
export function getCurrentWeekDateRange(nowMs: number = Date.now()): WeekDateRange {
  const mondayMs = getWeekStartLocalMs(nowMs);
  const monday = new Date(mondayMs);
  const sunday = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + 6,
    0,
    0,
    0,
    0
  );
  const startIso = formatLocalDateIso(monday.getTime());
  const endIso = formatLocalDateIso(sunday.getTime());
  return {
    startIso,
    endIso,
    label: formatIsoRangeLabel(startIso, endIso),
  };
}

/**
 * Returns true if the given optional start/end YYYY-MM-DD date range overlaps [weekStartIso, weekEndIso].
 * Returns false when neither date is provided.
 */
export function doesDateRangeOverlapWeek(
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  weekStartIso: string,
  weekEndIso: string
): boolean {
  const start = startDate || null;
  const end = endDate || null;

  if (start && end) {
    const lo = start <= end ? start : end;
    const hi = start <= end ? end : start;
    return lo <= weekEndIso && hi >= weekStartIso;
  }
  if (start) {
    return start >= weekStartIso && start <= weekEndIso;
  }
  if (end) {
    return end >= weekStartIso && end <= weekEndIso;
  }
  return false;
}

export function milestoneHasDates(milestone: Milestone): boolean {
  return Boolean(milestone.start_date || milestone.target_date);
}

export function taskHasDates(task: Task): boolean {
  return Boolean(task.scheduled_at || task.due_at);
}

/**
 * Computes the project's automatic current-week schedule.
 *
 * - If NO non-deleted milestone or task in the project has any date/duration, `hasSchedule` is false
 *   and all milestones and tasks are returned unchanged.
 * - If at least one non-deleted milestone or task has a date/duration, `hasSchedule` is true and
 *   ONLY current local week work is returned:
 *   - Tasks with their own scheduled/due dates match if their range overlaps this week.
 *   - Undated tasks inherit their non-deleted milestone's date range when the milestone has dates.
 *   - Standalone undated tasks (or undated tasks in undated milestones) are excluded from this week.
 *   - Dated milestones match if their range overlaps this week.
 *   - Undated milestones match only if they contain at least one task scheduled for this week.
 */
export function getProjectWeekSchedule(
  projectId: string,
  milestones: Milestone[],
  tasks: Task[],
  nowMs: number = Date.now()
): ProjectWeekSchedule {
  const week = getCurrentWeekDateRange(nowMs);

  const allMilestones = milestones
    .filter((m) => m.project_id === projectId && m.deleted_at === null)
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at);

  const allTasks = tasks
    .filter((t) => t.project_id === projectId && t.deleted_at === null)
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at);

  const hasSchedule = allMilestones.some(milestoneHasDates) || allTasks.some(taskHasDates);

  if (!hasSchedule) {
    return {
      hasSchedule: false,
      weekStartIso: week.startIso,
      weekEndIso: week.endIso,
      weekLabel: week.label,
      milestones: allMilestones,
      tasks: allTasks,
      allMilestones,
      allTasks,
      allMilestonesCount: allMilestones.length,
      allTasksCount: allTasks.length,
    };
  }

  const milestoneById = new Map(allMilestones.map((m) => [m.id, m]));

  const weekTasks = allTasks.filter((task) => {
    if (taskHasDates(task)) {
      return doesDateRangeOverlapWeek(task.scheduled_at, task.due_at, week.startIso, week.endIso);
    }
    if (task.milestone_id) {
      const parent = milestoneById.get(task.milestone_id);
      if (parent && milestoneHasDates(parent)) {
        return doesDateRangeOverlapWeek(
          parent.start_date,
          parent.target_date,
          week.startIso,
          week.endIso
        );
      }
    }
    return false;
  });

  const milestoneIdsWithWeekTask = new Set<string>();
  for (const t of weekTasks) {
    if (t.milestone_id && milestoneById.has(t.milestone_id)) {
      milestoneIdsWithWeekTask.add(t.milestone_id);
    }
  }

  const weekMilestones = allMilestones.filter((m) => {
    if (milestoneHasDates(m)) {
      return doesDateRangeOverlapWeek(m.start_date, m.target_date, week.startIso, week.endIso);
    }
    return milestoneIdsWithWeekTask.has(m.id);
  });

  return {
    hasSchedule: true,
    weekStartIso: week.startIso,
    weekEndIso: week.endIso,
    weekLabel: week.label,
    milestones: weekMilestones,
    tasks: weekTasks,
    allMilestones,
    allTasks,
    allMilestonesCount: allMilestones.length,
    allTasksCount: allTasks.length,
  };
}
