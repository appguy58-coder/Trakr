import React, { useEffect, useState } from 'react';
import {
  type Milestone,
  Priority,
  type Project,
  type Task,
  TaskStatus,
} from '../../domain/types';
import { isProjectEligibleForNewWork } from '../../domain/rules';
import { formatPriority, formatTaskStatus } from '../../utils/format';
import { ConfirmModal } from '../ui/ConfirmModal';

interface TaskEditorScreenProps {
  mode: 'create' | 'edit';
  initialProjectId: string;
  initialMilestoneId?: string | null;
  task?: Task | null;
  projects: Project[];
  milestones: Milestone[];
  isCurrentNextAction: boolean;
  orderIndex?: number;
  totalInGroup?: number;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSave: (data: {
    project_id: string;
    milestone_id: string | null;
    title: string;
    description: string | null;
    priority: Priority;
    status: TaskStatus;
    scheduled_at: string | null;
    due_at: string | null;
    notes: string | null;
    setAsNextAction: boolean;
  }) => Promise<boolean>;
  onReorder?: (direction: 'up' | 'down') => Promise<void>;
  onDelete?: () => Promise<boolean>;
}

const TASK_STATUSES = [
  TaskStatus.Todo,
  TaskStatus.InProgress,
  TaskStatus.Completed,
  TaskStatus.Cancelled,
];
const PRIORITIES = [Priority.Critical, Priority.High, Priority.Medium, Priority.Low];

const INPUT_CLASS =
  'min-h-[52px] w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] px-4 text-base text-[#F5F4F1] placeholder:text-[#A5A3AA] focus:border-[#42C5EB] focus:outline-none';

export const TaskEditorScreen: React.FC<TaskEditorScreenProps> = ({
  mode,
  initialProjectId,
  initialMilestoneId = null,
  task,
  projects,
  milestones,
  isCurrentNextAction,
  orderIndex = 0,
  totalInGroup = 0,
  onCancel,
  onDirtyChange,
  onSave,
  onReorder,
  onDelete,
}) => {
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [projectId, setProjectId] = useState(task?.project_id ?? initialProjectId);
  const [milestoneId, setMilestoneId] = useState(task?.milestone_id ?? initialMilestoneId ?? '');
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? TaskStatus.Todo);
  const [priority, setPriority] = useState<Priority>(task?.priority ?? Priority.Medium);
  const [scheduledAt, setScheduledAt] = useState(task?.scheduled_at ?? '');
  const [dueAt, setDueAt] = useState(task?.due_at ?? '');
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [isNextAction, setIsNextAction] = useState(isCurrentNextAction);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const availableProjects = projects.filter(
    (p) => isProjectEligibleForNewWork(p) || p.id === (task?.project_id ?? initialProjectId)
  );
  const availableMilestones = milestones
    .filter((m) => m.project_id === projectId && m.deleted_at === null)
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at);

  const canBeNextAction = status === TaskStatus.Todo || status === TaskStatus.InProgress;

  const isDirty =
    mode === 'create'
      ? Boolean(title.trim() || description.trim() || notes.trim() || scheduledAt || dueAt)
      : title !== (task?.title ?? '') ||
        description !== (task?.description ?? '') ||
        projectId !== (task?.project_id ?? initialProjectId) ||
        milestoneId !== (task?.milestone_id ?? '') ||
        status !== (task?.status ?? TaskStatus.Todo) ||
        priority !== (task?.priority ?? Priority.Medium) ||
        scheduledAt !== (task?.scheduled_at ?? '') ||
        dueAt !== (task?.due_at ?? '') ||
        notes !== (task?.notes ?? '') ||
        isNextAction !== isCurrentNextAction;

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const handleCancelClick = () => {
    if (isDirty) {
      setShowDiscardConfirm(true);
      return;
    }
    onCancel();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Task title is required.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const ok = await onSave({
        project_id: projectId,
        milestone_id: milestoneId || null,
        title: title.trim(),
        description: description.trim() || null,
        priority,
        status,
        scheduled_at: scheduledAt || null,
        due_at: dueAt || null,
        notes: notes.trim() || null,
        setAsNextAction: canBeNextAction && isNextAction,
      });
      if (ok) {
        onDirtyChange?.(false);
      } else {
        setError('Could not save locally. Your edits are still here — please retry.');
        setSubmitting(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save task.');
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-5 pb-20 pt-6 sm:px-8 lg:max-w-3xl lg:px-10 lg:pb-14 lg:pt-10">
      <header className="mb-6 flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl tracking-tight text-[#F5F4F1]">
          {mode === 'create' ? 'New task' : 'Edit task'}
        </h1>
        <button
          type="button"
          onClick={handleCancelClick}
          className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
        >
          Cancel
        </button>
      </header>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error && (
          <div
            role="alert"
            className="rounded-[20px] border border-[#E07670]/50 bg-[#E07670]/14 px-4 py-3 text-sm font-medium text-[#F5F4F1]"
          >
            {error}
          </div>
        )}

        <section className="neon-surface space-y-5 rounded-[28px] p-5 sm:p-6">
          <div>
            <label htmlFor="task-title" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
              Title
            </label>
            <input
              id="task-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Write the About page"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor="task-desc" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
              Description <span className="font-normal text-[#A5A3AA]">(optional)</span>
            </label>
            <input
              id="task-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add detail"
              className={INPUT_CLASS}
            />
          </div>

          {mode === 'edit' && availableProjects.length > 1 && (
            <div>
              <label htmlFor="task-project" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
                Project
              </label>
              <select
                id="task-project"
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setMilestoneId('');
                }}
                className="min-h-[52px] w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] px-4 text-sm text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
              >
                {availableProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="task-milestone" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
              Milestone <span className="font-normal text-[#A5A3AA]">(optional)</span>
            </label>
            <select
              id="task-milestone"
              value={milestoneId}
              onChange={(e) => setMilestoneId(e.target.value)}
              className="min-h-[52px] w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] px-4 text-sm text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
            >
              <option value="">No milestone (project-level task)</option>
              {availableMilestones.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="neon-surface space-y-5 rounded-[28px] p-5 sm:p-6">
          <div>
            <span className="mb-2 block text-sm font-semibold text-[#F5F4F1]">Status</span>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              {TASK_STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setStatus(s);
                    if (s === TaskStatus.Completed || s === TaskStatus.Cancelled) {
                      setIsNextAction(false);
                    }
                  }}
                  className={`min-h-[46px] rounded-full border px-5 text-sm font-semibold transition-colors ${
                    status === s
                      ? s === TaskStatus.Completed
                        ? 'border-[#C1F000]/60 bg-[#C1F000] text-[#111114]'
                        : s === TaskStatus.InProgress
                          ? 'border-[#42C5EB]/60 bg-[#42C5EB] text-[#111114]'
                          : 'border-white/20 bg-[#F5F4F1] text-[#111114]'
                      : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
                  }`}
                >
                  {formatTaskStatus(s)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-2 block text-sm font-semibold text-[#F5F4F1]">Priority</span>
            <div className="flex flex-wrap gap-2">
              {PRIORITIES.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  className={`min-h-[46px] flex-1 rounded-full border px-4 text-sm font-semibold transition-colors sm:flex-none sm:px-6 ${
                    priority === p
                      ? 'border-white/20 bg-[#F5F4F1] text-[#111114]'
                      : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
                  }`}
                >
                  {formatPriority(p)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="task-scheduled" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
                Scheduled <span className="font-normal text-[#A5A3AA]">(optional)</span>
              </label>
              <input
                id="task-scheduled"
                type="date"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="min-h-[52px] w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] px-4 text-sm text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="task-due" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
                Due <span className="font-normal text-[#A5A3AA]">(optional)</span>
              </label>
              <input
                id="task-due"
                type="date"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className="min-h-[52px] w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] px-4 text-sm text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="task-notes" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
              Notes <span className="font-normal text-[#A5A3AA]">(optional)</span>
            </label>
            <textarea
              id="task-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Anything to remember"
              className="w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] p-4 text-sm text-[#F5F4F1] placeholder:text-[#A5A3AA] focus:border-[#42C5EB] focus:outline-none"
            />
          </div>
        </section>

        {/* Next Action toggle card */}
        <div
          className={`${
            isNextAction ? 'neon-glow-cyan' : 'neon-surface'
          } flex items-center justify-between gap-4 rounded-[24px] p-5`}
        >
          <div>
            <p className="font-display text-base text-[#F5F4F1]">Next action</p>
            <p className="text-xs text-[#A5A3AA]">
              {canBeNextAction
                ? isNextAction
                  ? 'Pinned first on the project'
                  : 'Auto-picked by earliest date if left off'
                : 'Only open tasks can be designated as next action'}
            </p>
          </div>
          <button
            type="button"
            disabled={!canBeNextAction}
            onClick={() => setIsNextAction((v) => !v)}
            aria-pressed={isNextAction}
            className={`min-h-[44px] min-w-[68px] rounded-full border px-5 text-sm font-bold transition-colors disabled:opacity-35 ${
              isNextAction
                ? 'border-[#42C5EB]/60 bg-[#42C5EB] text-[#111114]'
                : 'border-white/[0.08] bg-[#24242B] text-[#F5F4F1]'
            }`}
          >
            {isNextAction ? 'On' : 'Off'}
          </button>
        </div>

        {mode === 'edit' && onReorder && totalInGroup > 1 && (
          <div className="neon-surface flex items-center justify-between gap-4 rounded-[24px] p-4 sm:px-5">
            <span className="font-display text-base text-[#F5F4F1] tabular-nums">
              Order: {orderIndex + 1} of {totalInGroup}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={orderIndex <= 0}
                onClick={() => void onReorder('up')}
                className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C] disabled:opacity-35"
              >
                Up
              </button>
              <button
                type="button"
                disabled={orderIndex >= totalInGroup - 1}
                onClick={() => void onReorder('down')}
                className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C] disabled:opacity-35"
              >
                Down
              </button>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[56px] w-full rounded-full bg-[#FF4B1F] px-6 text-base font-bold text-[#111114] shadow-[0_12px_28px_rgba(255,75,31,0.28)] transition-all hover:bg-[#FF633B] disabled:opacity-50"
        >
          {submitting ? 'Saving…' : 'Save task'}
        </button>

        {mode === 'edit' && onDelete && (
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            className="min-h-[48px] w-full rounded-full border border-[#E07670]/25 bg-[#24242B] px-6 text-sm font-semibold text-[#E07670] hover:bg-[#34343C]"
          >
            Delete task
          </button>
        )}
      </form>

      <ConfirmModal
        open={showDiscardConfirm}
        title="Discard changes?"
        message="You have unsaved task edits. Leave this form without saving?"
        confirmLabel="Discard"
        destructive
        onCancel={() => setShowDiscardConfirm(false)}
        onConfirm={() => {
          setShowDiscardConfirm(false);
          onDirtyChange?.(false);
          onCancel();
        }}
      />

      <ConfirmModal
        open={showDeleteConfirm}
        title="Delete task?"
        message={`Remove "${task?.title ?? 'this task'}" from active views? Its history remains in Project History and backups.`}
        confirmLabel="Delete task"
        cancelLabel="Cancel"
        destructive
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={async () => {
          setShowDeleteConfirm(false);
          if (onDelete) {
            const ok = await onDelete();
            if (ok) onDirtyChange?.(false);
          }
        }}
      />
    </div>
  );
};
