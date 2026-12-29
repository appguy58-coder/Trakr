import type { ActivityRecord, Milestone, Task, TrakrSnapshot } from './types';

function jsonReferencesProject(raw: string | null, projectId: string): boolean {
  if (!raw) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    return (parsed as Record<string, unknown>).project_id === projectId;
  } catch {
    return false;
  }
}

/**
 * Returns all activity records relevant to a project, including:
 * - Events directly on the project.
 * - Events on milestones belonging to the project (including soft-deleted milestones).
 * - Events on tasks belonging to the project (including soft-deleted tasks) OR referencing the
 *   project as source/destination in `before_json` / `after_json` (e.g., tasks moved out or in).
 */
export function getProjectActivities(
  projectId: string,
  milestones: Milestone[],
  tasks: Task[],
  activities: ActivityRecord[]
): ActivityRecord[] {
  const allMilestoneIds = new Set(
    milestones.filter((m) => m.project_id === projectId).map((m) => m.id)
  );
  const allTaskIds = new Set(
    tasks.filter((t) => t.project_id === projectId).map((t) => t.id)
  );

  return activities.filter((a) => {
    if (a.entity_type === 'project') return a.entity_id === projectId;
    if (a.entity_type === 'milestone') return allMilestoneIds.has(a.entity_id);
    if (a.entity_type === 'task') {
      return (
        allTaskIds.has(a.entity_id) ||
        jsonReferencesProject(a.before_json, projectId) ||
        jsonReferencesProject(a.after_json, projectId)
      );
    }
    return false;
  });
}

/**
 * Returns soft-deleted tasks, milestones, and Inbox items sorted newest-deleted first.
 */
export function getDeletedItemsSummary(snapshot: TrakrSnapshot) {
  const tasks = snapshot.tasks
    .filter((t) => t.deleted_at !== null)
    .sort((a, b) => (b.deleted_at ?? 0) - (a.deleted_at ?? 0));
  const milestones = snapshot.milestones
    .filter((m) => m.deleted_at !== null)
    .sort((a, b) => (b.deleted_at ?? 0) - (a.deleted_at ?? 0));
  const inboxItems = snapshot.inbox_items
    .filter((i) => i.deleted_at !== null)
    .sort((a, b) => (b.deleted_at ?? 0) - (a.deleted_at ?? 0));

  return {
    tasks,
    milestones,
    inboxItems,
    totalCount: tasks.length + milestones.length + inboxItems.length,
  };
}
