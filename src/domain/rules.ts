import {
  AttentionRole,
  DEFAULT_WEEKLY_TARGET,
  MAX_SECONDARY_PROJECTS,
  MAX_WEEKLY_TARGET,
  MIN_WEEKLY_TARGET,
  type Milestone,
  MilestoneStatus,
  type OpenTaskResolution,
  type PreviousMainOutcome,
  type Project,
  ProjectStatus,
  type Task,
  TaskStatus,
} from './types';
import { isTaskOpen } from './progress';

export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainError';
  }
}

export function clampWeeklyTarget(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_WEEKLY_TARGET;
  return Math.max(MIN_WEEKLY_TARGET, Math.min(MAX_WEEKLY_TARGET, Math.round(value)));
}

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Validates a strict YYYY-MM-DD calendar date without timezone conversion.
 */
export function isValidDateOnly(value: string): boolean {
  const match = DATE_ONLY_REGEX.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function assertValidOptionalDateOnly(value: string | null | undefined, label: string): void {
  if (value === null || value === undefined || value === '') return;
  if (!isValidDateOnly(value)) {
    throw new DomainError(`${label} must be a valid calendar date (YYYY-MM-DD).`);
  }
}

export function isProjectEligibleForNewWork(project: Project): boolean {
  return (
    project.status === ProjectStatus.Active ||
    project.status === ProjectStatus.Planned ||
    project.status === ProjectStatus.Paused
  );
}

export function pickNextSecondarySlot(secondaries: Project[]): 1 | 2 {
  const hasSlot1 = secondaries.some((p) => p.attention_slot === 1);
  return hasSlot1 ? 2 : 1;
}

export function validateProjectFields(input: {
  name: string;
  desired_outcome: string;
  status: ProjectStatus;
  attention_role: AttentionRole;
  start_date?: string | null;
  deadline?: string | null;
}): void {
  if (!input.name.trim()) {
    throw new DomainError('Project name is required.');
  }
  if (!input.desired_outcome.trim()) {
    throw new DomainError('Desired outcome is required.');
  }
  if (input.status !== ProjectStatus.Active && input.attention_role !== AttentionRole.None) {
    throw new DomainError('Only Active projects can have a Main or Secondary attention role.');
  }
  assertValidOptionalDateOnly(input.start_date, 'Start date');
  assertValidOptionalDateOnly(input.deadline, 'Deadline');
}

export function getMainProject(projects: Project[]): Project | null {
  return (
    projects.find(
      (p) => p.status === ProjectStatus.Active && p.attention_role === AttentionRole.Main
    ) ?? null
  );
}

export function getSecondaryProjects(projects: Project[]): Project[] {
  return projects
    .filter(
      (p) => p.status === ProjectStatus.Active && p.attention_role === AttentionRole.Secondary
    )
    .sort((a, b) => {
      const slotA = a.attention_slot ?? 99;
      const slotB = b.attention_slot ?? 99;
      if (slotA !== slotB) return slotA - slotB;
      return a.created_at - b.created_at || a.id.localeCompare(b.id);
    });
}

/**
 * Pure portfolio invariant checker.
 */
export function assertPortfolioInvariants(projects: Project[]): void {
  const mains = projects.filter((p) => p.attention_role === AttentionRole.Main);
  const secondaries = projects.filter((p) => p.attention_role === AttentionRole.Secondary);
  if (mains.length > 1) {
    throw new DomainError('Only one project can hold the Main attention role.');
  }
  if (secondaries.length > MAX_SECONDARY_PROJECTS) {
    throw new DomainError('At most two projects can hold the Secondary attention role.');
  }
  const usedSlots = new Set<number>();
  for (const p of projects) {
    if (p.status !== ProjectStatus.Active && p.attention_role !== AttentionRole.None) {
      throw new DomainError(`Project "${p.name}" cannot hold an attention role while ${p.status}.`);
    }
    if (p.attention_role !== AttentionRole.Secondary && p.attention_slot !== null && p.attention_slot !== undefined) {
      throw new DomainError(`Project "${p.name}" cannot keep a Secondary slot without the Secondary role.`);
    }
    if (p.attention_role === AttentionRole.Secondary && (p.attention_slot === 1 || p.attention_slot === 2)) {
      if (usedSlots.has(p.attention_slot)) {
        throw new DomainError('Secondary projects cannot share the same Home slot.');
      }
      usedSlots.add(p.attention_slot);
    }
  }
}

/**
 * Atomically promotes a target Active project to Main.
 * Requires explicit previousMainOutcome if a different Main project exists.
 * Never silently displaces Secondary projects.
 */
export function applySetMainProject(
  projects: Project[],
  targetProjectId: string,
  nowMs: number,
  options?: {
    activateIfPlanned?: boolean;
    previousMainOutcome?: PreviousMainOutcome;
  }
): { projects: Project[]; changedIds: string[] } {
  const next = projects.map((p) => ({ ...p }));
  const target = next.find((p) => p.id === targetProjectId);
  if (!target) {
    throw new DomainError('Target project not found.');
  }

  const changed = new Set<string>();

  if (target.status === ProjectStatus.Planned) {
    if (!options?.activateIfPlanned) {
      throw new DomainError('Planned projects must be activated before becoming Main.');
    }
    target.status = ProjectStatus.Active;
    target.updated_at = nowMs;
    changed.add(target.id);
  } else if (target.status !== ProjectStatus.Active) {
    throw new DomainError(`Cannot set a ${target.status} project as Main. Return it to Active first.`);
  }

  const currentMain = next.find(
    (p) => p.attention_role === AttentionRole.Main && p.id !== target.id
  );

  // If target was Secondary, freeing its slot makes room for the previous Main if requested
  const wasTargetSecondary = target.attention_role === AttentionRole.Secondary;

  if (currentMain) {
    const outcome = options?.previousMainOutcome;
    if (!outcome) {
      throw new DomainError(
        `Another project ("${currentMain.name}") is already Main. Choose an outcome for it first.`
      );
    }

    if (outcome.kind === 'none') {
      currentMain.attention_role = AttentionRole.None;
      currentMain.attention_slot = null;
      currentMain.updated_at = nowMs;
      changed.add(currentMain.id);
    } else if (outcome.kind === 'pause') {
      currentMain.status = ProjectStatus.Paused;
      currentMain.attention_role = AttentionRole.None;
      currentMain.attention_slot = null;
      currentMain.updated_at = nowMs;
      changed.add(currentMain.id);
    } else if (outcome.kind === 'secondary') {
      const currentSecondaries = next.filter(
        (p) => p.attention_role === AttentionRole.Secondary && p.id !== target.id
      );
      let assignedSlot: 1 | 2;
      if (currentSecondaries.length >= MAX_SECONDARY_PROJECTS) {
        if (!outcome.displaceSecondaryId) {
          throw new DomainError(
            'Both Secondary slots are full. Choose which Secondary project should lose its role.'
          );
        }
        const displaced = currentSecondaries.find((p) => p.id === outcome.displaceSecondaryId);
        if (!displaced) {
          throw new DomainError('Selected Secondary project to displace was not found.');
        }
        assignedSlot =
          displaced.attention_slot ??
          pickNextSecondarySlot(currentSecondaries.filter((p) => p.id !== displaced.id));
        displaced.attention_role = AttentionRole.None;
        displaced.attention_slot = null;
        displaced.updated_at = nowMs;
        changed.add(displaced.id);
      } else {
        assignedSlot = pickNextSecondarySlot(currentSecondaries);
      }
      currentMain.attention_role = AttentionRole.Secondary;
      currentMain.attention_slot = assignedSlot;
      currentMain.updated_at = nowMs;
      changed.add(currentMain.id);
    }
  }

  if (target.attention_role !== AttentionRole.Main || wasTargetSecondary || target.attention_slot !== null) {
    target.attention_role = AttentionRole.Main;
    target.attention_slot = null;
    target.updated_at = nowMs;
    changed.add(target.id);
  }

  assertPortfolioInvariants(next);
  return { projects: next, changedIds: Array.from(changed) };
}

/**
 * Atomically sets a target Active project to Secondary.
 * If both slots are full, requires displaceSecondaryId.
 */
export function applySetSecondaryProject(
  projects: Project[],
  targetProjectId: string,
  nowMs: number,
  options?: {
    activateIfPlanned?: boolean;
    displaceSecondaryId?: string;
  }
): { projects: Project[]; changedIds: string[] } {
  const next = projects.map((p) => ({ ...p }));
  const target = next.find((p) => p.id === targetProjectId);
  if (!target) {
    throw new DomainError('Target project not found.');
  }

  const changed = new Set<string>();

  if (target.status === ProjectStatus.Planned) {
    if (!options?.activateIfPlanned) {
      throw new DomainError('Planned projects must be activated before becoming Secondary.');
    }
    target.status = ProjectStatus.Active;
    target.updated_at = nowMs;
    changed.add(target.id);
  } else if (target.status !== ProjectStatus.Active) {
    throw new DomainError(`Cannot set a ${target.status} project as Secondary. Return it to Active first.`);
  }

  if (target.attention_role === AttentionRole.Secondary) {
    if (target.attention_slot !== 1 && target.attention_slot !== 2) {
      const others = next.filter(
        (p) => p.attention_role === AttentionRole.Secondary && p.id !== target.id
      );
      target.attention_slot = pickNextSecondarySlot(others);
      target.updated_at = nowMs;
      changed.add(target.id);
    }
    assertPortfolioInvariants(next);
    return { projects: next, changedIds: Array.from(changed) };
  }

  const currentSecondaries = next.filter(
    (p) => p.attention_role === AttentionRole.Secondary && p.id !== target.id
  );
  let assignedSlot: 1 | 2;
  if (currentSecondaries.length >= MAX_SECONDARY_PROJECTS) {
    if (!options?.displaceSecondaryId) {
      throw new DomainError('Both Secondary slots are full. Choose which project to replace.');
    }
    const displaced = currentSecondaries.find((p) => p.id === options.displaceSecondaryId);
    if (!displaced) {
      throw new DomainError('Selected Secondary project to replace was not found.');
    }
    assignedSlot =
      displaced.attention_slot ??
      pickNextSecondarySlot(currentSecondaries.filter((p) => p.id !== displaced.id));
    displaced.attention_role = AttentionRole.None;
    displaced.attention_slot = null;
    displaced.updated_at = nowMs;
    changed.add(displaced.id);
  } else {
    assignedSlot = pickNextSecondarySlot(currentSecondaries);
  }

  target.attention_role = AttentionRole.Secondary;
  target.attention_slot = assignedSlot;
  target.updated_at = nowMs;
  changed.add(target.id);

  assertPortfolioInvariants(next);
  return { projects: next, changedIds: Array.from(changed) };
}

export function applyClearAttentionRole(project: Project, nowMs: number): Project {
  if (project.attention_role === AttentionRole.None && project.attention_slot === null) return project;
  return { ...project, attention_role: AttentionRole.None, attention_slot: null, updated_at: nowMs };
}

export function applyPauseProject(project: Project, nowMs: number): Project {
  if (project.status !== ProjectStatus.Active && project.status !== ProjectStatus.Planned) {
    throw new DomainError('Only Active or Planned projects can be paused.');
  }
  return {
    ...project,
    status: ProjectStatus.Paused,
    attention_role: AttentionRole.None,
    attention_slot: null,
    updated_at: nowMs,
  };
}

export function applyResumeProject(project: Project, nowMs: number): Project {
  if (project.status !== ProjectStatus.Paused) {
    throw new DomainError('Only Paused projects can be resumed.');
  }
  return {
    ...project,
    status: ProjectStatus.Active,
    attention_role: AttentionRole.None,
    attention_slot: null,
    updated_at: nowMs,
  };
}

export function applyArchiveProject(project: Project, nowMs: number): Project {
  if (project.status === ProjectStatus.Archived) return project;
  return {
    ...project,
    status: ProjectStatus.Archived,
    attention_role: AttentionRole.None,
    attention_slot: null,
    archived_at: nowMs,
    updated_at: nowMs,
  };
}

/**
 * Per 04 Section 5:
 * Restoring an Archived project clears archived_at and preserves task/milestone states.
 * If completed_at is set, returns to Completed; otherwise returns to Active.
 * Either way its attention_role is None.
 */
export function applyRestoreProject(project: Project, nowMs: number): Project {
  if (project.status !== ProjectStatus.Archived) {
    throw new DomainError('Only Archived projects can be restored.');
  }
  return {
    ...project,
    status: project.completed_at !== null ? ProjectStatus.Completed : ProjectStatus.Active,
    attention_role: AttentionRole.None,
    attention_slot: null,
    archived_at: null,
    updated_at: nowMs,
  };
}

/**
 * Reopening a Completed project clears completed_at and returns it to Active with attention_role None.
 */
export function applyReopenProject(project: Project, nowMs: number): Project {
  if (project.status !== ProjectStatus.Completed) {
    throw new DomainError('Only Completed projects can be reopened.');
  }
  return {
    ...project,
    status: ProjectStatus.Active,
    attention_role: AttentionRole.None,
    attention_slot: null,
    completed_at: null,
    updated_at: nowMs,
  };
}

/**
 * Reconciles a project's next_action_task_id so it always points to an existing,
 * non-deleted, incomplete task belonging to that project.
 */
export function reconcileNextAction(project: Project, tasks: Task[], nowMs: number): {
  project: Project;
  cleared: boolean;
} {
  if (!project.next_action_task_id) return { project, cleared: false };
  const ref = tasks.find(
    (t) =>
      t.id === project.next_action_task_id &&
      t.project_id === project.id &&
      isTaskOpen(t)
  );
  if (ref) return { project, cleared: false };
  return {
    project: {
      ...project,
      next_action_task_id: null,
      updated_at: nowMs,
    },
    cleared: true,
  };
}

/**
 * Derives updated milestone status after a task mutation per 02 Section 6 Screen 05:
 * - Never auto-completes a milestone.
 * - If milestone is Completed and now contains any open task -> returns to In progress.
 * - If milestone is Not started and now contains any In progress or Completed task -> becomes In progress.
 * - If milestone is In progress and has 0 eligible tasks (or all eligible are Todo) -> wait:
 *   "It is In progress once any of its tasks is In progress or Completed."
 *   Keep explicit completion untouched if no open tasks exist.
 */
export function reconcileMilestoneStatus(
  milestone: Milestone,
  allTasks: Task[],
  nowMs: number
): { milestone: Milestone; returnedToInProgress: boolean; becameInProgress: boolean } {
  const mTasks = allTasks.filter(
    (t) => t.milestone_id === milestone.id && t.project_id === milestone.project_id && t.deleted_at === null
  );
  const eligible = mTasks.filter((t) => t.status !== TaskStatus.Cancelled);
  const openCount = eligible.filter(
    (t) => t.status === TaskStatus.Todo || t.status === TaskStatus.InProgress
  ).length;
  const activeOrDoneCount = eligible.filter(
    (t) => t.status === TaskStatus.InProgress || t.status === TaskStatus.Completed
  ).length;

  if (milestone.status === MilestoneStatus.Completed && openCount > 0) {
    return {
      milestone: {
        ...milestone,
        status: MilestoneStatus.InProgress,
        completed_at: null,
        updated_at: nowMs,
      },
      returnedToInProgress: true,
      becameInProgress: false,
    };
  }

  if (milestone.status === MilestoneStatus.NotStarted && activeOrDoneCount > 0) {
    return {
      milestone: {
        ...milestone,
        status: MilestoneStatus.InProgress,
        updated_at: nowMs,
      },
      returnedToInProgress: false,
      becameInProgress: true,
    };
  }

  if (milestone.status === MilestoneStatus.InProgress && activeOrDoneCount === 0) {
    return {
      milestone: {
        ...milestone,
        status: MilestoneStatus.NotStarted,
        updated_at: nowMs,
      },
      returnedToInProgress: false,
      becameInProgress: false,
    };
  }

  return { milestone, returnedToInProgress: false, becameInProgress: false };
}

export function canCompleteMilestone(milestone: Milestone, allTasks: Task[]): {
  allowed: boolean;
  openCount: number;
} {
  const openCount = allTasks.filter(
    (t) =>
      t.milestone_id === milestone.id &&
      t.project_id === milestone.project_id &&
      isTaskOpen(t)
  ).length;
  return { allowed: openCount === 0, openCount };
}

export function applyCompleteMilestone(
  milestone: Milestone,
  allTasks: Task[],
  nowMs: number
): Milestone {
  const check = canCompleteMilestone(milestone, allTasks);
  if (!check.allowed) {
    throw new DomainError(
      `Finish, cancel, or move ${check.openCount} open task${check.openCount === 1 ? '' : 's'} before completing this milestone.`
    );
  }
  return {
    ...milestone,
    status: MilestoneStatus.Completed,
    completed_at: nowMs,
    updated_at: nowMs,
  };
}

export function applyReopenMilestone(
  milestone: Milestone,
  allTasks: Task[],
  nowMs: number
): Milestone {
  const mTasks = allTasks.filter(
    (t) =>
      t.milestone_id === milestone.id &&
      t.project_id === milestone.project_id &&
      t.deleted_at === null &&
      t.status !== TaskStatus.Cancelled
  );
  const hasProgress = mTasks.some(
    (t) => t.status === TaskStatus.InProgress || t.status === TaskStatus.Completed
  );
  return {
    ...milestone,
    status: hasProgress ? MilestoneStatus.InProgress : MilestoneStatus.NotStarted,
    completed_at: null,
    updated_at: nowMs,
  };
}

export interface CompleteProjectTaskChange {
  taskId: string;
  title: string;
  action: 'complete' | 'cancel' | 'move';
  fromProjectId: string;
  fromStatus: TaskStatus;
  toProjectId: string;
  toStatus: TaskStatus;
}

export interface CompleteProjectMilestoneChange {
  milestoneId: string;
  name: string;
  fromStatus: MilestoneStatus;
  toStatus: MilestoneStatus;
}

/**
 * Validates and applies explicit resolutions for open tasks when completing a project.
 */
export function applyCompleteProjectWithResolutions(
  projects: Project[],
  milestones: Milestone[],
  tasks: Task[],
  projectId: string,
  resolutions: Record<string, OpenTaskResolution>,
  nowMs: number
): {
  projects: Project[];
  milestones: Milestone[];
  tasks: Task[];
  taskChanges: CompleteProjectTaskChange[];
  milestoneChanges: CompleteProjectMilestoneChange[];
} {
  const nextProjects = projects.map((p) => ({ ...p }));
  const nextTasks = tasks.map((t) => ({ ...t }));
  const nextMilestones = milestones.map((m) => ({ ...m }));
  const taskChanges: CompleteProjectTaskChange[] = [];
  const milestoneChanges: CompleteProjectMilestoneChange[] = [];

  const project = nextProjects.find((p) => p.id === projectId);
  if (!project) throw new DomainError('Project not found.');
  if (project.status === ProjectStatus.Archived) {
    throw new DomainError('Restore this archived project before completing it.');
  }

  const openTasks = nextTasks.filter((t) => t.project_id === projectId && isTaskOpen(t));
  for (const task of openTasks) {
    const res = resolutions[task.id];
    if (!res) {
      throw new DomainError(`Choose how to handle open task "${task.title}".`);
    }
    const fromStatus = task.status;
    if (res.action === 'complete') {
      task.status = TaskStatus.Completed;
      task.completed_at = nowMs;
      task.updated_at = nowMs;
      taskChanges.push({
        taskId: task.id,
        title: task.title,
        action: 'complete',
        fromProjectId: projectId,
        fromStatus,
        toProjectId: projectId,
        toStatus: TaskStatus.Completed,
      });
    } else if (res.action === 'cancel') {
      task.status = TaskStatus.Cancelled;
      task.completed_at = null;
      task.updated_at = nowMs;
      taskChanges.push({
        taskId: task.id,
        title: task.title,
        action: 'cancel',
        fromProjectId: projectId,
        fromStatus,
        toProjectId: projectId,
        toStatus: TaskStatus.Cancelled,
      });
    } else if (res.action === 'leave_open') {
      // Leave untouched inside completed project
    } else if (res.action === 'move') {
      const targetProj = nextProjects.find((p) => p.id === res.targetProjectId);
      if (
        !targetProj ||
        targetProj.id === projectId ||
        !isProjectEligibleForNewWork(targetProj)
      ) {
        throw new DomainError(
          `Choose an Active, Planned, or Paused project to move task "${task.title}".`
        );
      }
      task.project_id = targetProj.id;
      task.milestone_id = null;
      task.updated_at = nowMs;
      taskChanges.push({
        taskId: task.id,
        title: task.title,
        action: 'move',
        fromProjectId: projectId,
        fromStatus,
        toProjectId: targetProj.id,
        toStatus: task.status,
      });
    }
  }

  project.status = ProjectStatus.Completed;
  project.attention_role = AttentionRole.None;
  project.attention_slot = null;
  project.completed_at = nowMs;
  project.updated_at = nowMs;

  // Clear next action if the referenced task is no longer open in this project
  if (project.next_action_task_id) {
    const ref = nextTasks.find(
      (t) => t.id === project.next_action_task_id && t.project_id === project.id && isTaskOpen(t)
    );
    if (!ref) {
      project.next_action_task_id = null;
    }
  }

  // Reconcile affected milestones
  for (let i = 0; i < nextMilestones.length; i++) {
    const before = nextMilestones[i];
    const reconciled = reconcileMilestoneStatus(before, nextTasks, nowMs);
    nextMilestones[i] = reconciled.milestone;
    if (reconciled.milestone.status !== before.status) {
      milestoneChanges.push({
        milestoneId: before.id,
        name: before.name,
        fromStatus: before.status,
        toStatus: reconciled.milestone.status,
      });
    }
  }

  assertPortfolioInvariants(nextProjects);
  return {
    projects: nextProjects,
    milestones: nextMilestones,
    tasks: nextTasks,
    taskChanges,
    milestoneChanges,
  };
}
