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
  clampWeeklyTarget,
  DomainError,
  reconcileMilestoneStatus,
  reconcileNextAction,
  validateProjectFields,
} from '../domain/rules';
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

export function getWeeklyTarget(snapshot: TrakrSnapshot): number {
  const pref = snapshot.preferences.find((p) => p.key === 'weekly_task_target');
  if (!pref) return DEFAULT_WEEKLY_TARGET;
  const num = Number.parseInt(pref.value, 10);
  return clampWeeklyTarget(num);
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
  validateProjectFields({
    name: input.name,
    desired_outcome: input.desired_outcome,
    status,
    attention_role: desiredRole,
  });

  const project: Project = {
    id: generateId(),
    name: input.name.trim(),
    description: input.description?.trim() || null,
    desired_outcome: input.desired_outcome.trim(),
    priority: input.priority ?? Priority.Medium,
    status,
    attention_role: AttentionRole.None, // Assigned atomically below if Main/Secondary
    start_date: input.start_date || null,
    deadline: input.deadline || null,
    next_action_task_id: null,
    notes: null,
    created_at: nowMs,
    updated_at: nowMs,
    completed_at: null,
    archived_at: null,
  };

  let nextProjects = [...snapshot.projects, project];
  if (desiredRole === AttentionRole.Main) {
    const res = applySetMainProject(nextProjects, project.id, nowMs, {
      previousMainOutcome: input.previousMainOutcome,
    });
    nextProjects = res.projects;
  } else if (desiredRole === AttentionRole.Secondary) {
    const res = applySetSecondaryProject(nextProjects, project.id, nowMs, {
      displaceSecondaryId: input.displaceSecondaryId,
    });
    nextProjects = res.projects;
  }

  const created = nextProjects.find((p) => p.id === project.id)!;
  const nextMilestones = [...snapshot.milestones];
  const activities: ActivityRecord[] = [
    makeActivity('project', created.id, 'project_created', `Created project "${created.name}"`, nowMs, undefined, {
      status: created.status,
      priority: created.priority,
      attention_role: created.attention_role,
    }),
  ];

  if (input.first_milestone_name?.trim()) {
    const m: Milestone = {
      id: generateId(),
      project_id: created.id,
      name: input.first_milestone_name.trim(),
      description: null,
      completion_criteria: null,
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

  const summary =
    patch.priority !== undefined && patch.priority !== target.priority && Object.keys(patch).length === 1
      ? `Changed priority of "${updated.name}" to ${updated.priority}`
      : patch.notes !== undefined && Object.keys(patch).length === 1
        ? `Updated notes for "${updated.name}"`
        : `Updated project "${updated.name}"`;

  return {
    ...snapshot,
    projects: snapshot.projects.map((p) => (p.id === projectId ? updated : p)),
    activity_records: [
      makeActivity('project', projectId, 'project_updated', summary, nowMs, {
        priority: target.priority,
      }, { priority: updated.priority }),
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
  const target = res.projects.find((p) => p.id === projectId)!;
  return {
    ...snapshot,
    projects: res.projects,
    activity_records: [
      makeActivity('project', projectId, 'attention_role_changed', `Set "${target.name}" as Main project`, nowMs, undefined, { attention_role: AttentionRole.Main }),
      ...snapshot.activity_records,
    ],
  };
}

export function setSecondaryProjectMut(
  snapshot: TrakrSnapshot,
  projectId: string,
  options?: { activateIfPlanned?: boolean; displaceSecondaryId?: string },
  nowMs: number = Date.now()
): TrakrSnapshot {
  const res = applySetSecondaryProject(snapshot.projects, projectId, nowMs, options);
  const target = res.projects.find((p) => p.id === projectId)!;
  return {
    ...snapshot,
    projects: res.projects,
    activity_records: [
      makeActivity('project', projectId, 'attention_role_changed', `Set "${target.name}" as Secondary project`, nowMs, undefined, { attention_role: AttentionRole.Secondary }),
      ...snapshot.activity_records,
    ],
  };
}

export function clearRoleMut(
  snapshot: TrakrSnapshot,
  projectId: string,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.projects.find((p) => p.id === projectId);
  if (!target) throw new DomainError('Project not found.');
  const updated = applyClearAttentionRole(target, nowMs);
  return {
    ...snapshot,
    projects: snapshot.projects.map((p) => (p.id === projectId ? updated : p)),
    activity_records: [
      makeActivity('project', projectId, 'attention_role_changed', `Removed attention role from "${target.name}"`, nowMs, { attention_role: target.attention_role }, { attention_role: AttentionRole.None }),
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

  return {
    ...snapshot,
    projects: res.projects,
    milestones: res.milestones,
    tasks: res.tasks,
    activity_records: [
      makeActivity(
        'project',
        projectId,
        'project_completed',
        `Completed "${target.name}" (pre-completion progress: ${preProgress.displayPercent !== null ? `${preProgress.displayPercent}%` : 'Not started'})`,
        nowMs,
        { status: target.status, calculated_progress: preProgress.percentage },
        { status: ProjectStatus.Completed, display_progress: 100 }
      ),
      ...snapshot.activity_records,
    ],
  };
}

export function createMilestoneMut(
  snapshot: TrakrSnapshot,
  input: {
    project_id: string;
    name: string;
    description?: string | null;
    completion_criteria?: string | null;
    target_date?: string | null;
  },
  nowMs: number = Date.now()
): { snapshot: TrakrSnapshot; milestone: Milestone } {
  if (!input.name.trim()) throw new DomainError('Milestone name is required.');
  const existing = snapshot.milestones.filter(
    (m) => m.project_id === input.project_id && m.deleted_at === null
  );
  const milestone: Milestone = {
    id: generateId(),
    project_id: input.project_id,
    name: input.name.trim(),
    description: input.description?.trim() || null,
    completion_criteria: input.completion_criteria?.trim() || null,
    target_date: input.target_date || null,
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
  patch: Partial<Pick<Milestone, 'name' | 'description' | 'completion_criteria' | 'target_date'>>,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.milestones.find((m) => m.id === milestoneId && m.deleted_at === null);
  if (!target) throw new DomainError('Milestone not found.');
  const nextName = patch.name !== undefined ? patch.name.trim() : target.name;
  if (!nextName) throw new DomainError('Milestone name is required.');
  const updated: Milestone = {
    ...target,
    name: nextName,
    description:
      patch.description !== undefined ? patch.description?.trim() || null : target.description,
    completion_criteria:
      patch.completion_criteria !== undefined
        ? patch.completion_criteria?.trim() || null
        : target.completion_criteria,
    target_date: patch.target_date !== undefined ? patch.target_date || null : target.target_date,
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

export function deleteMilestoneMut(
  snapshot: TrakrSnapshot,
  milestoneId: string,
  nowMs: number = Date.now()
): TrakrSnapshot {
  const target = snapshot.milestones.find((m) => m.id === milestoneId && m.deleted_at === null);
  if (!target) return snapshot;
  // Detach tasks cleanly (preserve all tasks as project-level tasks)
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
  const milestoneId = input.milestone_id || null;
  validateMilestoneMatchesProject(snapshot.milestones, input.project_id, milestoneId);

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
    scheduled_at: input.scheduled_at || null,
    due_at: input.due_at || null,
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
  const nextMilestoneId =
    patch.milestone_id !== undefined
      ? patch.milestone_id || null
      : projectChanged
        ? null
        : existing.milestone_id;
  validateMilestoneMatchesProject(snapshot.milestones, nextProjectId, nextMilestoneId);

  const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
  if (!nextTitle) throw new DomainError('Task title is required.');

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
    scheduled_at:
      patch.scheduled_at !== undefined ? patch.scheduled_at || null : existing.scheduled_at,
    due_at: patch.due_at !== undefined ? patch.due_at || null : existing.due_at,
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
      makeActivity('task', taskId, 'task_status_changed', label, nowMs, { status: existing.status }, { status: nextStatus })
    );
  } else if (projectChanged) {
    activities.push(makeActivity('task', taskId, 'task_moved', `Moved task "${updated.title}" to another project`, nowMs));
  } else {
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
    notification_enabled?: boolean;
  },
  nowMs: number = Date.now()
): { snapshot: TrakrSnapshot; item: InboxItem } {
  if (!input.content.trim()) throw new DomainError('Write something before saving.');
  const remindAt = input.remind_at ?? null;
  const isOverdue = remindAt !== null && remindAt < nowMs;
  const item: InboxItem = {
    id: generateId(),
    type: input.type,
    content: input.content.trim(),
    project_id: input.project_id || null,
    remind_at: remindAt,
    notification_enabled: Boolean(input.notification_enabled && remindAt !== null),
    notification_state: remindAt === null ? 'none' : isOverdue ? 'overdue' : 'scheduled',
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
  notificationEnabled: boolean,
  nowMs: number = Date.now()
): TrakrSnapshot {
  return {
    ...snapshot,
    inbox_items: snapshot.inbox_items.map((item) => {
      if (item.id !== itemId) return item;
      const isOverdue = remindAt !== null && remindAt < nowMs;
      return {
        ...item,
        remind_at: remindAt,
        notification_enabled: Boolean(notificationEnabled && remindAt !== null),
        notification_state: remindAt === null ? 'none' : isOverdue ? 'overdue' : 'scheduled',
        updated_at: nowMs,
      };
    }),
  };
}

export function archiveInboxItemMut(
  snapshot: TrakrSnapshot,
  itemId: string,
  nowMs: number = Date.now()
): TrakrSnapshot {
  return {
    ...snapshot,
    inbox_items: snapshot.inbox_items.map((item) =>
      item.id === itemId
        ? { ...item, processing_status: InboxProcessingStatus.Archived, updated_at: nowMs }
        : item
    ),
  };
}

export function deleteInboxItemMut(
  snapshot: TrakrSnapshot,
  itemId: string,
  nowMs: number = Date.now()
): TrakrSnapshot {
  return {
    ...snapshot,
    inbox_items: snapshot.inbox_items.map((item) =>
      item.id === itemId ? { ...item, deleted_at: nowMs, updated_at: nowMs } : item
    ),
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
  if (item.processing_status === InboxProcessingStatus.Converted && item.converted_entity_type === 'task' && item.converted_entity_id) {
    const existingTask = snapshot.tasks.find((t) => t.id === item.converted_entity_id);
    if (existingTask) return { snapshot, task: existingTask, alreadyConverted: true };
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
  if (item.processing_status === InboxProcessingStatus.Converted && item.converted_entity_type === 'project' && item.converted_entity_id) {
    const existingProject = snapshot.projects.find((p) => p.id === item.converted_entity_id);
    if (existingProject) return { snapshot, project: existingProject, alreadyConverted: true };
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
