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

export function validateProjectFields(input: {
  name: string;
  desired_outcome: string;
  status: ProjectStatus;
  attention_role: AttentionRole;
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
    .sort((a, b) => a.updated_at - b.updated_at || a.created_at - b.created_at);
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
  for (const p of projects) {
    if (p.status !== ProjectStatus.Active && p.attention_role !== AttentionRole.None) {
      throw new DomainError(`Project "${p.name}" cannot hold an attention role while ${p.status}.`);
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
      currentMain.updated_at = nowMs;
      changed.add(currentMain.id);
    } else if (outcome.kind === 'pause') {
      currentMain.status = ProjectStatus.Paused;
      currentMain.attention_role = AttentionRole.None;
      currentMain.updated_at = nowMs;
      changed.add(currentMain.id);
    } else if (outcome.kind === 'secondary') {
      const currentSecondaries = next.filter(
        (p) => p.attention_role === AttentionRole.Secondary && p.id !== target.id
      );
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
        displaced.attention_role = AttentionRole.None;
        displaced.updated_at = nowMs;
        changed.add(displaced.id);
      }
      currentMain.attention_role = AttentionRole.Secondary;
      currentMain.updated_at = nowMs;
      changed.add(currentMain.id);
    }
  }

  if (target.attention_role !== AttentionRole.Main || wasTargetSecondary) {
    target.attention_role = AttentionRole.Main;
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
    return { projects: next, changedIds: Array.from(changed) };
  }

  const currentSecondaries = next.filter(
    (p) => p.attention_role === AttentionRole.Secondary && p.id !== target.id
  );
  if (currentSecondaries.length >= MAX_SECONDARY_PROJECTS) {
    if (!options?.displaceSecondaryId) {
      throw new DomainError('Both Secondary slots are full. Choose which project to replace.');
    }
    const displaced = currentSecondaries.find((p) => p.id === options.displaceSecondaryId);
    if (!displaced) {
      throw new DomainError('Selected Secondary project to replace was not found.');
    }
    displaced.attention_role = AttentionRole.None;
    displaced.updated_at = nowMs;
    changed.add(displaced.id);
  }

  target.attention_role = AttentionRole.Secondary;
  target.updated_at = nowMs;
  changed.add(target.id);

  assertPortfolioInvariants(next);
  return { projects: next, changedIds: Array.from(changed) };
}

export function applyClearAttentionRole(project: Project, nowMs: number): Project {
  if (project.attention_role === AttentionRole.None) return project;
  return { ...project, attention_role: AttentionRole.None, updated_at: nowMs };
}

export function applyPauseProject(project: Project, nowMs: number): Project {
  if (project.status !== ProjectStatus.Active && project.status !== ProjectStatus.Planned) {
    throw new DomainError('Only Active or Planned projects can be paused.');
  }
  return {
    ...project,
    status: ProjectStatus.Paused,
    attention_role: AttentionRole.None,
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
    updated_at: nowMs,
  };
}

export function applyArchiveProject(project: Project, nowMs: number): Project {
  if (project.status === ProjectStatus.Archived) return project;
  return {
    ...project,
    status: ProjectStatus.Archived,
    attention_role: AttentionRole.None,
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
): { projects: Project[]; milestones: Milestone[]; tasks: Task[] } {
  const nextProjects = projects.map((p) => ({ ...p }));
  const nextTasks = tasks.map((t) => ({ ...t }));
  const nextMilestones = milestones.map((m) => ({ ...m }));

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
    if (res.action === 'complete') {
      task.status = TaskStatus.Completed;
      task.completed_at = nowMs;
      task.updated_at = nowMs;
    } else if (res.action === 'cancel') {
      task.status = TaskStatus.Cancelled;
      task.completed_at = null;
      task.updated_at = nowMs;
    } else if (res.action === 'leave_open') {
      // Leave untouched inside completed project
    } else if (res.action === 'move') {
      const targetProj = nextProjects.find((p) => p.id === res.targetProjectId);
      if (!targetProj || targetProj.id === projectId || targetProj.status === ProjectStatus.Archived) {
        throw new DomainError(`Invalid target project for moving task "${task.title}".`);
      }
      task.project_id = targetProj.id;
      task.milestone_id = null;
      task.updated_at = nowMs;
    }
  }

  project.status = ProjectStatus.Completed;
  project.attention_role = AttentionRole.None;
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
    const reconciled = reconcileMilestoneStatus(nextMilestones[i], nextTasks, nowMs);
    nextMilestones[i] = reconciled.milestone;
  }

  assertPortfolioInvariants(nextProjects);
  return { projects: nextProjects, milestones: nextMilestones, tasks: nextTasks };
}
