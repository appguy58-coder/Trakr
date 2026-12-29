import {
  type ActivityRecord,
  AttentionRole,
  DEFAULT_WEEKLY_TARGET,
  type InboxItem,
  InboxItemType,
  InboxProcessingStatus,
  type Milestone,
  MilestoneStatus,
  type OpenTaskResolution,
  type PreviousMainOutcome,
  Priority,
  type Project,
  ProjectStatus,
  type Task,
  TaskStatus,
  type TrakrSnapshot,
} from '../domain/types';
import {
  applyArchiveProject,
  applyClearAttentionRole,
  applyCompleteMilestone,
  applyCompleteProjectWithResolutions,
  applyPauseProject,
  applyReopenMilestone,
  applyReopenProject,
  applyRestoreProject,
  applyResumeProject,
  applySetMainProject,
  applySetSecondaryProject,
  assertValidOptionalDateOnly,
  clampWeeklyTarget,
  DomainError,
  isProjectEligibleForNewWork,
  reconcileMilestoneStatus,
  reconcileNextAction,
  validateProjectFields,
} from '../domain/rules';
import {
  type ImportedProjectDraft,
  MAX_IMPORT_MILESTONES,
  MAX_IMPORT_TASKS,
} from '../domain/importMarkdown';
import { calculateProjectProgress } from '../domain/progress';
import { generateId } from './storage';

function makeActivity(
  entity_type: ActivityRecord['entity_type'],
  entity_id: string,
  event_type: string,
  summary: string,
  created_at: number,
  before?: unknown,
  after?: unknown
): ActivityRecord {
  return {
    id: generateId(),
    entity_type,
    entity_id,
    event_type,
    summary,
    before_json: before === undefined ? null : JSON.stringify(before),
    after_json: after === undefined ? null : JSON.stringify(after),
    created_at,
  };
}

function assertProjectEligible(projects: Project[], projectId: string, actionLabel: string): Project {
  const project = projects.find((p) => p.id === projectId);
  if (!project) {
    throw new DomainError('Selected project was not found.');
  }
  if (!isProjectEligibleForNewWork(project)) {
    throw new DomainError(
      `Cannot ${actionLabel} on a ${project.status} project. Reopen or restore "${project.name}" first.`
    );
  }
  return project;
}

function buildRoleChangeActivities(
  beforeProjects: Project[],
  afterProjects: Project[],
  changedIds: string[],
  nowMs: number
): ActivityRecord[] {
  const beforeMap = new Map(beforeProjects.map((p) => [p.id, p]));
  const afterMap = new Map(afterProjects.map((p) => [p.id, p]));
  const activities: ActivityRecord[] = [];

  for (const id of changedIds) {
    const before = beforeMap.get(id);
    const after = afterMap.get(id);
    if (!after) continue;
    if (
      before &&
      before.status === after.status &&
      before.attention_role === after.attention_role &&
      before.attention_slot === after.attention_slot
    ) {
      continue;
    }

    let summary: string;
    if (after.attention_role === AttentionRole.Main) {
      summary = `Set "${after.name}" as Main project`;
    } else if (after.attention_role === AttentionRole.Secondary) {
      summary = `Set "${after.name}" as Secondary project (slot ${after.attention_slot ?? '?'})`;
    } else if (before?.status !== ProjectStatus.Paused && after.status === ProjectStatus.Paused) {
      summary = `Paused "${after.name}" and cleared attention role`;
    } else if (before?.attention_role !== AttentionRole.None) {
      summary = `Removed attention role from "${after.name}"`;
    } else {
      summary = `Activated "${after.name}"`;
    }

    activities.push(
      makeActivity(
        'project',
        id,
        'attention_role_changed',
        summary,
        nowMs,
        before
          ? {
              status: before.status,
              attention_role: before.attention_role,
              attention_slot: before.attention_slot,
            }
          : undefined,
        {
          status: after.status,
          attention_role: after.attention_role,
          attention_slot: after.attention_slot,
        }
      )
    );
  }

  return activities;
}

export function getWeeklyTarget(snapshot: TrakrSnapshot): number {
  const pref = snapshot.preferences.find((p) => p.key === 'weekly_task_target');
  if (!pref) return DEFAULT_WEEKLY_TARGET;
  const num = Number.parseInt(pref.value, 10);
  return clampWeeklyTarget(num);
}

export function getLastBackupExportedAt(snapshot: TrakrSnapshot): number | null {
  const pref = snapshot.preferences.find((p) => p.key === 'last_backup_exported_at');
  if (!pref) return null;
  const num = Number.parseInt(pref.value, 10);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function getHasCompletedOnboarding(snapshot: TrakrSnapshot): boolean {
  return snapshot.preferences.some((p) => p.key === 'onboarding_seen' && p.value === 'true');
}

export function setPreferenceMut(
  snapshot: TrakrSnapshot,
  key: string,
  value: string,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const existing = snapshot.preferences.find((p) => p.key === key);
  if (existing && existing.value === value) return snapshot;
  const nextPrefs = existing
    ? snapshot.preferences.map((p) => (p.key === key ? { ...p, value, updated_at: nowMs } : p))
    : [...snapshot.preferences, { key, value, updated_at: nowMs }];
  const activity =
    key === 'weekly_task_target'
      ? [
          makeActivity(
            'preference',
            key,
            'weekly_target_changed',
            `Weekly target set to ${value} tasks`,
            nowMs,
            existing?.value ?? String(DEFAULT_WEEKLY_TARGET),
            value
          ),
        ]
      : [];
  return {
    ...snapshot,
    preferences: nextPrefs,
    activity_records: [...activity, ...snapshot.activity_records],
  };
}

export interface CreateProjectInput {
  name: string;
  desired_outcome: string;
  description?: string | null;
  priority?: Priority;
  status?: ProjectStatus.Active | ProjectStatus.Planned;
  attention_role?: AttentionRole;
  start_date?: string | null;
  deadline?: string | null;
  notes?: string | null;
  first_milestone_name?: string | null;
  previousMainOutcome?: PreviousMainOutcome;
  displaceSecondaryId?: string;
}

export function createProjectMut(
  snapshot: TrakrSnapshot,
  input: CreateProjectInput,
  nowMs: number = Date.now()
): { snapshot: TrakrSnapshot; project: Project } {
  const status = input.status ?? ProjectStatus.Active;
  const desiredRole = input.attention_role ?? AttentionRole.None;
  const startDate = input.start_date || null;
  const deadline = input.deadline || null;

  validateProjectFields({
    name: input.name,
    desired_outcome: input.desired_outcome,
    status,
    attention_role: desiredRole,
    start_date: startDate,
    deadline,
  });

  const project: Project = {
    id: generateId(),
    name: input.name.trim(),
    description: input.description?.trim() || null,
    desired_outcome: input.desired_outcome.trim(),
    priority: input.priority ?? Priority.Medium,
    status,
    attention_role: AttentionRole.None, // Assigned atomically below if Main/Secondary
    attention_slot: null,
    start_date: startDate,
    deadline,
    next_action_task_id: null,
    notes: input.notes?.trim() || null,
    created_at: nowMs,
    updated_at: nowMs,
    completed_at: null,
    archived_at: null,
  };

  let nextProjects = [...snapshot.projects, project];
  const roleActivities: ActivityRecord[] = [];

  if (desiredRole === AttentionRole.Main) {
    const res = applySetMainProject(nextProjects, project.id, nowMs, {
      previousMainOutcome: input.previousMainOutcome,
    });
    roleActivities.push(
      ...buildRoleChangeActivities(
        nextProjects,
        res.projects,
        res.changedIds.filter((id) => id !== project.id),
        nowMs
      )
    );
    nextProjects = res.projects;
  } else if (desiredRole === AttentionRole.Secondary) {
    const res = applySetSecondaryProject(nextProjects, project.id, nowMs, {
      displaceSecondaryId: input.displaceSecondaryId,
    });
    roleActivities.push(
      ...buildRoleChangeActivities(
        nextProjects,
        res.projects,
        res.changedIds.filter((id) => id !== project.id),
        nowMs
      )
    );
    nextProjects = res.projects;
  }

  const created = nextProjects.find((p) => p.id === project.id)!;
  const nextMilestones = [...snapshot.milestones];
  const activities: ActivityRecord[] = [
    makeActivity('project', created.id, 'project_created', `Created project "${created.name}"`, nowMs, undefined, {
      status: created.status,
      priority: created.priority,
      attention_role: created.attention_role,
      attention_slot: created.attention_slot,
    }),
    ...roleActivities,
  ];

  if (input.first_milestone_name?.trim()) {
    const m: Milestone = {
      id: generateId(),
      project_id: created.id,
      name: input.first_milestone_name.trim(),
      description: null,
      completion_criteria: null,
      start_date: null,
      target_date: null,
      sort_order: 0,
      status: MilestoneStatus.NotStarted,
      created_at: nowMs,
      updated_at: nowMs,
      completed_at: null,
      deleted_at: null,
    };
    nextMilestones.push(m);
    activities.push(
      makeActivity('milestone', m.id, 'milestone_created', `Added milestone "${m.name}"`, nowMs)
    );
  }

  return {
    snapshot: {
      ...snapshot,
      projects: nextProjects,
      milestones: nextMilestones,
      activity_records: [...activities, ...snapshot.activity_records],
    },
    project: created,
  };
}

export function updateProjectMut(
  snapshot: TrakrSnapshot,
  projectId: string,
  patch: Partial<
    Pick<Project, 'name' | 'description' | 'desired_outcome' | 'priority' | 'start_date' | 'deadline' | 'notes'>
  >,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.projects.find((p) => p.id === projectId);
  if (!target) throw new DomainError('Project not found.');
  const updated: Project = {
    ...target,
    name: patch.name !== undefined ? patch.name.trim() : target.name,
    description:
      patch.description !== undefined ? patch.description?.trim() || null : target.description,
    desired_outcome:
      patch.desired_outcome !== undefined ? patch.desired_outcome.trim() : target.desired_outcome,
    priority: patch.priority !== undefined ? patch.priority : target.priority,
    start_date: patch.start_date !== undefined ? patch.start_date || null : target.start_date,
    deadline: patch.deadline !== undefined ? patch.deadline || null : target.deadline,
    notes: patch.notes !== undefined ? patch.notes?.trim() || null : target.notes,
    updated_at: nowMs,
  };
  validateProjectFields(updated);

  const trackedFields: Array<
    keyof Pick<Project, 'name' | 'description' | 'desired_outcome' | 'priority' | 'start_date' | 'deadline' | 'notes'>
  > = ['name', 'description', 'desired_outcome', 'priority', 'start_date', 'deadline', 'notes'];

  const beforeDiff: Record<string, unknown> = {};
  const afterDiff: Record<string, unknown> = {};
  const changedKeys: string[] = [];

  for (const key of trackedFields) {
    if (target[key] !== updated[key]) {
      beforeDiff[key] = target[key];
      afterDiff[key] = updated[key];
      changedKeys.push(key);
    }
  }

  if (changedKeys.length === 0) {
    return snapshot;
  }

  const summary =
    changedKeys.length === 1 && changedKeys[0] === 'priority'
      ? `Changed priority of "${updated.name}" to ${updated.priority}`
      : changedKeys.length === 1 && changedKeys[0] === 'notes'
        ? `Updated notes for "${updated.name}"`
        : `Updated project "${updated.name}" (${changedKeys.map((k) => k.replace('_', ' ')).join(', ')})`;

  return {
    ...snapshot,
    projects: snapshot.projects.map((p) => (p.id === projectId ? updated : p)),
    activity_records: [
      makeActivity('project', projectId, 'project_updated', summary, nowMs, beforeDiff, afterDiff),
      ...snapshot.activity_records,
    ],
  };
}

export function activatePlannedProjectMut(
  snapshot: TrakrSnapshot,
  projectId: string,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.projects.find((p) => p.id === projectId);
  if (!target) throw new DomainError('Project not found.');
  if (target.status !== ProjectStatus.Planned) return snapshot;
  const updated: Project = { ...target, status: ProjectStatus.Active, updated_at: nowMs };
  return {
    ...snapshot,
    projects: snapshot.projects.map((p) => (p.id === projectId ? updated : p)),
    activity_records: [
      makeActivity('project', projectId, 'project_activated', `Activated "${updated.name}"`, nowMs, { status: target.status }, { status: updated.status }),
      ...snapshot.activity_records,
    ],
  };
}

export function setMainProjectMut(
  snapshot: TrakrSnapshot,
  projectId: string,
  options?: { activateIfPlanned?: boolean; previousMainOutcome?: PreviousMainOutcome },
  nowMs: number = Date.now()
): TrakrSnapshot {
  const res = applySetMainProject(snapshot.projects, projectId, nowMs, options);
  const activities = buildRoleChangeActivities(snapshot.projects, res.projects, res.changedIds, nowMs);
  return {
    ...snapshot,
    projects: res.projects,
    activity_records: [...activities, ...snapshot.activity_records],
  };
}

export function setSecondaryProjectMut(
  snapshot: TrakrSnapshot,
  projectId: string,
  options?: { activateIfPlanned?: boolean; displaceSecondaryId?: string },
  nowMs: number = Date.now()
): TrakrSnapshot {
  const res = applySetSecondaryProject(snapshot.projects, projectId, nowMs, options);
  const activities = buildRoleChangeActivities(snapshot.projects, res.projects, res.changedIds, nowMs);
  return {
    ...snapshot,
    projects: res.projects,
    activity_records: [...activities, ...snapshot.activity_records],
  };
}

export function clearRoleMut(
  snapshot: TrakrSnapshot,
  projectId: string,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.projects.find((p) => p.id === projectId);
  if (!target) throw new DomainError('Project not found.');
  if (target.attention_role === AttentionRole.None && target.attention_slot === null) {
    return snapshot;
  }
  const updated = applyClearAttentionRole(target, nowMs);
  return {
    ...snapshot,
    projects: snapshot.projects.map((p) => (p.id === projectId ? updated : p)),
    activity_records: [
      makeActivity(
        'project',
        projectId,
        'attention_role_changed',
        `Removed attention role from "${target.name}"`,
        nowMs,
        { attention_role: target.attention_role, attention_slot: target.attention_slot },
        { attention_role: AttentionRole.None, attention_slot: null }
      ),
      ...snapshot.activity_records,
    ],
  };
}

export function pauseProjectMut(snapshot: TrakrSnapshot, projectId: string, nowMs: number = Date.now()): TrakrSnapshot {
  const target = snapshot.projects.find((p) => p.id === projectId);
  if (!target) throw new DomainError('Project not found.');
  const updated = applyPauseProject(target, nowMs);
  return {
    ...snapshot,
    projects: snapshot.projects.map((p) => (p.id === projectId ? updated : p)),
    activity_records: [
      makeActivity('project', projectId, 'project_paused', `Paused "${target.name}"`, nowMs, { status: target.status, attention_role: target.attention_role }, { status: updated.status, attention_role: updated.attention_role }),
      ...snapshot.activity_records,
    ],
  };
}

export function resumeProjectMut(snapshot: TrakrSnapshot, projectId: string, nowMs: number = Date.now()): TrakrSnapshot {
  const target = snapshot.projects.find((p) => p.id === projectId);
  if (!target) throw new DomainError('Project not found.');
  const updated = applyResumeProject(target, nowMs);
  return {
    ...snapshot,
    projects: snapshot.projects.map((p) => (p.id === projectId ? updated : p)),
    activity_records: [
      makeActivity('project', projectId, 'project_resumed', `Resumed "${target.name}" as Active (no role)`, nowMs, { status: target.status }, { status: updated.status, attention_role: updated.attention_role }),
      ...snapshot.activity_records,
    ],
  };
}

export function archiveProjectMut(snapshot: TrakrSnapshot, projectId: string, nowMs: number = Date.now()): TrakrSnapshot {
  const target = snapshot.projects.find((p) => p.id === projectId);
  if (!target) throw new DomainError('Project not found.');
  if (target.status === ProjectStatus.Archived) return snapshot;
  const updated = applyArchiveProject(target, nowMs);
  return {
    ...snapshot,
    projects: snapshot.projects.map((p) => (p.id === projectId ? updated : p)),
    activity_records: [
      makeActivity('project', projectId, 'project_archived', `Archived "${target.name}"`, nowMs, { status: target.status, attention_role: target.attention_role }, { status: updated.status }),
      ...snapshot.activity_records,
    ],
  };
}

export function restoreProjectMut(snapshot: TrakrSnapshot, projectId: string, nowMs: number = Date.now()): TrakrSnapshot {
  const target = snapshot.projects.find((p) => p.id === projectId);
  if (!target) throw new DomainError('Project not found.');
  const updated = applyRestoreProject(target, nowMs);
  return {
    ...snapshot,
    projects: snapshot.projects.map((p) => (p.id === projectId ? updated : p)),
    activity_records: [
      makeActivity('project', projectId, 'project_restored', `Restored "${target.name}" as ${updated.status} (no role)`, nowMs, { status: target.status }, { status: updated.status }),
      ...snapshot.activity_records,
    ],
  };
}

export function reopenProjectMut(snapshot: TrakrSnapshot, projectId: string, nowMs: number = Date.now()): TrakrSnapshot {
  const target = snapshot.projects.find((p) => p.id === projectId);
  if (!target) throw new DomainError('Project not found.');
  const updated = applyReopenProject(target, nowMs);
  return {
    ...snapshot,
    projects: snapshot.projects.map((p) => (p.id === projectId ? updated : p)),
    activity_records: [
      makeActivity('project', projectId, 'project_reopened', `Reopened "${target.name}" as Active (no role)`, nowMs, { status: target.status }, { status: updated.status }),
      ...snapshot.activity_records,
    ],
  };
}

export function completeProjectMut(
  snapshot: TrakrSnapshot,
  projectId: string,
  resolutions: Record<string, OpenTaskResolution>,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.projects.find((p) => p.id === projectId);
  if (!target) throw new DomainError('Project not found.');
  const preProgress = calculateProjectProgress(target, snapshot.milestones, snapshot.tasks, {
    ignoreCompletedLifecycle: true,
  });

  const res = applyCompleteProjectWithResolutions(
    snapshot.projects,
    snapshot.milestones,
    snapshot.tasks,
    projectId,
    resolutions,
    nowMs
  );

  const activities: ActivityRecord[] = [
    makeActivity(
      'project',
      projectId,
      'project_completed',
      `Completed "${target.name}" (pre-completion progress: ${preProgress.displayPercent !== null ? `${preProgress.displayPercent}%` : 'Not started'})`,
      nowMs,
      { status: target.status, calculated_progress: preProgress.percentage },
      { status: ProjectStatus.Completed, display_progress: 100 }
    ),
  ];

  for (const tc of res.taskChanges) {
    if (tc.action === 'complete') {
      activities.push(
        makeActivity(
          'task',
          tc.taskId,
          'task_status_changed',
          `Completed task "${tc.title}" while completing "${target.name}"`,
          nowMs,
          { status: tc.fromStatus, project_id: tc.fromProjectId },
          { status: tc.toStatus, project_id: tc.toProjectId }
        )
      );
    } else if (tc.action === 'cancel') {
      activities.push(
        makeActivity(
          'task',
          tc.taskId,
          'task_status_changed',
          `Cancelled task "${tc.title}" while completing "${target.name}"`,
          nowMs,
          { status: tc.fromStatus, project_id: tc.fromProjectId },
          { status: tc.toStatus, project_id: tc.toProjectId }
        )
      );
    } else if (tc.action === 'move') {
      const destName = res.projects.find((p) => p.id === tc.toProjectId)?.name ?? 'another project';
      activities.push(
        makeActivity(
          'task',
          tc.taskId,
          'task_moved',
          `Moved task "${tc.title}" from "${target.name}" to "${destName}"`,
          nowMs,
          { project_id: tc.fromProjectId },
          { project_id: tc.toProjectId }
        )
      );
    }
  }

  for (const mc of res.milestoneChanges) {
    activities.push(
      makeActivity(
        'milestone',
        mc.milestoneId,
        'milestone_status_changed',
        `Milestone "${mc.name}" changed from ${mc.fromStatus.replace('_', ' ')} to ${mc.toStatus.replace('_', ' ')}`,
        nowMs,
        { status: mc.fromStatus },
        { status: mc.toStatus }
      )
    );
  }

  return {
    ...snapshot,
    projects: res.projects,
    milestones: res.milestones,
    tasks: res.tasks,
    activity_records: [...activities, ...snapshot.activity_records],
  };
}

export function createMilestoneMut(
  snapshot: TrakrSnapshot,
  input: {
    project_id: string;
    name: string;
    description?: string | null;
    completion_criteria?: string | null;
    start_date?: string | null;
    target_date?: string | null;
  },
  nowMs: number = Date.now()
): { snapshot: TrakrSnapshot; milestone: Milestone } {
  if (!input.name.trim()) throw new DomainError('Milestone name is required.');
  assertProjectEligible(snapshot.projects, input.project_id, 'add a milestone');
  const startDate = input.start_date || null;
  const targetDate = input.target_date || null;
  assertValidOptionalDateOnly(startDate, 'Start date');
  assertValidOptionalDateOnly(targetDate, 'Target date');
  if (startDate && targetDate && startDate > targetDate) {
    throw new DomainError('Milestone start date cannot be after target date.');
  }

  const existing = snapshot.milestones.filter(
    (m) => m.project_id === input.project_id && m.deleted_at === null
  );
  const milestone: Milestone = {
    id: generateId(),
    project_id: input.project_id,
    name: input.name.trim(),
    description: input.description?.trim() || null,
    completion_criteria: input.completion_criteria?.trim() || null,
    start_date: startDate,
    target_date: targetDate,
    sort_order: existing.length,
    status: MilestoneStatus.NotStarted,
    created_at: nowMs,
    updated_at: nowMs,
    completed_at: null,
    deleted_at: null,
  };
  return {
    snapshot: {
      ...snapshot,
      milestones: [...snapshot.milestones, milestone],
      activity_records: [
        makeActivity('milestone', milestone.id, 'milestone_created', `Added milestone "${milestone.name}"`, nowMs),
        ...snapshot.activity_records,
      ],
    },
    milestone,
  };
}

export function updateMilestoneMut(
  snapshot: TrakrSnapshot,
  milestoneId: string,
  patch: Partial<
    Pick<Milestone, 'name' | 'description' | 'completion_criteria' | 'start_date' | 'target_date'>
  >,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.milestones.find((m) => m.id === milestoneId && m.deleted_at === null);
  if (!target) throw new DomainError('Milestone not found.');
  const nextName = patch.name !== undefined ? patch.name.trim() : target.name;
  if (!nextName) throw new DomainError('Milestone name is required.');
  const nextStartDate =
    patch.start_date !== undefined ? patch.start_date || null : (target.start_date ?? null);
  const nextTargetDate =
    patch.target_date !== undefined ? patch.target_date || null : target.target_date;
  assertValidOptionalDateOnly(nextStartDate, 'Start date');
  assertValidOptionalDateOnly(nextTargetDate, 'Target date');
  if (nextStartDate && nextTargetDate && nextStartDate > nextTargetDate) {
    throw new DomainError('Milestone start date cannot be after target date.');
  }

  const updated: Milestone = {
    ...target,
    name: nextName,
    description:
      patch.description !== undefined ? patch.description?.trim() || null : target.description,
    completion_criteria:
      patch.completion_criteria !== undefined
        ? patch.completion_criteria?.trim() || null
        : target.completion_criteria,
    start_date: nextStartDate,
    target_date: nextTargetDate,
    updated_at: nowMs,
  };
  return {
    ...snapshot,
    milestones: snapshot.milestones.map((m) => (m.id === milestoneId ? updated : m)),
    activity_records: [
      makeActivity('milestone', milestoneId, 'milestone_updated', `Updated milestone "${updated.name}"`, nowMs),
      ...snapshot.activity_records,
    ],
  };
}

export function reorderMilestoneMut(
  snapshot: TrakrSnapshot,
  milestoneId: string,
  direction: 'up' | 'down',
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.milestones.find((m) => m.id === milestoneId && m.deleted_at === null);
  if (!target) return snapshot;
  const siblings = snapshot.milestones
    .filter((m) => m.project_id === target.project_id && m.deleted_at === null)
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at);
  const idx = siblings.findIndex((m) => m.id === milestoneId);
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= siblings.length) return snapshot;

  const reordered = [...siblings];
  const [moved] = reordered.splice(idx, 1);
  reordered.splice(swapIdx, 0, moved);

  const orderMap = new Map(reordered.map((m, i) => [m.id, i]));
  return {
    ...snapshot,
    milestones: snapshot.milestones.map((m) =>
      orderMap.has(m.id) ? { ...m, sort_order: orderMap.get(m.id)!, updated_at: nowMs } : m
    ),
  };
}

export function completeMilestoneMut(
  snapshot: TrakrSnapshot,
  milestoneId: string,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.milestones.find((m) => m.id === milestoneId && m.deleted_at === null);
  if (!target) throw new DomainError('Milestone not found.');
  const updated = applyCompleteMilestone(target, snapshot.tasks, nowMs);
  return {
    ...snapshot,
    milestones: snapshot.milestones.map((m) => (m.id === milestoneId ? updated : m)),
    activity_records: [
      makeActivity('milestone', milestoneId, 'milestone_completed', `Completed milestone "${updated.name}"`, nowMs),
      ...snapshot.activity_records,
    ],
  };
}

export function reopenMilestoneMut(
  snapshot: TrakrSnapshot,
  milestoneId: string,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.milestones.find((m) => m.id === milestoneId && m.deleted_at === null);
  if (!target) throw new DomainError('Milestone not found.');
  const updated = applyReopenMilestone(target, snapshot.tasks, nowMs);
  return {
    ...snapshot,
    milestones: snapshot.milestones.map((m) => (m.id === milestoneId ? updated : m)),
    activity_records: [
      makeActivity('milestone', milestoneId, 'milestone_reopened', `Reopened milestone "${updated.name}"`, nowMs),
      ...snapshot.activity_records,
    ],
  };
}

/**
 * Milestones are soft-deleted (`deleted_at`) so audit history and backups remain intact,
 * while their tasks are detached and kept inside the project.
 * (Projects are archived and fully restorable.)
 */
export function deleteMilestoneMut(
  snapshot: TrakrSnapshot,
  milestoneId: string,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.milestones.find((m) => m.id === milestoneId && m.deleted_at === null);
  if (!target) return snapshot;
  const nextTasks = snapshot.tasks.map((t) =>
    t.milestone_id === milestoneId ? { ...t, milestone_id: null, updated_at: nowMs } : t
  );
  return {
    ...snapshot,
    milestones: snapshot.milestones.map((m) =>
      m.id === milestoneId ? { ...m, deleted_at: nowMs, updated_at: nowMs } : m
    ),
    tasks: nextTasks,
    activity_records: [
      makeActivity('milestone', milestoneId, 'milestone_deleted', `Removed milestone "${target.name}" (tasks kept in project)`, nowMs),
      ...snapshot.activity_records,
    ],
  };
}

function validateMilestoneMatchesProject(
  milestones: Milestone[],
  projectId: string,
  milestoneId: string | null
): void {
  if (!milestoneId) return;
  const m = milestones.find((x) => x.id === milestoneId && x.deleted_at === null);
  if (!m || m.project_id !== projectId) {
    throw new DomainError('Selected milestone does not belong to this project.');
  }
}

export function createTaskMut(
  snapshot: TrakrSnapshot,
  input: {
    project_id: string;
    milestone_id?: string | null;
    title: string;
    description?: string | null;
    priority?: Priority;
    status?: TaskStatus;
    scheduled_at?: string | null;
    due_at?: string | null;
    notes?: string | null;
    setAsNextAction?: boolean;
  },
  nowMs: number = Date.now()
): { snapshot: TrakrSnapshot; task: Task; returnedMilestoneNames: string[] } {
  if (!input.title.trim()) throw new DomainError('Task title is required.');
  assertProjectEligible(snapshot.projects, input.project_id, 'add a task');
  const milestoneId = input.milestone_id || null;
  validateMilestoneMatchesProject(snapshot.milestones, input.project_id, milestoneId);
  const scheduledAt = input.scheduled_at || null;
  const dueAt = input.due_at || null;
  assertValidOptionalDateOnly(scheduledAt, 'Scheduled date');
  assertValidOptionalDateOnly(dueAt, 'Due date');

  const status = input.status ?? TaskStatus.Todo;
  const siblingCount = snapshot.tasks.filter(
    (t) => t.project_id === input.project_id && t.milestone_id === milestoneId && t.deleted_at === null
  ).length;

  const task: Task = {
    id: generateId(),
    project_id: input.project_id,
    milestone_id: milestoneId,
    title: input.title.trim(),
    description: input.description?.trim() || null,
    priority: input.priority ?? Priority.Medium,
    status,
    sort_order: siblingCount,
    scheduled_at: scheduledAt,
    due_at: dueAt,
    notes: input.notes?.trim() || null,
    created_at: nowMs,
    updated_at: nowMs,
    completed_at: status === TaskStatus.Completed ? nowMs : null,
    deleted_at: null,
  };

  const nextTasks = [...snapshot.tasks, task];
  const activities: ActivityRecord[] = [
    makeActivity('task', task.id, 'task_created', `Added task "${task.title}"`, nowMs, undefined, {
      project_id: task.project_id,
      milestone_id: task.milestone_id,
      status: task.status,
    }),
  ];

  const returnedMilestoneNames: string[] = [];
  const nextMilestones = snapshot.milestones.map((m) => {
    if (m.id !== milestoneId || m.deleted_at !== null) return m;
    const rec = reconcileMilestoneStatus(m, nextTasks, nowMs);
    if (rec.returnedToInProgress) {
      returnedMilestoneNames.push(m.name);
      activities.push(
        makeActivity(
          'milestone',
          m.id,
          'milestone_returned_in_progress',
          `Milestone "${m.name}" returned to In progress because open task "${task.title}" was added`,
          nowMs
        )
      );
    }
    return rec.milestone;
  });

  const nextProjects = snapshot.projects.map((p) => {
    if (p.id === input.project_id && input.setAsNextAction && (status === TaskStatus.Todo || status === TaskStatus.InProgress)) {
      return { ...p, next_action_task_id: task.id, updated_at: nowMs };
    }
    return p;
  });

  return {
    snapshot: {
      ...snapshot,
      projects: nextProjects,
      milestones: nextMilestones,
      tasks: nextTasks,
      activity_records: [...activities, ...snapshot.activity_records],
    },
    task,
    returnedMilestoneNames,
  };
}

export function updateTaskMut(
  snapshot: TrakrSnapshot,
  taskId: string,
  patch: Partial<
    Pick<
      Task,
      | 'project_id'
      | 'milestone_id'
      | 'title'
      | 'description'
      | 'priority'
      | 'status'
      | 'scheduled_at'
      | 'due_at'
      | 'notes'
    >
  > & { setAsNextAction?: boolean },
  nowMs: number = Date.now()
): {
  snapshot: TrakrSnapshot;
  nextActionClearedProjectIds: string[];
  returnedMilestoneNames: string[];
} {
  const existing = snapshot.tasks.find((t) => t.id === taskId && t.deleted_at === null);
  if (!existing) throw new DomainError('Task not found.');

  const nextProjectId = patch.project_id ?? existing.project_id;
  const projectChanged = nextProjectId !== existing.project_id;
  if (projectChanged) {
    assertProjectEligible(snapshot.projects, nextProjectId, 'move a task');
  }
  const nextMilestoneId =
    patch.milestone_id !== undefined
      ? patch.milestone_id || null
      : projectChanged
        ? null
        : existing.milestone_id;
  validateMilestoneMatchesProject(snapshot.milestones, nextProjectId, nextMilestoneId);

  const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
  if (!nextTitle) throw new DomainError('Task title is required.');

  const nextScheduledAt =
    patch.scheduled_at !== undefined ? patch.scheduled_at || null : existing.scheduled_at;
  const nextDueAt = patch.due_at !== undefined ? patch.due_at || null : existing.due_at;
  assertValidOptionalDateOnly(nextScheduledAt, 'Scheduled date');
  assertValidOptionalDateOnly(nextDueAt, 'Due date');

  const nextStatus = patch.status ?? existing.status;
  let completedAt = existing.completed_at;
  if (nextStatus === TaskStatus.Completed && existing.status !== TaskStatus.Completed) {
    completedAt = nowMs;
  } else if (nextStatus !== TaskStatus.Completed && existing.status === TaskStatus.Completed) {
    completedAt = null;
  }

  const updated: Task = {
    ...existing,
    project_id: nextProjectId,
    milestone_id: nextMilestoneId,
    title: nextTitle,
    description:
      patch.description !== undefined ? patch.description?.trim() || null : existing.description,
    priority: patch.priority ?? existing.priority,
    status: nextStatus,
    scheduled_at: nextScheduledAt,
    due_at: nextDueAt,
    notes: patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes,
    completed_at: completedAt,
    updated_at: nowMs,
  };

  const nextTasks = snapshot.tasks.map((t) => (t.id === taskId ? updated : t));
  const activities: ActivityRecord[] = [];
  if (nextStatus !== existing.status) {
    const label =
      nextStatus === TaskStatus.Completed
        ? `Completed task "${updated.title}"`
        : existing.status === TaskStatus.Completed
          ? `Reopened task "${updated.title}"`
          : `Changed "${updated.title}" to ${nextStatus.replace('_', ' ')}`;
    activities.push(
      makeActivity(
        'task',
        taskId,
        'task_status_changed',
        label,
        nowMs,
        { status: existing.status, project_id: existing.project_id },
        { status: nextStatus, project_id: nextProjectId }
      )
    );
  }
  if (projectChanged) {
    const fromName = snapshot.projects.find((p) => p.id === existing.project_id)?.name ?? 'previous project';
    const destName = snapshot.projects.find((p) => p.id === nextProjectId)?.name ?? 'another project';
    activities.push(
      makeActivity(
        'task',
        taskId,
        'task_moved',
        `Moved task "${updated.title}" from "${fromName}" to "${destName}"`,
        nowMs,
        { project_id: existing.project_id },
        { project_id: nextProjectId }
      )
    );
  }
  if (nextStatus === existing.status && !projectChanged) {
    activities.push(makeActivity('task', taskId, 'task_updated', `Updated task "${updated.title}"`, nowMs));
  }

  const affectedMilestoneIds = new Set<string>();
  if (existing.milestone_id) affectedMilestoneIds.add(existing.milestone_id);
  if (updated.milestone_id) affectedMilestoneIds.add(updated.milestone_id);

  const returnedMilestoneNames: string[] = [];
  const nextMilestones = snapshot.milestones.map((m) => {
    if (!affectedMilestoneIds.has(m.id) || m.deleted_at !== null) return m;
    const rec = reconcileMilestoneStatus(m, nextTasks, nowMs);
    if (rec.returnedToInProgress) {
      returnedMilestoneNames.push(m.name);
      activities.push(
        makeActivity(
          'milestone',
          m.id,
          'milestone_returned_in_progress',
          `Milestone "${m.name}" returned to In progress because "${updated.title}" is open`,
          nowMs
        )
      );
    }
    return rec.milestone;
  });

  const nextActionClearedProjectIds: string[] = [];
  const nextProjects = snapshot.projects.map((p) => {
    let cur = p;
    if (patch.setAsNextAction === true && p.id === nextProjectId) {
      if (nextStatus === TaskStatus.Todo || nextStatus === TaskStatus.InProgress) {
        cur = { ...cur, next_action_task_id: taskId, updated_at: nowMs };
      }
    } else if (patch.setAsNextAction === false && p.id === nextProjectId && p.next_action_task_id === taskId) {
      cur = { ...cur, next_action_task_id: null, updated_at: nowMs };
    }
    const rec = reconcileNextAction(cur, nextTasks, nowMs);
    if (rec.cleared && patch.setAsNextAction !== false) {
      nextActionClearedProjectIds.push(p.id);
    }
    return rec.project;
  });

  return {
    snapshot: {
      ...snapshot,
      projects: nextProjects,
      milestones: nextMilestones,
      tasks: nextTasks,
      activity_records: [...activities, ...snapshot.activity_records],
    },
    nextActionClearedProjectIds,
    returnedMilestoneNames,
  };
}

/**
 * Tasks are soft-deleted (`deleted_at`) so project history and JSON backups retain the audit trail.
 * (Projects are archived and fully restorable from the Projects screen.)
 */
export function deleteTaskMut(
  snapshot: TrakrSnapshot,
  taskId: string,
  nowMs: number = Date.now()
): { snapshot: TrakrSnapshot; nextActionClearedProjectIds: string[] } {
  const existing = snapshot.tasks.find((t) => t.id === taskId && t.deleted_at === null);
  if (!existing) return { snapshot, nextActionClearedProjectIds: [] };
  const nextTasks = snapshot.tasks.map((t) =>
    t.id === taskId ? { ...t, deleted_at: nowMs, updated_at: nowMs } : t
  );
  const nextMilestones = snapshot.milestones.map((m) =>
    m.id === existing.milestone_id && m.deleted_at === null
      ? reconcileMilestoneStatus(m, nextTasks, nowMs).milestone
      : m
  );
  const nextActionClearedProjectIds: string[] = [];
  const nextProjects = snapshot.projects.map((p) => {
    const rec = reconcileNextAction(p, nextTasks, nowMs);
    if (rec.cleared) nextActionClearedProjectIds.push(p.id);
    return rec.project;
  });
  return {
    snapshot: {
      ...snapshot,
      projects: nextProjects,
      milestones: nextMilestones,
      tasks: nextTasks,
      activity_records: [
        makeActivity('task', taskId, 'task_deleted', `Deleted task "${existing.title}"`, nowMs),
        ...snapshot.activity_records,
      ],
    },
    nextActionClearedProjectIds,
  };
}

export function reorderTaskMut(
  snapshot: TrakrSnapshot,
  taskId: string,
  direction: 'up' | 'down',
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.tasks.find((t) => t.id === taskId && t.deleted_at === null);
  if (!target) return snapshot;
  const siblings = snapshot.tasks
    .filter(
      (t) =>
        t.project_id === target.project_id &&
        t.milestone_id === target.milestone_id &&
        t.deleted_at === null
    )
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at);
  const idx = siblings.findIndex((t) => t.id === taskId);
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= siblings.length) return snapshot;

  const reordered = [...siblings];
  const [moved] = reordered.splice(idx, 1);
  reordered.splice(swapIdx, 0, moved);

  const orderMap = new Map(reordered.map((t, i) => [t.id, i]));
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((t) =>
      orderMap.has(t.id) ? { ...t, sort_order: orderMap.get(t.id)!, updated_at: nowMs } : t
    ),
  };
}

export function setProjectNextActionMut(
  snapshot: TrakrSnapshot,
  projectId: string,
  taskId: string | null,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const project = snapshot.projects.find((p) => p.id === projectId);
  if (!project) throw new DomainError('Project not found.');
  if (taskId !== null) {
    const task = snapshot.tasks.find(
      (t) =>
        t.id === taskId &&
        t.project_id === projectId &&
        t.deleted_at === null &&
        (t.status === TaskStatus.Todo || t.status === TaskStatus.InProgress)
    );
    if (!task) throw new DomainError('Next action must be an open task belonging to this project.');
  }
  const taskTitle = taskId
    ? snapshot.tasks.find((t) => t.id === taskId)?.title ?? 'task'
    : null;
  return {
    ...snapshot,
    projects: snapshot.projects.map((p) =>
      p.id === projectId ? { ...p, next_action_task_id: taskId, updated_at: nowMs } : p
    ),
    activity_records: [
      makeActivity(
        'project',
        projectId,
        'next_action_changed',
        taskTitle ? `Set next action to "${taskTitle}"` : `Cleared next action for "${project.name}"`,
        nowMs
      ),
      ...snapshot.activity_records,
    ],
  };
}

export function createInboxItemMut(
  snapshot: TrakrSnapshot,
  input: {
    type: InboxItemType;
    content: string;
    project_id?: string | null;
    remind_at?: number | null;
  },
  nowMs: number = Date.now()
): { snapshot: TrakrSnapshot; item: InboxItem } {
  if (!input.content.trim()) throw new DomainError('Write something before saving.');
  const projectId = input.project_id || null;
  if (projectId !== null) {
    assertProjectEligible(snapshot.projects, projectId, 'link an Inbox item');
  }
  const remindAt = input.remind_at ?? null;
  if (remindAt !== null && (!Number.isFinite(remindAt) || remindAt < 0)) {
    throw new DomainError('Reminder date/time is invalid.');
  }
  const item: InboxItem = {
    id: generateId(),
    type: input.type,
    content: input.content.trim(),
    project_id: projectId,
    remind_at: remindAt,
    processing_status: InboxProcessingStatus.Unprocessed,
    converted_entity_type: null,
    converted_entity_id: null,
    created_at: nowMs,
    updated_at: nowMs,
    deleted_at: null,
  };
  return {
    snapshot: {
      ...snapshot,
      inbox_items: [item, ...snapshot.inbox_items],
      activity_records: [
        makeActivity('inbox_item', item.id, 'inbox_captured', `Captured ${item.type}: "${item.content.slice(0, 60)}"`, nowMs),
        ...snapshot.activity_records,
      ],
    },
    item,
  };
}

export function updateInboxReminderMut(
  snapshot: TrakrSnapshot,
  itemId: string,
  remindAt: number | null,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const existing = snapshot.inbox_items.find((i) => i.id === itemId && i.deleted_at === null);
  if (!existing) throw new DomainError('Inbox item not found.');
  if (remindAt !== null && (!Number.isFinite(remindAt) || remindAt < 0)) {
    throw new DomainError('Reminder date/time is invalid.');
  }
  return {
    ...snapshot,
    inbox_items: snapshot.inbox_items.map((item) =>
      item.id === itemId ? { ...item, remind_at: remindAt, updated_at: nowMs } : item
    ),
    activity_records: [
      makeActivity(
        'inbox_item',
        itemId,
        'inbox_reminder_updated',
        remindAt === null
          ? `Cleared reminder time on "${existing.content.slice(0, 50)}"`
          : `Updated reminder time on "${existing.content.slice(0, 50)}"`,
        nowMs,
        { remind_at: existing.remind_at },
        { remind_at: remindAt }
      ),
      ...snapshot.activity_records,
    ],
  };
}

export function archiveInboxItemMut(
  snapshot: TrakrSnapshot,
  itemId: string,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const existing = snapshot.inbox_items.find((i) => i.id === itemId && i.deleted_at === null);
  if (!existing) throw new DomainError('Inbox item not found.');
  if (existing.processing_status === InboxProcessingStatus.Archived) return snapshot;
  return {
    ...snapshot,
    inbox_items: snapshot.inbox_items.map((item) =>
      item.id === itemId
        ? { ...item, processing_status: InboxProcessingStatus.Archived, updated_at: nowMs }
        : item
    ),
    activity_records: [
      makeActivity(
        'inbox_item',
        itemId,
        'inbox_archived',
        `Archived Inbox item "${existing.content.slice(0, 50)}"`,
        nowMs,
        { processing_status: existing.processing_status },
        { processing_status: InboxProcessingStatus.Archived }
      ),
      ...snapshot.activity_records,
    ],
  };
}

export function deleteInboxItemMut(
  snapshot: TrakrSnapshot,
  itemId: string,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const existing = snapshot.inbox_items.find((i) => i.id === itemId && i.deleted_at === null);
  if (!existing) throw new DomainError('Inbox item not found.');
  return {
    ...snapshot,
    inbox_items: snapshot.inbox_items.map((item) =>
      item.id === itemId ? { ...item, deleted_at: nowMs, updated_at: nowMs } : item
    ),
    activity_records: [
      makeActivity(
        'inbox_item',
        itemId,
        'inbox_deleted',
        `Deleted Inbox item "${existing.content.slice(0, 50)}"`,
        nowMs
      ),
      ...snapshot.activity_records,
    ],
  };
}

/**
 * Converts an Inbox item to a Task atomically while preserving original content
 * and linking source/target to prevent duplicate conversions.
 */
export function convertInboxToTaskMut(
  snapshot: TrakrSnapshot,
  itemId: string,
  options: { project_id: string; milestone_id?: string | null; scheduled_at?: string | null; due_at?: string | null },
  nowMs: number = Date.now()
): { snapshot: TrakrSnapshot; task: Task; alreadyConverted?: boolean } {
  const item = snapshot.inbox_items.find((i) => i.id === itemId && i.deleted_at === null);
  if (!item) throw new DomainError('Inbox item not found.');
  if (item.processing_status === InboxProcessingStatus.Archived) {
    throw new DomainError('Archived Inbox items cannot be converted to tasks.');
  }
  if (item.processing_status === InboxProcessingStatus.Converted) {
    if (item.converted_entity_type === 'task' && item.converted_entity_id) {
      const existingTask = snapshot.tasks.find(
        (t) => t.id === item.converted_entity_id && t.deleted_at === null
      );
      if (existingTask) return { snapshot, task: existingTask, alreadyConverted: true };
    }
    throw new DomainError('This Inbox item was already converted, and its linked item is no longer available.');
  }

  const created = createTaskMut(
    snapshot,
    {
      project_id: options.project_id,
      milestone_id: options.milestone_id,
      title: item.content,
      scheduled_at: options.scheduled_at,
      due_at: options.due_at,
    },
    nowMs
  );

  const nextInbox = created.snapshot.inbox_items.map((i) =>
    i.id === itemId
      ? {
          ...i,
          processing_status: InboxProcessingStatus.Converted,
          converted_entity_type: 'task' as const,
          converted_entity_id: created.task.id,
          updated_at: nowMs,
        }
      : i
  );

  return {
    snapshot: {
      ...created.snapshot,
      inbox_items: nextInbox,
      activity_records: [
        makeActivity('inbox_item', itemId, 'inbox_converted_task', `Converted Inbox item to task "${created.task.title}"`, nowMs),
        ...created.snapshot.activity_records,
      ],
    },
    task: created.task,
  };
}

/**
 * Converts an Inbox item to a Project Proposal -> Planned project (never auto-activated or given a role).
 */
export function convertInboxToProjectMut(
  snapshot: TrakrSnapshot,
  itemId: string,
  options: { name?: string; desired_outcome: string; description?: string | null },
  nowMs: number = Date.now()
): { snapshot: TrakrSnapshot; project: Project; alreadyConverted?: boolean } {
  const item = snapshot.inbox_items.find((i) => i.id === itemId && i.deleted_at === null);
  if (!item) throw new DomainError('Inbox item not found.');
  if (item.processing_status === InboxProcessingStatus.Archived) {
    throw new DomainError('Archived Inbox items cannot be converted to projects.');
  }
  if (item.processing_status === InboxProcessingStatus.Converted) {
    if (item.converted_entity_type === 'project' && item.converted_entity_id) {
      const existingProject = snapshot.projects.find((p) => p.id === item.converted_entity_id);
      if (existingProject) return { snapshot, project: existingProject, alreadyConverted: true };
    }
    throw new DomainError('This Inbox item was already converted, and its linked item is no longer available.');
  }

  const created = createProjectMut(
    snapshot,
    {
      name: options.name?.trim() || item.content,
      desired_outcome: options.desired_outcome,
      description: options.description?.trim() || `Created from Inbox: ${item.content}`,
      priority: Priority.Medium,
      status: ProjectStatus.Planned, // Per 04 §10: never auto-activate or assign role
      attention_role: AttentionRole.None,
    },
    nowMs
  );

  const nextInbox = created.snapshot.inbox_items.map((i) =>
    i.id === itemId
      ? {
          ...i,
          processing_status: InboxProcessingStatus.Converted,
          converted_entity_type: 'project' as const,
          converted_entity_id: created.project.id,
          updated_at: nowMs,
        }
      : i
  );

  return {
    snapshot: {
      ...created.snapshot,
      inbox_items: nextInbox,
      activity_records: [
        makeActivity('inbox_item', itemId, 'inbox_converted_project', `Created Planned project "${created.project.name}" from Inbox`, nowMs),
        ...created.snapshot.activity_records,
      ],
    },
    project: created.project,
  };
}

/**
 * Restores a soft-deleted milestone into its project (must be Active, Planned, or Paused).
 * Does not re-attach previously detached tasks, preventing invalid or unexpected task links.
 */
export function restoreMilestoneMut(
  snapshot: TrakrSnapshot,
  milestoneId: string,
  nowMs: number = Date.now()
): { snapshot: TrakrSnapshot; milestone: Milestone } {
  const existing = snapshot.milestones.find((m) => m.id === milestoneId && m.deleted_at !== null);
  if (!existing) throw new DomainError('Deleted milestone was not found.');
  assertProjectEligible(snapshot.projects, existing.project_id, 'restore a milestone');

  const activeCount = snapshot.milestones.filter(
    (m) => m.project_id === existing.project_id && m.deleted_at === null
  ).length;

  const restoredBase: Milestone = {
    ...existing,
    deleted_at: null,
    sort_order: activeCount,
    updated_at: nowMs,
  };
  const reconciled = reconcileMilestoneStatus(restoredBase, snapshot.tasks, nowMs).milestone;

  return {
    snapshot: {
      ...snapshot,
      milestones: snapshot.milestones.map((m) => (m.id === milestoneId ? reconciled : m)),
      activity_records: [
        makeActivity(
          'milestone',
          milestoneId,
          'milestone_restored',
          `Restored milestone "${reconciled.name}"`,
          nowMs,
          { deleted_at: existing.deleted_at },
          { deleted_at: null, project_id: reconciled.project_id }
        ),
        ...snapshot.activity_records,
      ],
    },
    milestone: reconciled,
  };
}

/**
 * Restores a soft-deleted task into its project (must be Active, Planned, or Paused).
 * If its former milestone is missing or deleted, the task is restored explicitly as a project-level
 * task (`milestone_id: null`) and `detachedFromMilestoneName` is returned so the UI can inform the user.
 */
export function restoreTaskMut(
  snapshot: TrakrSnapshot,
  taskId: string,
  nowMs: number = Date.now()
): {
  snapshot: TrakrSnapshot;
  task: Task;
  detachedFromMilestoneName: string | null;
  returnedMilestoneNames: string[];
} {
  const existing = snapshot.tasks.find((t) => t.id === taskId && t.deleted_at !== null);
  if (!existing) throw new DomainError('Deleted task was not found.');
  assertProjectEligible(snapshot.projects, existing.project_id, 'restore a task');

  let nextMilestoneId = existing.milestone_id;
  let detachedFromMilestoneName: string | null = null;
  if (nextMilestoneId) {
    const ms = snapshot.milestones.find((m) => m.id === nextMilestoneId);
    if (!ms || ms.deleted_at !== null || ms.project_id !== existing.project_id) {
      detachedFromMilestoneName = ms?.name ?? 'removed milestone';
      nextMilestoneId = null;
    }
  }

  const restored: Task = {
    ...existing,
    milestone_id: nextMilestoneId,
    deleted_at: null,
    updated_at: nowMs,
  };
  const nextTasks = snapshot.tasks.map((t) => (t.id === taskId ? restored : t));

  const activities: ActivityRecord[] = [
    makeActivity(
      'task',
      taskId,
      'task_restored',
      detachedFromMilestoneName
        ? `Restored task "${restored.title}" to project tasks (previous milestone "${detachedFromMilestoneName}" is removed)`
        : `Restored task "${restored.title}"`,
      nowMs,
      { deleted_at: existing.deleted_at, project_id: existing.project_id, milestone_id: existing.milestone_id },
      { deleted_at: null, project_id: restored.project_id, milestone_id: restored.milestone_id }
    ),
  ];

  const returnedMilestoneNames: string[] = [];
  const nextMilestones = snapshot.milestones.map((m) => {
    if (m.id !== nextMilestoneId || m.deleted_at !== null) return m;
    const rec = reconcileMilestoneStatus(m, nextTasks, nowMs);
    if (rec.returnedToInProgress) {
      returnedMilestoneNames.push(m.name);
      activities.push(
        makeActivity(
          'milestone',
          m.id,
          'milestone_returned_in_progress',
          `Milestone "${m.name}" returned to In progress because open task "${restored.title}" was restored`,
          nowMs
        )
      );
    }
    return rec.milestone;
  });

  return {
    snapshot: {
      ...snapshot,
      milestones: nextMilestones,
      tasks: nextTasks,
      activity_records: [...activities, ...snapshot.activity_records],
    },
    task: restored,
    detachedFromMilestoneName,
    returnedMilestoneNames,
  };
}

/**
 * Restores a soft-deleted Inbox item while preserving its processing/conversion state safely.
 */
export function restoreInboxItemMut(
  snapshot: TrakrSnapshot,
  itemId: string,
  nowMs: number = Date.now()
): { snapshot: TrakrSnapshot; item: InboxItem } {
  const existing = snapshot.inbox_items.find((i) => i.id === itemId && i.deleted_at !== null);
  if (!existing) throw new DomainError('Deleted Inbox item was not found.');

  const validProjectId =
    existing.project_id && snapshot.projects.some((p) => p.id === existing.project_id)
      ? existing.project_id
      : null;

  const restored: InboxItem = {
    ...existing,
    project_id: validProjectId,
    deleted_at: null,
    updated_at: nowMs,
  };

  return {
    snapshot: {
      ...snapshot,
      inbox_items: snapshot.inbox_items.map((i) => (i.id === itemId ? restored : i)),
      activity_records: [
        makeActivity(
          'inbox_item',
          itemId,
          'inbox_restored',
          `Restored Inbox item "${restored.content.slice(0, 50)}"`,
          nowMs,
          { deleted_at: existing.deleted_at },
          { deleted_at: null, processing_status: restored.processing_status }
        ),
        ...snapshot.activity_records,
      ],
    },
    item: restored,
  };
}

/**
 * Atomically imports a parsed Markdown project draft as a single new Planned project
 * (no attention role, no next action) with all milestones and tasks built using
 * createProjectMut, createMilestoneMut, and createTaskMut.
 * Milestones are never marked Completed automatically, even when every task is checked.
 */
export function importProjectFromMarkdownMut(
  snapshot: TrakrSnapshot,
  draft: ImportedProjectDraft,
  nowMs: number = Date.now()
): {
  snapshot: TrakrSnapshot;
  project: Project;
  milestones: Milestone[];
  tasks: Task[];
} {
  if (draft.milestones.length > MAX_IMPORT_MILESTONES) {
    throw new DomainError(`Too many milestones. Maximum is ${MAX_IMPORT_MILESTONES}.`);
  }
  if (draft.tasks.length > MAX_IMPORT_TASKS) {
    throw new DomainError(`Too many tasks. Maximum is ${MAX_IMPORT_TASKS}.`);
  }

  let working = snapshot;
  const createdProjectRes = createProjectMut(
    working,
    {
      name: draft.name,
      desired_outcome: draft.desired_outcome,
      description: draft.description,
      priority: draft.priority,
      status: ProjectStatus.Planned,
      attention_role: AttentionRole.None,
      start_date: draft.start_date,
      deadline: draft.deadline,
      notes: draft.notes,
    },
    nowMs
  );
  working = createdProjectRes.snapshot;
  const project = createdProjectRes.project;

  const createdMilestones: Milestone[] = [];
  for (const msDraft of draft.milestones) {
    const msRes = createMilestoneMut(
      working,
      {
        project_id: project.id,
        name: msDraft.name,
        start_date: msDraft.start_date,
        target_date: msDraft.target_date,
      },
      nowMs
    );
    working = msRes.snapshot;
    createdMilestones.push(msRes.milestone);
  }

  const createdTasks: Task[] = [];
  for (const taskDraft of draft.tasks) {
    if (
      taskDraft.milestoneIndex !== null &&
      (taskDraft.milestoneIndex < 0 || taskDraft.milestoneIndex >= createdMilestones.length)
    ) {
      throw new DomainError('Task references a milestone that does not exist in the import draft.');
    }
    const milestoneId =
      taskDraft.milestoneIndex !== null ? createdMilestones[taskDraft.milestoneIndex].id : null;
    const taskRes = createTaskMut(
      working,
      {
        project_id: project.id,
        milestone_id: milestoneId,
        title: taskDraft.title,
        priority: taskDraft.priority,
        status: taskDraft.status,
        due_at: taskDraft.due_at,
        scheduled_at: taskDraft.scheduled_at,
        setAsNextAction: false,
      },
      nowMs
    );
    working = taskRes.snapshot;
    createdTasks.push(taskRes.task);
  }

  const createdMilestoneIds = new Set(createdMilestones.map((m) => m.id));
  const finalMilestones = createdMilestones
    .map((m) => working.milestones.find((w) => w.id === m.id) ?? m)
    .filter((m) => createdMilestoneIds.has(m.id));

  return {
    snapshot: working,
    project,
    milestones: finalMilestones,
    tasks: createdTasks,
  };
}
