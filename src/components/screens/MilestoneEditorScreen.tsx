import React, { useEffect, useState } from 'react';
import {
  type Milestone,
  MilestoneStatus,
  type Task,
} from '../../domain/types';
import { calculateMilestoneProgress } from '../../domain/progress';
import { formatMilestoneStatus } from '../../utils/format';
import { ConfirmModal } from '../ui/ConfirmModal';

interface MilestoneEditorScreenProps {
  mode: 'create' | 'edit';
  milestone?: Milestone | null;
  orderIndex: number;
  totalCount: number;
  tasks: Task[];
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSave: (data: {
    name: string;
    description: string | null;
    completion_criteria: string | null;
    start_date: string | null;
    target_date: string | null;
  }) => Promise<boolean>;
  onReorder?: (direction: 'up' | 'down') => Promise<void>;
  onComplete?: () => Promise<void>;
  onReopen?: () => Promise<void>;
  onDelete?: () => Promise<boolean>;
}

export const MilestoneEditorScreen: React.FC<MilestoneEditorScreenProps> = ({
  mode,
  milestone,
  orderIndex,
  totalCount,
  tasks,
  onCancel,
  onDirtyChange,
  onSave,
  onReorder,
  onComplete,
  onReopen,
  onDelete,
}) => {
  const [name, setName] = useState(milestone?.name ?? '');
  const [description, setDescription] = useState(milestone?.description ?? '');
  const [criteria, setCriteria] = useState(milestone?.completion_criteria ?? '');
  const [startDate, setStartDate] = useState(milestone?.start_date ?? '');
  const [targetDate, setTargetDate] = useState(milestone?.target_date ?? '');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const mp = milestone ? calculateMilestoneProgress(milestone, tasks) : null;
  const isCompleted = milestone?.status === MilestoneStatus.Completed;
  const canComplete = Boolean(milestone && !isCompleted && mp && mp.openCount === 0);

  const isDirty =
    mode === 'create'
      ? Boolean(name.trim() || description.trim() || criteria.trim() || startDate || targetDate)
      : name !== (milestone?.name ?? '') ||
        description !== (milestone?.description ?? '') ||
        criteria !== (milestone?.completion_criteria ?? '') ||
        startDate !== (milestone?.start_date ?? '') ||
        targetDate !== (milestone?.target_date ?? '');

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
    if (!name.trim()) {
      setError('Milestone name is required.');
      return;
    }
    if (startDate && targetDate && startDate > targetDate) {
      setError('Start date cannot be after target date.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const ok = await onSave({
        name: name.trim(),
        description: description.trim() || null,
        completion_criteria: criteria.trim() || null,
        start_date: startDate || null,
        target_date: targetDate || null,
      });
      if (ok) {
        onDirtyChange?.(false);
      } else {
        setError('Could not save locally. Your edits are still here — please retry.');
        setSubmitting(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save milestone.');
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-5 pb-20 pt-6 sm:px-8 lg:max-w-3xl lg:px-10 lg:pb-14 lg:pt-10">
      <header className="mb-6 flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl tracking-tight text-[#F2F1EE]">
          {mode === 'create' ? 'New milestone' : 'Edit milestone'}
        </h1>
        <button
          type="button"
          onClick={handleCancelClick}
          className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
        >
          Cancel
        </button>
      </header>

      {mode === 'edit' && milestone && mp && (
        <section className="mb-6 rounded-[28px] bg-[#1D1D21] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-4">
            <span className="font-display text-lg text-[#F2F1EE]">
              {formatMilestoneStatus(milestone.status)}
            </span>
            <span className="font-display text-2xl text-[#F2F1EE] tabular-nums">
              {mp.label}
            </span>
          </div>
          <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[#2A2A30]">
            {mp.displayPercent !== null && mp.displayPercent > 0 && (
              <div
                className={`progress-fill h-full rounded-full ${isCompleted ? 'bg-[#C6F21A]' : 'bg-[#53C9F0]'}`}
                style={{ width: `${Math.max(3, Math.min(100, mp.displayPercent))}%` }}
              />
            )}
          </div>
          <p className="mt-3 text-sm text-[#9A9AA2]">
            {isCompleted
              ? 'This milestone is marked Completed. Adding or reopening an open task returns it to In progress.'
              : mp.openCount > 0
                ? 'Finish, cancel, or move open tasks to mark it completed.'
                : mp.eligibleCount > 0
                  ? 'All eligible tasks are done. Ready to complete!'
                  : 'No tasks yet. You can mark it completed explicitly when ready.'}
          </p>

          <div className="mt-4 flex flex-wrap gap-2.5">
            {!isCompleted && onComplete && (
              <button
                type="button"
                disabled={!canComplete}
                onClick={async () => {
                  try {
                    await onComplete();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Cannot complete milestone.');
                  }
                }}
                className="min-h-[44px] rounded-full bg-[#C6F21A] px-5 text-sm font-bold text-[#111111] transition-colors disabled:cursor-not-allowed disabled:bg-[#2A2A30] disabled:text-[#9A9AA2]"
              >
                Mark completed
              </button>
            )}
            {isCompleted && onReopen && (
              <button
                type="button"
                onClick={onReopen}
                className="min-h-[44px] rounded-full bg-[#F2F1EE] px-5 text-sm font-bold text-[#111111]"
              >
                Reopen milestone
              </button>
            )}
          </div>
        </section>
      )}

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        {error && (
          <div
            role="alert"
            className="rounded-[20px] border border-[#CE7772]/60 bg-[#CE7772]/15 px-4 py-3 text-sm font-medium text-[#F2F1EE]"
          >
            {error}
          </div>
        )}

        <div>
          <label htmlFor="ms-name" className="mb-2 block text-sm font-semibold text-[#F2F1EE]">
            Name
          </label>
          <input
            id="ms-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Content"
            className="min-h-[52px] w-full rounded-[20px] border border-[#6A6A74] bg-[#18181B] px-4 text-base text-[#F2F1EE] placeholder:text-[#9A9AA2]"
          />
        </div>

        <div>
          <label htmlFor="ms-desc" className="mb-2 block text-sm font-semibold text-[#F2F1EE]">
            Description (optional)
          </label>
          <input
            id="ms-desc"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Add detail"
            className="min-h-[52px] w-full rounded-[20px] border border-[#6A6A74] bg-[#18181B] px-4 text-base text-[#F2F1EE] placeholder:text-[#9A9AA2]"
          />
        </div>

        <div>
          <label htmlFor="ms-criteria" className="mb-2 block text-sm font-semibold text-[#F2F1EE]">
            Completion criteria (optional)
          </label>
          <input
            id="ms-criteria"
            type="text"
            value={criteria}
            onChange={(e) => setCriteria(e.target.value)}
            placeholder="All pages written"
            className="min-h-[52px] w-full rounded-[20px] border border-[#6A6A74] bg-[#18181B] px-4 text-base text-[#F2F1EE] placeholder:text-[#9A9AA2]"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="ms-start-date" className="mb-2 block text-sm font-semibold text-[#F2F1EE]">
              Start date (optional)
            </label>
            <input
              id="ms-start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="min-h-[52px] w-full rounded-[20px] border border-[#6A6A74] bg-[#18181B] px-4 text-sm text-[#F2F1EE]"
            />
          </div>
          <div>
            <label htmlFor="ms-date" className="mb-2 block text-sm font-semibold text-[#F2F1EE]">
              Target date (optional)
            </label>
            <input
              id="ms-date"
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="min-h-[52px] w-full rounded-[20px] border border-[#6A6A74] bg-[#18181B] px-4 text-sm text-[#F2F1EE]"
            />
          </div>
        </div>

        {mode === 'edit' && onReorder && totalCount > 1 && (
          <div className="flex items-center justify-between gap-4 py-2">
            <span className="font-display text-base text-[#F2F1EE] tabular-nums">
              Order: {orderIndex + 1} of {totalCount}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={orderIndex <= 0}
                onClick={() => onReorder('up')}
                className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] disabled:opacity-35"
              >
                Up
              </button>
              <button
                type="button"
                disabled={orderIndex >= totalCount - 1}
                onClick={() => onReorder('down')}
                className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] disabled:opacity-35"
              >
                Down
              </button>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[56px] w-full rounded-full bg-[#FA4A21] px-6 text-base font-bold text-[#111111] transition-opacity hover:opacity-95 disabled:opacity-50"
        >
          {submitting ? 'Saving…' : 'Save milestone'}
        </button>

        {mode === 'edit' && onDelete && (
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            className="min-h-[48px] w-full rounded-full bg-[#2A2A30] px-6 text-sm font-semibold text-[#E08E89] hover:bg-[#36363E]"
          >
            Remove milestone
          </button>
        )}
      </form>

      <ConfirmModal
        open={showDiscardConfirm}
        title="Discard changes?"
        message="You have unsaved milestone edits. Leave this form without saving?"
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
        title="Remove milestone?"
        message={`Remove "${milestone?.name ?? 'this milestone'}" from active views? Its tasks stay in the project, and its history remains in backups.`}
        confirmLabel="Remove milestone"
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
