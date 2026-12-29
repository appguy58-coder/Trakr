import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react';
import {
  type ActivityRecord,
  AttentionRole,
  type Milestone,
  MilestoneStatus,
  type Project,
  ProjectStatus,
  type Task,
  TaskStatus,
} from '../../domain/types';
import {
  calculateMilestoneProgress,
  calculateProjectProgress,
  isTaskOpen,
} from '../../domain/progress';
import { getProjectWeekSchedule } from '../../domain/schedule';
import { getProjectActivities } from '../../domain/history';
import { useLocalNowMs } from '../../hooks/useLocalNowMs';
import {
  formatDateTime,
  formatMilestoneStatus,
  formatPriority,
  formatRole,
  formatShortDate,
  formatStatus,
} from '../../utils/format';
import { Modal } from '../ui/Modal';
import { ConfirmModal } from '../ui/ConfirmModal';

interface ProjectDetailsScreenProps {
  project: Project;
  milestones: Milestone[];
  tasks: Task[];
  activities: ActivityRecord[];
  onBack: () => void;
  onEdit: () => void;
  onOpenMilestones: () => void;
  onOpenMilestone: (milestoneId: string) => void;
  onOpenTasks: () => void;
  onAddTask: () => void;
  onEditTask: (taskId: string) => void;
  onToggleTaskDone: (task: Task) => Promise<void>;
  onSelectNextAction: (taskId: string | null) => Promise<void>;
  onSaveNotes: (notes: string) => Promise<boolean>;
  onDirtyChange?: (dirty: boolean) => void;
  onCompleteMilestone: (milestoneId: string) => Promise<void>;
  onRequestRole: (role: AttentionRole.Main | AttentionRole.Secondary) => void;
  onClearRole: () => Promise<void>;
  onActivatePlanned: () => Promise<void>;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onOpenCompleteProject: () => void;
  onReopenProject: () => Promise<void>;
  onArchive: () => Promise<void>;
  onRestore: () => Promise<void>;
}

export const ProjectDetailsScreen: React.FC<ProjectDetailsScreenProps> = ({
  project,
  milestones,
  tasks,
  activities,
  onBack,
  onEdit,
  onOpenMilestones,
  onOpenMilestone,
  onOpenTasks,
  onAddTask,
  onEditTask,
  onToggleTaskDone,
  onSelectNextAction,
  onSaveNotes,
  onDirtyChange,
  onCompleteMilestone,
  onRequestRole,
  onClearRole,
  onActivatePlanned,
  onPause,
  onResume,
  onOpenCompleteProject,
  onReopenProject,
  onArchive,
  onRestore,
}) => {
  const [showMore, setShowMore] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [showNextPicker, setShowNextPicker] = useState(false);
  const [editingNotes, setEditingNotes] = useState(false);
  const [notesDraft, setNotesDraft] = useState(project.notes ?? '');
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSaveError, setNotesSaveError] = useState<string | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const pendingDiscardActionRef = useRef<(() => void) | null>(null);

  const prevProjectIdRef = useRef(project.id);
  const prevNotesRef = useRef(project.notes ?? '');
  const editingNotesRef = useRef(editingNotes);
  editingNotesRef.current = editingNotes;
  const notesDraftRef = useRef(notesDraft);
  notesDraftRef.current = notesDraft;

  const notesDirty = editingNotes && notesDraft !== (project.notes ?? '');

  useEffect(() => {
    const nextNotes = project.notes ?? '';
    if (prevProjectIdRef.current !== project.id) {
      prevProjectIdRef.current = project.id;
      prevNotesRef.current = nextNotes;
      setNotesDraft(nextNotes);
      setEditingNotes(false);
      setNotesSaveError(null);
      setConfirmDiscardOpen(false);
      pendingDiscardActionRef.current = null;
      return;
    }
    // Preserve an in-progress dirty draft if project.notes refreshes externally
    if (!editingNotesRef.current || notesDraftRef.current === prevNotesRef.current) {
      setNotesDraft(nextNotes);
    }
    prevNotesRef.current = nextNotes;
  }, [project.id, project.notes]);

  useEffect(() => {
    onDirtyChange?.(notesDirty);
  }, [notesDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const runOrConfirmDiscard = useCallback(
    (action: () => void) => {
      if (!notesDirty) {
        action();
        return;
      }
      pendingDiscardActionRef.current = action;
      setConfirmDiscardOpen(true);
    },
    [notesDirty]
  );

  const nowMs = useLocalNowMs();

  const weekSchedule = useMemo(
    () => getProjectWeekSchedule(project.id, milestones, tasks, nowMs),
    [project.id, milestones, tasks, nowMs]
  );

  const projectMilestones = weekSchedule.allMilestones;
  const projectTasks = weekSchedule.allTasks;
  const visibleMilestones = weekSchedule.milestones;
  const visibleTasks = weekSchedule.tasks;

  const openTasks = useMemo(() => projectTasks.filter(isTaskOpen), [projectTasks]);

  const progress = useMemo(
    () => calculateProjectProgress(project, milestones, tasks),
    [project, milestones, tasks]
  );

  const nextActionTask = project.next_action_task_id
    ? projectTasks.find((t) => t.id === project.next_action_task_id && isTaskOpen(t)) ?? null
    : null;

  const readyMilestones = useMemo(
    () =>
      projectMilestones
        .map((m) => ({ milestone: m, mp: calculateMilestoneProgress(m, projectTasks) }))
        .filter((x) => x.mp.readyToComplete),
    [projectMilestones, projectTasks]
  );

  const projectActivities = useMemo(
    () => getProjectActivities(project.id, milestones, tasks, activities),
    [activities, project.id, milestones, tasks]
  );

  const metaLine = [
    formatStatus(project.status),
    project.attention_role !== AttentionRole.None ? formatRole(project.attention_role) : null,
    `${formatPriority(project.priority).toLowerCase()} priority`,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="mx-auto w-full max-w-2xl px-5 pb-28 pt-6 sm:px-8 lg:max-w-4xl lg:px-10 lg:pb-14 lg:pt-10">
      {/* Top Action Bar */}
      <header className="mb-5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => runOrConfirmDiscard(onBack)}
          className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E]"
        >
          Back
        </button>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => runOrConfirmDiscard(onEdit)}
            className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E]"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={() => setShowMore(true)}
            className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E]"
          >
            More
          </button>
        </div>
      </header>

      <div className="space-y-4">
        {/* Hero Progress Block */}
        <section className="rounded-[28px] bg-[#FA4A21] p-6 text-[#111111] sm:p-7">
          <p className="text-sm font-medium text-[#111111]">{metaLine}</p>
          <h1 className="mt-1.5 font-display text-[clamp(1.85rem,5vw,2.6rem)] leading-[1.06] tracking-tight text-[#111111]">
            {project.name}
          </h1>
          <p className="mt-2 text-sm font-medium text-[#111111] sm:text-base">
            Outcome: {project.desired_outcome}
          </p>
          {project.description && (
            <p className="mt-1 text-sm text-[#111111]/85">{project.description}</p>
          )}
          {(project.start_date || project.deadline) && (
            <p className="mt-2 text-xs font-semibold text-[#111111]/85">
              {project.start_date ? `Start: ${formatShortDate(project.start_date)}` : ''}
              {project.start_date && project.deadline ? ' · ' : ''}
              {project.deadline ? `Deadline: ${formatShortDate(project.deadline)}` : ''}
            </p>
          )}

          <div className="mt-5">
            {progress.displayPercent !== null ? (
              <>
                <div className="font-display text-[clamp(3.2rem,10vw,4.5rem)] leading-[0.9] text-[#111111] tabular-nums">
                  {progress.displayPercent}%
                </div>
                <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-[#FDE1D5]/80">
                  <div
                    className="progress-fill h-full rounded-full bg-[#111111]"
                    style={{ width: `${Math.max(2, Math.min(100, progress.displayPercent))}%` }}
                  />
                </div>
              </>
            ) : (
              <div className="py-1 font-display text-3xl text-[#111111]">Not started</div>
            )}

            <button
              type="button"
              onClick={() => setShowBreakdown((v) => !v)}
              className="mt-3 flex w-full items-center justify-between gap-2 text-left text-sm font-medium text-[#111111]"
            >
              <span>{progress.explanation}</span>
              {progress.contributors.length > 0 && (
                showBreakdown ? (
                  <ChevronUp className="h-4 w-4 shrink-0" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0" />
                )
              )}
            </button>

            {showBreakdown && progress.contributors.length > 0 && (
              <div className="motion-fade-up mt-3 space-y-1.5 rounded-[18px] bg-[#111111]/12 p-3.5 text-xs font-medium text-[#111111]">
                {progress.contributors.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-3">
                    <span className="truncate">
                      {c.name}
                      {c.isEmptyIncomplete ? ' (empty, counts as 0%)' : ` (${c.completedCount}/${c.eligibleCount})`}
                    </span>
                    <span className="shrink-0 font-bold tabular-nums">{c.displayPercent}%</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Ready-to-complete milestone confirmation prompt */}
        {readyMilestones.map(({ milestone }) => (
          <section
            key={milestone.id}
            className="motion-fade-up flex flex-col gap-3 rounded-[24px] bg-[#1D1D21] p-5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="text-xs font-semibold text-[#C6F21A]">All eligible tasks done</p>
              <p className="mt-0.5 text-base font-bold text-[#F2F1EE]">
                “{milestone.name}” — Ready to complete?
              </p>
            </div>
            <button
              type="button"
              onClick={() => onCompleteMilestone(milestone.id)}
              className="min-h-[44px] shrink-0 rounded-full bg-[#C6F21A] px-5 text-sm font-bold text-[#111111] hover:opacity-90"
            >
              Complete milestone
            </button>
          </section>
        ))}

        {/* Next Action Card */}
        <section className="rounded-[28px] bg-[#1D1D21] p-6">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-[#9A9AA2]">Next action</span>
            {openTasks.length > 0 && (
              <button
                type="button"
                onClick={() => setShowNextPicker(true)}
                className="min-h-[44px] px-2 text-xs font-semibold text-[#53C9F0] hover:underline"
              >
                {nextActionTask ? 'Change' : 'Choose'}
              </button>
            )}
          </div>

          {nextActionTask ? (
            <div className="mt-2 space-y-4">
              <button
                type="button"
                onClick={() => runOrConfirmDiscard(() => onEditTask(nextActionTask.id))}
                className="block text-left font-display text-xl leading-snug text-[#F2F1EE] hover:underline"
              >
                {nextActionTask.title}
              </button>
              <button
                type="button"
                onClick={() => onToggleTaskDone(nextActionTask)}
                className="min-h-[52px] w-full rounded-full bg-[#F2F1EE] px-6 text-base font-bold text-[#111111] transition-opacity hover:opacity-90"
              >
                Mark done
              </button>
            </div>
          ) : (
            <div className="mt-2 space-y-3">
              <p className="text-sm text-[#9A9AA2]">
                {openTasks.length > 0
                  ? 'No next action selected. Choose one open task to focus on next.'
                  : 'Add an open task to select a next action for this project.'}
              </p>
              <button
                type="button"
                onClick={
                  openTasks.length > 0
                    ? () => setShowNextPicker(true)
                    : () => runOrConfirmDiscard(onAddTask)
                }
                className="min-h-[48px] w-full rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
              >
                {openTasks.length > 0 ? 'Select next action' : 'Add task'}
              </button>
            </div>
          )}
        </section>

        {/* Milestones Summary Card */}
        <section className="rounded-[28px] bg-[#1D1D21] p-6">
          <button
            type="button"
            onClick={() => runOrConfirmDiscard(onOpenMilestones)}
            className="mb-2 flex min-h-[44px] w-full items-center justify-between text-left"
          >
            <div>
              <h2 className="font-display text-xl text-[#F2F1EE]">Milestones</h2>
              {weekSchedule.hasSchedule && (
                <p className="mt-0.5 text-xs font-medium text-[#9A9AA2] tabular-nums">
                  This week · {weekSchedule.weekLabel}
                </p>
              )}
            </div>
            <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-[#9A9AA2]">
              {weekSchedule.hasSchedule ? 'View all' : 'Manage'} <ChevronRight className="h-4 w-4" />
            </span>
          </button>

          {projectMilestones.length === 0 ? (
            <p className="text-sm text-[#9A9AA2]">
              No milestones yet. Add milestones to break this project into equal-weight stages.
            </p>
          ) : visibleMilestones.length === 0 ? (
            <p className="text-sm text-[#9A9AA2]">
              No milestones scheduled for this week.
            </p>
          ) : (
            <div className="space-y-2">
              {visibleMilestones.map((m) => {
                const mp = calculateMilestoneProgress(m, projectTasks);
                const done = m.status === MilestoneStatus.Completed;
                const dateLabel =
                  m.start_date && m.target_date
                    ? `${formatShortDate(m.start_date)} – ${formatShortDate(m.target_date)}`
                    : m.start_date
                      ? `Starts ${formatShortDate(m.start_date)}`
                      : m.target_date
                        ? `Target ${formatShortDate(m.target_date)}`
                        : null;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => runOrConfirmDiscard(() => onOpenMilestone(m.id))}
                    className="flex min-h-[48px] w-full items-center gap-3.5 rounded-[16px] px-1 py-1 text-left transition-colors hover:bg-[#2A2A30]/50"
                  >
                    <span
                      aria-hidden="true"
                      className={`h-5 w-5 shrink-0 rounded-full ${
                        done
                          ? 'bg-[#C6F21A]'
                          : m.status === MilestoneStatus.InProgress
                            ? 'border-[3px] border-[#C6F21A]'
                            : 'border-[3px] border-[#6A6A74]'
                      }`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-[#F2F1EE] sm:text-base">
                        {m.name}, {mp.label}
                        {done ? ', completed' : m.status === MilestoneStatus.InProgress ? `, ${formatMilestoneStatus(m.status).toLowerCase()}` : ''}
                      </span>
                      {dateLabel && (
                        <span className="block text-xs text-[#9A9AA2] tabular-nums">
                          {dateLabel}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Tasks Summary Card */}
        <section className="rounded-[28px] bg-[#1D1D21] p-6">
          <button
            type="button"
            onClick={() => runOrConfirmDiscard(onOpenTasks)}
            className="mb-2 flex min-h-[44px] w-full items-center justify-between text-left"
          >
            <div>
              <h2 className="font-display text-xl text-[#F2F1EE]">Tasks</h2>
              {weekSchedule.hasSchedule && (
                <p className="mt-0.5 text-xs font-medium text-[#9A9AA2] tabular-nums">
                  This week · {weekSchedule.weekLabel}
                </p>
              )}
            </div>
            <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-[#9A9AA2]">
              View all <ChevronRight className="h-4 w-4" />
            </span>
          </button>

          {projectTasks.length === 0 ? (
            <p className="mb-4 text-sm text-[#9A9AA2]">No tasks added yet.</p>
          ) : visibleTasks.length === 0 ? (
            <p className="mb-4 text-sm text-[#9A9AA2]">No tasks scheduled for this week.</p>
          ) : (
            <div className="mb-4 space-y-1.5">
              {visibleTasks.slice(0, 6).map((t) => {
                const done = t.status === TaskStatus.Completed;
                const cancelled = t.status === TaskStatus.Cancelled;
                const taskDateLabel =
                  t.scheduled_at && t.due_at
                    ? `${formatShortDate(t.scheduled_at)} – ${formatShortDate(t.due_at)}`
                    : t.scheduled_at
                      ? `Scheduled ${formatShortDate(t.scheduled_at)}`
                      : t.due_at
                        ? `Due ${formatShortDate(t.due_at)}`
                        : null;
                return (
                  <div
                    key={t.id}
                    className="flex min-h-[48px] items-center gap-2 rounded-[16px] hover:bg-[#2A2A30]/40"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleTaskDone(t)}
                      aria-label={
                        done ? `Reopen "${t.title}"` : `Mark "${t.title}" completed`
                      }
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                    >
                      <span
                        className={`h-5 w-5 rounded-full transition-colors ${
                          done
                            ? 'bg-[#C6F21A]'
                            : cancelled
                              ? 'bg-[#6A6A74]'
                              : 'border-[3px] border-[#C6F21A]'
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => runOrConfirmDiscard(() => onEditTask(t.id))}
                      className={`min-h-[44px] min-w-0 flex-1 py-2 text-left text-sm sm:text-base ${
                        done || cancelled
                          ? 'text-[#9A9AA2] line-through'
                          : 'font-medium text-[#F2F1EE]'
                      }`}
                    >
                      <span className="block truncate">{t.title}</span>
                      {weekSchedule.hasSchedule && taskDateLabel && (
                        <span className="block truncate text-xs font-normal text-[#9A9AA2] tabular-nums">
                          {taskDateLabel}
                        </span>
                      )}
                    </button>
                  </div>
                );
              })}
              {visibleTasks.length > 6 && (
                <button
                  type="button"
                  onClick={() => runOrConfirmDiscard(onOpenTasks)}
                  className="pt-1 text-xs font-semibold text-[#53C9F0] hover:underline"
                >
                  {weekSchedule.hasSchedule
                    ? `Show all ${visibleTasks.length} tasks this week`
                    : `Show all ${visibleTasks.length} tasks`}
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => runOrConfirmDiscard(onAddTask)}
            className="min-h-[48px] w-full rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E]"
          >
            Add task
          </button>
        </section>

        {/* Project Notes (single plain-text field per 04 §11) */}
        <section className="rounded-[28px] bg-[#1D1D21] p-6">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="font-display text-xl text-[#F2F1EE]">Notes</h2>
            {!editingNotes && (
              <button
                type="button"
                onClick={() => setEditingNotes(true)}
                className="min-h-[44px] px-2 text-xs font-semibold text-[#53C9F0] hover:underline"
              >
                {project.notes ? 'Edit' : 'Add notes'}
              </button>
            )}
          </div>

          {editingNotes ? (
            <div className="space-y-3">
              <textarea
                aria-label="Project notes"
                rows={4}
                value={notesDraft}
                disabled={savingNotes}
                onChange={(e) => {
                  setNotesDraft(e.target.value);
                  if (notesSaveError) setNotesSaveError(null);
                }}
                placeholder="Keep brief context or reminders for this project…"
                className="w-full rounded-[20px] border border-[#6A6A74] bg-[#18181B] p-4 text-sm text-[#F2F1EE] placeholder:text-[#9A9AA2] disabled:opacity-60"
              />
              {notesSaveError && (
                <p role="alert" className="text-xs font-medium text-[#E08E89]">
                  {notesSaveError}
                </p>
              )}
              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={savingNotes}
                  onClick={() =>
                    runOrConfirmDiscard(() => {
                      setNotesDraft(project.notes ?? '');
                      setNotesSaveError(null);
                      setEditingNotes(false);
                    })
                  }
                  className="min-h-[44px] flex-1 rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingNotes}
                  onClick={async () => {
                    setSavingNotes(true);
                    setNotesSaveError(null);
                    try {
                      const ok = await onSaveNotes(notesDraft);
                      if (ok) {
                        setEditingNotes(false);
                        setNotesSaveError(null);
                      } else {
                        setNotesSaveError('Notes were not saved. Your draft is still here.');
                      }
                    } catch (err) {
                      setNotesSaveError(
                        err instanceof Error
                          ? err.message
                          : 'Notes were not saved. Your draft is still here.'
                      );
                    } finally {
                      setSavingNotes(false);
                    }
                  }}
                  className="min-h-[44px] flex-1 rounded-full bg-[#F2F1EE] px-5 text-sm font-bold text-[#111111] disabled:opacity-60"
                >
                  {savingNotes ? 'Saving…' : 'Save notes'}
                </button>
              </div>
            </div>
          ) : (
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#D6D6DB]">
              {project.notes || 'No notes yet.'}
            </p>
          )}
        </section>

        {/* History button */}
        <button
          type="button"
          onClick={() => setShowHistory(true)}
          className="min-h-[52px] w-full rounded-full bg-[#2A2A30] px-6 text-sm font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E]"
        >
          History
        </button>
      </div>

      {/* More Actions Modal (Lifecycle & Attention Roles — NEVER Delete!) */}
      <Modal open={showMore} title="Project actions" onClose={() => setShowMore(false)}>
        <div className="space-y-2.5">
          {project.status === ProjectStatus.Planned && (
            <button
              type="button"
              onClick={async () => {
                setShowMore(false);
                await onActivatePlanned();
              }}
              className="min-h-[50px] w-full rounded-full bg-[#F2F1EE] px-5 font-bold text-[#111111]"
            >
              Activate project
            </button>
          )}

          {(project.status === ProjectStatus.Active || project.status === ProjectStatus.Planned) && (
            <>
              {project.attention_role !== AttentionRole.Main && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMore(false);
                    onRequestRole(AttentionRole.Main);
                  }}
                  className="min-h-[50px] w-full rounded-full bg-[#FA4A21] px-5 font-bold text-[#111111]"
                >
                  Set as Main project
                </button>
              )}
              {project.attention_role !== AttentionRole.Secondary && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMore(false);
                    onRequestRole(AttentionRole.Secondary);
                  }}
                  className="min-h-[50px] w-full rounded-full bg-[#2A2A30] px-5 font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
                >
                  Set as Secondary project
                </button>
              )}
              {project.attention_role !== AttentionRole.None && (
                <button
                  type="button"
                  onClick={async () => {
                    setShowMore(false);
                    await onClearRole();
                  }}
                  className="min-h-[50px] w-full rounded-full bg-[#2A2A30] px-5 font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
                >
                  Remove attention role (keep Active)
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  setShowMore(false);
                  await onPause();
                }}
                className="min-h-[50px] w-full rounded-full bg-[#2A2A30] px-5 font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
              >
                Pause project
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMore(false);
                  onOpenCompleteProject();
                }}
                className="min-h-[50px] w-full rounded-full bg-[#2A2A30] px-5 font-semibold text-[#C6F21A] hover:bg-[#36363E]"
              >
                Complete project
              </button>
            </>
          )}

          {project.status === ProjectStatus.Paused && (
            <>
              <button
                type="button"
                onClick={async () => {
                  setShowMore(false);
                  await onResume();
                }}
                className="min-h-[50px] w-full rounded-full bg-[#F2F1EE] px-5 font-bold text-[#111111]"
              >
                Resume project (Active, no role)
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMore(false);
                  onOpenCompleteProject();
                }}
                className="min-h-[50px] w-full rounded-full bg-[#2A2A30] px-5 font-semibold text-[#C6F21A] hover:bg-[#36363E]"
              >
                Complete project
              </button>
            </>
          )}

          {project.status === ProjectStatus.Completed && (
            <button
              type="button"
              onClick={async () => {
                setShowMore(false);
                await onReopenProject();
              }}
              className="min-h-[50px] w-full rounded-full bg-[#F2F1EE] px-5 font-bold text-[#111111]"
            >
              Reopen project (Active, no role)
            </button>
          )}

          {project.status === ProjectStatus.Archived ? (
            <button
              type="button"
              onClick={async () => {
                setShowMore(false);
                await onRestore();
              }}
              className="min-h-[50px] w-full rounded-full bg-[#F2F1EE] px-5 font-bold text-[#111111]"
            >
              Restore project
            </button>
          ) : (
            <button
              type="button"
              onClick={async () => {
                setShowMore(false);
                await onArchive();
              }}
              className="min-h-[50px] w-full rounded-full bg-[#2A2A30] px-5 font-semibold text-[#D5A76C] hover:bg-[#36363E]"
            >
              Archive project
            </button>
          )}

          <p className="pt-2 text-center text-xs text-[#9A9AA2]">
            Projects are never deleted—archiving keeps all milestones, tasks, and history safely.
          </p>
        </div>
      </Modal>

      {/* Pick Next Action Modal */}
      <Modal
        open={showNextPicker}
        title="Choose next action"
        onClose={() => setShowNextPicker(false)}
      >
        <div className="space-y-2.5">
          {openTasks.map((t) => {
            const selected = project.next_action_task_id === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={async () => {
                  await onSelectNextAction(t.id);
                  setShowNextPicker(false);
                }}
                className={`flex min-h-[50px] w-full items-center justify-between rounded-[20px] px-4 py-3 text-left text-sm font-medium ${
                  selected
                    ? 'bg-[#F2F1EE] text-[#111111]'
                    : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#36363E]'
                }`}
              >
                <span className="truncate">{t.title}</span>
                {selected && <span className="ml-2 shrink-0 text-xs font-bold">Selected</span>}
              </button>
            );
          })}
          {project.next_action_task_id && (
            <button
              type="button"
              onClick={async () => {
                await onSelectNextAction(null);
                setShowNextPicker(false);
              }}
              className="min-h-[48px] w-full rounded-full bg-[#121214] px-5 text-sm font-semibold text-[#9A9AA2] hover:text-[#F2F1EE]"
            >
              Clear next action
            </button>
          )}
        </div>
      </Modal>

      {/* History Modal */}
      <Modal open={showHistory} title="Project history" onClose={() => setShowHistory(false)}>
        {projectActivities.length === 0 ? (
          <p className="text-sm text-[#9A9AA2]">No recorded changes yet.</p>
        ) : (
          <div className="space-y-3">
            {projectActivities.map((a) => (
              <div key={a.id} className="rounded-[18px] bg-[#121214] p-4">
                <p className="text-sm font-medium text-[#F2F1EE]">{a.summary}</p>
                <p className="mt-1 text-xs text-[#9A9AA2] tabular-nums">
                  {formatDateTime(a.created_at)}
                </p>
              </div>
            ))}
          </div>
        )}
      </Modal>
      {/* Confirm discarding dirty project notes */}
      <ConfirmModal
        open={confirmDiscardOpen}
        title="Discard unsaved notes?"
        message="You have unsaved edits in Project notes. Discard them?"
        confirmLabel="Discard"
        destructive
        onCancel={() => {
          pendingDiscardActionRef.current = null;
          setConfirmDiscardOpen(false);
        }}
        onConfirm={() => {
          const action = pendingDiscardActionRef.current;
          pendingDiscardActionRef.current = null;
          setConfirmDiscardOpen(false);
          setNotesDraft(project.notes ?? '');
          setNotesSaveError(null);
          setEditingNotes(false);
          onDirtyChange?.(false);
          action?.();
        }}
      />
    </div>
  );
};
