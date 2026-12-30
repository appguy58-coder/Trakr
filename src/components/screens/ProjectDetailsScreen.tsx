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
import { formatLocalDateIso, getProjectWeekSchedule } from '../../domain/schedule';
import { pickNextActionByTime, resolveProjectNextAction } from '../../domain/nextAction';
import { getProjectActivities } from '../../domain/history';
import { useLocalNowMs } from '../../hooks/useLocalNowMs';
import {
  formatDateTime,
  formatPriority,
  formatRoleShort,
  formatShortDate,
  formatStatus,
} from '../../utils/format';
import { getProjectAccentTheme } from '../../utils/projectAccent';
import { Modal } from '../ui/Modal';
import { ConfirmModal } from '../ui/ConfirmModal';

interface ProjectDetailsScreenProps {
  project: Project;
  allProjects?: Project[];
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
  allProjects,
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
  const accent = useMemo(
    () => getProjectAccentTheme(project, allProjects),
    [project, allProjects]
  );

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

  const resolvedNextAction = useMemo(
    () => resolveProjectNextAction(project, projectTasks, projectMilestones),
    [project, projectTasks, projectMilestones]
  );
  const nextActionTask = resolvedNextAction.task;
  const autoCandidate = useMemo(
    () => pickNextActionByTime(project.id, projectTasks, projectMilestones),
    [project.id, projectTasks, projectMilestones]
  );
  const todayIso = formatLocalDateIso(nowMs);
  const nextActionDateLabel = (() => {
    if (!nextActionTask || !resolvedNextAction.date) return null;
    const short = formatShortDate(resolvedNextAction.date);
    if (resolvedNextAction.date < todayIso) {
      return resolvedNextAction.dateSource === 'task_due' ||
        resolvedNextAction.dateSource === 'milestone_target'
        ? `Overdue ${short}`
        : `Scheduled ${short}`;
    }
    switch (resolvedNextAction.dateSource) {
      case 'task_due':
        return `Due ${short}`;
      case 'task_scheduled':
        return `Scheduled ${short}`;
      case 'milestone_target':
        return `Milestone due ${short}`;
      case 'milestone_start':
        return `Milestone ${short}`;
      default:
        return short;
    }
  })();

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
    project.attention_role !== AttentionRole.None ? formatRoleShort(project.attention_role) : null,
    formatPriority(project.priority),
  ]
    .filter(Boolean)
    .join(' · ');

  const isOrangeHero = accent.kind === 'orange';

  return (
    <div className="mx-auto w-full max-w-2xl px-5 pb-28 pt-6 sm:px-8 lg:max-w-4xl lg:px-10 lg:pb-14 lg:pt-10">
      {/* Top Action Bar */}
      <header className="mb-5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => runOrConfirmDiscard(onBack)}
          className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] transition-colors hover:bg-[#34343C]"
        >
          Back
        </button>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => runOrConfirmDiscard(onEdit)}
            className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] transition-colors hover:bg-[#34343C]"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={() => setShowMore(true)}
            className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] transition-colors hover:bg-[#34343C]"
          >
            More
          </button>
        </div>
      </header>

      <div className="space-y-4">
        {/* Hero Progress Block — preserves project's exact Neon accent identity */}
        <section className={`${accent.heroCardClass} rounded-[30px] p-5 sm:p-6`}>
          <p
            className={`text-xs font-bold uppercase tracking-wider sm:text-xs ${
              isOrangeHero ? 'text-[#111114]/75' : accent.textClass
            }`}
          >
            {metaLine}
          </p>
          <h1
            className={`mt-1.5 font-display text-[clamp(1.85rem,5vw,2.6rem)] leading-[1.06] tracking-tight ${
              isOrangeHero ? 'text-[#111114]' : 'text-[#F5F4F1]'
            }`}
          >
            {project.name}
          </h1>
          {project.desired_outcome && (
            <p
              className={`mt-2 text-sm font-medium sm:text-base ${
                isOrangeHero ? 'text-[#111114]/82' : 'text-[#DFDEE4]'
              }`}
            >
              {project.desired_outcome}
            </p>
          )}
          {project.description && (
            <p className={`mt-1 text-sm ${isOrangeHero ? 'text-[#111114]/72' : 'text-[#A5A3AA]'}`}>
              {project.description}
            </p>
          )}
          {(project.start_date || project.deadline) && (
            <p
              className={`mt-3 text-xs font-semibold tabular-nums ${
                isOrangeHero ? 'text-[#111114]/72' : 'text-[#A5A3AA]'
              }`}
            >
              {project.start_date && project.deadline
                ? `${formatShortDate(project.start_date)} – ${formatShortDate(project.deadline)}`
                : project.start_date
                  ? `Starts ${formatShortDate(project.start_date)}`
                  : `Due ${formatShortDate(project.deadline!)}`}
            </p>
          )}

          <div className="mt-5">
            {progress.displayPercent !== null ? (
              <>
                <div
                  className={`font-display text-[clamp(3.2rem,10vw,4.5rem)] leading-[0.9] tabular-nums ${
                    isOrangeHero ? 'text-[#111114]' : 'text-[#F5F4F1]'
                  }`}
                >
                  {progress.displayPercent}%
                </div>
                <div
                  className={`mt-3 h-3 w-full overflow-hidden rounded-full ${
                    isOrangeHero ? 'bg-[#FDE1D5]/70' : 'bg-[#34343C]/90'
                  }`}
                >
                  <div
                    className={`progress-fill h-full rounded-full ${accent.heroProgressFillClass}`}
                    style={{ width: `${Math.max(2, Math.min(100, progress.displayPercent))}%` }}
                  />
                </div>
              </>
            ) : (
              <div
                className={`py-1 font-display text-3xl ${
                  isOrangeHero ? 'text-[#111114]/70' : 'text-[#A5A3AA]'
                }`}
              >
                Not started
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowBreakdown((v) => !v)}
              className={`mt-3 flex w-full items-center justify-between gap-2 text-left text-sm font-medium ${
                isOrangeHero ? 'text-[#111114]/82' : 'text-[#D8D7DC]'
              }`}
            >
              <span>{progress.explanation}</span>
              {progress.contributors.length > 0 &&
                (showBreakdown ? (
                  <ChevronUp className={`h-4 w-4 shrink-0 ${isOrangeHero ? 'text-[#111114]/75' : 'text-[#A5A3AA]'}`} />
                ) : (
                  <ChevronDown className={`h-4 w-4 shrink-0 ${isOrangeHero ? 'text-[#111114]/75' : 'text-[#A5A3AA]'}`} />
                ))}
            </button>

            {showBreakdown && progress.contributors.length > 0 && (
              <div
                className={`motion-fade-up mt-3 space-y-1.5 rounded-[18px] p-3.5 text-xs font-medium ${
                  isOrangeHero
                    ? 'bg-[#111114]/90 text-[#DFDEE4]'
                    : 'border border-white/[0.06] bg-[#111114]/80 text-[#DFDEE4]'
                }`}
              >
                {progress.contributors.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-3">
                    <span className="truncate">
                      {c.name}
                      {c.isEmptyIncomplete ? ' (empty, counts as 0%)' : ` (${c.completedCount}/${c.eligibleCount})`}
                    </span>
                    <span className="shrink-0 font-bold text-[#F5F4F1] tabular-nums">{c.displayPercent}%</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Ready-to-complete milestone confirmation prompt (Lime achievement accent) */}
        {readyMilestones.map(({ milestone }) => (
          <section
            key={milestone.id}
            className="motion-fade-up neon-glow-lime flex flex-col gap-3 rounded-[24px] p-5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#C1F000]">
                Tasks complete
              </p>
              <p className="mt-0.5 text-base font-bold text-[#F5F4F1]">{milestone.name}</p>
            </div>
            <button
              type="button"
              onClick={() => onCompleteMilestone(milestone.id)}
              className="min-h-[44px] shrink-0 rounded-full bg-[#C1F000] px-5 text-sm font-bold text-[#111114] hover:brightness-105"
            >
              Complete milestone
            </button>
          </section>
        ))}

        {/* Next Action Card (Cyan task focus indicator) */}
        <section className="neon-surface rounded-[28px] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-bold uppercase tracking-wider text-[#42C5EB]">
              Next action
              {resolvedNextAction.source === 'auto' && (
                <span className="ml-2 font-semibold text-[#A5A3AA]">· Auto</span>
              )}
            </span>
            {openTasks.length > 0 && (
              <button
                type="button"
                onClick={() => setShowNextPicker(true)}
                className="min-h-[44px] px-2 text-xs font-semibold text-[#42C5EB] hover:underline"
              >
                {nextActionTask ? 'Change' : 'Choose'}
              </button>
            )}
          </div>

          {nextActionTask ? (
            <div className="mt-2 space-y-4">
              <div>
                <button
                  type="button"
                  onClick={() => runOrConfirmDiscard(() => onEditTask(nextActionTask.id))}
                  className="block text-left font-display text-xl leading-snug text-[#F5F4F1] hover:underline"
                >
                  {nextActionTask.title}
                </button>
                {nextActionDateLabel && (
                  <p
                    className={`mt-1 text-xs font-medium tabular-nums ${
                      nextActionDateLabel.startsWith('Overdue')
                        ? 'text-[#D5A76C]'
                        : 'text-[#A5A3AA]'
                    }`}
                  >
                    {nextActionDateLabel}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onToggleTaskDone(nextActionTask)}
                className="min-h-[52px] w-full rounded-full bg-[#F5F4F1] px-6 text-base font-bold text-[#111114] transition-opacity hover:opacity-92"
              >
                Mark done
              </button>
            </div>
          ) : (
            <div className="mt-2 space-y-3">
              <p className="text-sm text-[#A5A3AA]">
                {openTasks.length > 0
                  ? 'Pick an open task to do next.'
                  : 'Add a task to pick your next step.'}
              </p>
              <button
                type="button"
                onClick={
                  openTasks.length > 0
                    ? () => setShowNextPicker(true)
                    : () => runOrConfirmDiscard(onAddTask)
                }
                className="min-h-[48px] w-full rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
              >
                {openTasks.length > 0 ? 'Select next action' : 'Add task'}
              </button>
            </div>
          )}
        </section>

        {/* Milestones Summary Card (Lime achievement accent) */}
        <section className="neon-surface rounded-[28px] p-5 sm:p-6">
          <button
            type="button"
            onClick={() => runOrConfirmDiscard(onOpenMilestones)}
            className="mb-2 flex min-h-[44px] w-full items-center justify-between text-left"
          >
            <div>
              <h2 className="font-display text-xl text-[#F5F4F1]">Milestones</h2>
              {weekSchedule.hasSchedule && (
                <p className="mt-0.5 text-xs font-medium text-[#A5A3AA] tabular-nums">
                  This week · {weekSchedule.weekLabel}
                </p>
              )}
            </div>
            <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-[#C1F000]">
              {weekSchedule.hasSchedule ? 'View all' : 'Manage'} <ChevronRight className="h-4 w-4" />
            </span>
          </button>

          {projectMilestones.length === 0 ? (
            <p className="text-sm text-[#A5A3AA]">No milestones yet.</p>
          ) : visibleMilestones.length === 0 ? (
            <p className="text-sm text-[#A5A3AA]">Nothing due this week.</p>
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
                    className="flex min-h-[48px] w-full items-center gap-3.5 rounded-[16px] px-1 py-1 text-left transition-colors hover:bg-[#24242B]/70"
                  >
                    <span
                      aria-hidden="true"
                      className={`h-5 w-5 shrink-0 rounded-full ${
                        done
                          ? 'bg-[#C1F000] shadow-[0_0_8px_rgba(193,240,0,0.45)]'
                          : m.status === MilestoneStatus.InProgress
                            ? 'border-[3px] border-[#C1F000]'
                            : 'border-[3px] border-[#5E5E68]'
                      }`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate text-sm font-medium text-[#F5F4F1] sm:text-base">
                          {m.name}
                        </span>
                        <span className="shrink-0 text-xs font-medium text-[#A5A3AA] tabular-nums">
                          {mp.label}
                        </span>
                      </span>
                      {dateLabel && (
                        <span className="mt-0.5 block text-xs text-[#A5A3AA] tabular-nums">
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

        {/* Tasks Summary Card (Cyan task accent) */}
        <section className="neon-surface rounded-[28px] p-5 sm:p-6">
          <button
            type="button"
            onClick={() => runOrConfirmDiscard(onOpenTasks)}
            className="mb-2 flex min-h-[44px] w-full items-center justify-between text-left"
          >
            <div>
              <h2 className="font-display text-xl text-[#F5F4F1]">Tasks</h2>
              {weekSchedule.hasSchedule && (
                <p className="mt-0.5 text-xs font-medium text-[#A5A3AA] tabular-nums">
                  This week · {weekSchedule.weekLabel}
                </p>
              )}
            </div>
            <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-[#42C5EB]">
              View all <ChevronRight className="h-4 w-4" />
            </span>
          </button>

          {projectTasks.length === 0 ? (
            <p className="mb-4 text-sm text-[#A5A3AA]">No tasks yet.</p>
          ) : visibleTasks.length === 0 ? (
            <p className="mb-4 text-sm text-[#A5A3AA]">Nothing due this week.</p>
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
                    className="flex min-h-[48px] items-center gap-2 rounded-[16px] hover:bg-[#24242B]/60"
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
                            ? 'bg-[#C1F000] shadow-[0_0_8px_rgba(193,240,0,0.4)]'
                            : cancelled
                              ? 'bg-[#5E5E68]'
                              : 'border-[3px] border-[#42C5EB]/80'
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => runOrConfirmDiscard(() => onEditTask(t.id))}
                      className={`min-h-[44px] min-w-0 flex-1 py-2 text-left text-sm sm:text-base ${
                        done || cancelled
                          ? 'text-[#A5A3AA] line-through'
                          : 'font-medium text-[#F5F4F1]'
                      }`}
                    >
                      <span className="block truncate">{t.title}</span>
                      {weekSchedule.hasSchedule && taskDateLabel && (
                        <span className="block truncate text-xs font-normal text-[#A5A3AA] tabular-nums">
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
                  className="pt-1 text-xs font-semibold text-[#42C5EB] hover:underline"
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
            className="min-h-[48px] w-full rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] transition-colors hover:bg-[#34343C]"
          >
            Add task
          </button>
        </section>

        {/* Project Notes */}
        <section className="neon-surface rounded-[28px] p-5 sm:p-6">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="font-display text-xl text-[#F5F4F1]">Notes</h2>
            {!editingNotes && (
              <button
                type="button"
                onClick={() => setEditingNotes(true)}
                className="min-h-[44px] px-2 text-xs font-semibold text-[#42C5EB] hover:underline"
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
                className="w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] p-4 text-sm text-[#F5F4F1] placeholder:text-[#A5A3AA] focus:border-[#42C5EB] focus:outline-none disabled:opacity-60"
              />
              {notesSaveError && (
                <p role="alert" className="text-xs font-medium text-[#E07670]">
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
                  className="min-h-[44px] flex-1 rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] disabled:opacity-60"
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
                  className="min-h-[44px] flex-1 rounded-full bg-[#FF4B1F] px-5 text-sm font-bold text-[#111114] disabled:opacity-60"
                >
                  {savingNotes ? 'Saving…' : 'Save notes'}
                </button>
              </div>
            </div>
          ) : (
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#D8D7DC]">
              {project.notes || 'No notes yet.'}
            </p>
          )}
        </section>

        {/* History button */}
        <button
          type="button"
          onClick={() => setShowHistory(true)}
          className="min-h-[52px] w-full rounded-full border border-white/[0.08] bg-[#24242B] px-6 text-sm font-semibold text-[#F5F4F1] transition-colors hover:bg-[#34343C]"
        >
          History
        </button>
      </div>

      {/* More Actions Modal */}
      <Modal open={showMore} title="Project actions" onClose={() => setShowMore(false)}>
        <div className="space-y-2.5">
          {project.status === ProjectStatus.Planned && (
            <button
              type="button"
              onClick={async () => {
                setShowMore(false);
                await onActivatePlanned();
              }}
              className="min-h-[50px] w-full rounded-full bg-[#42C5EB] px-5 font-bold text-[#111114]"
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
                  className="min-h-[50px] w-full rounded-full bg-[#FF4B1F] px-5 font-bold text-[#111114]"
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
                  className="min-h-[50px] w-full rounded-full border border-[#8957F5]/40 bg-[#8957F5]/18 px-5 font-semibold text-[#D2C2FF] hover:bg-[#8957F5]/26"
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
                  className="min-h-[50px] w-full rounded-full border border-white/[0.08] bg-[#24242B] px-5 font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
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
                className="min-h-[50px] w-full rounded-full border border-white/[0.08] bg-[#24242B] px-5 font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
              >
                Pause project
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMore(false);
                  onOpenCompleteProject();
                }}
                className="min-h-[50px] w-full rounded-full border border-[#C1F000]/30 bg-[#C1F000]/12 px-5 font-semibold text-[#C1F000] hover:bg-[#C1F000]/20"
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
                className="min-h-[50px] w-full rounded-full bg-[#42C5EB] px-5 font-bold text-[#111114]"
              >
                Resume project (Active, no role)
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMore(false);
                  onOpenCompleteProject();
                }}
                className="min-h-[50px] w-full rounded-full border border-[#C1F000]/30 bg-[#C1F000]/12 px-5 font-semibold text-[#C1F000] hover:bg-[#C1F000]/20"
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
              className="min-h-[50px] w-full rounded-full bg-[#F5F4F1] px-5 font-bold text-[#111114]"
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
              className="min-h-[50px] w-full rounded-full bg-[#F5F4F1] px-5 font-bold text-[#111114]"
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
              className="min-h-[50px] w-full rounded-full border border-[#D5A76C]/25 bg-[#24242B] px-5 font-semibold text-[#D5A76C] hover:bg-[#34343C]"
            >
              Archive project
            </button>
          )}

          <p className="pt-2 text-center text-xs text-[#A5A3AA]">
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
            const isManualSelected = project.next_action_task_id === t.id;
            const isAutoSelected =
              !project.next_action_task_id && resolvedNextAction.task?.id === t.id;
            const selected = isManualSelected || isAutoSelected;
            const taskDate = t.scheduled_at || t.due_at;
            return (
              <button
                key={t.id}
                type="button"
                onClick={async () => {
                  await onSelectNextAction(t.id);
                  setShowNextPicker(false);
                }}
                className={`flex min-h-[50px] w-full items-center justify-between gap-3 rounded-[20px] border px-4 py-3 text-left text-sm font-medium ${
                  selected
                    ? 'border-[#42C5EB]/60 bg-[#42C5EB]/18 text-[#F5F4F1]'
                    : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
                }`}
              >
                <div className="min-w-0">
                  <span className="block truncate">{t.title}</span>
                  {taskDate && (
                    <span className="mt-0.5 block text-xs text-[#A5A3AA] tabular-nums">
                      {t.scheduled_at ? `Scheduled ${formatShortDate(t.scheduled_at)}` : `Due ${formatShortDate(t.due_at)}`}
                    </span>
                  )}
                </div>
                {isManualSelected ? (
                  <span className="shrink-0 text-xs font-bold text-[#42C5EB]">Selected</span>
                ) : isAutoSelected ? (
                  <span className="shrink-0 text-xs font-bold text-[#42C5EB]">Auto</span>
                ) : null}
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
              className="min-h-[48px] w-full rounded-full border border-white/[0.06] bg-[#111114] px-5 text-sm font-semibold text-[#A5A3AA] hover:text-[#F5F4F1]"
            >
              {autoCandidate
                ? `Auto-pick by date (${autoCandidate.task.title})`
                : 'Clear next action'}
            </button>
          )}
        </div>
      </Modal>

      {/* History Modal */}
      <Modal open={showHistory} title="Project history" onClose={() => setShowHistory(false)}>
        {projectActivities.length === 0 ? (
          <p className="text-sm text-[#A5A3AA]">No recorded changes yet.</p>
        ) : (
          <div className="space-y-3">
            {projectActivities.map((a) => (
              <div key={a.id} className="rounded-[18px] border border-white/[0.06] bg-[#111114] p-4">
                <p className="text-sm font-medium text-[#F5F4F1]">{a.summary}</p>
                <p className="mt-1 text-xs text-[#A5A3AA] tabular-nums">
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
