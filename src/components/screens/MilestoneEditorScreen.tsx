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

const INPUT_CLASS =
  'min-h-[52px] w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] px-4 text-base text-[#F5F4F1] placeholder:text-[#A5A3AA] focus:border-[#42C5EB] focus:outline-none';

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
        <h1 className="font-display text-3xl tracking-tight text-[#F5F4F1]">
          {mode === 'create' ? 'New milestone' : 'Edit milestone'}
        </h1>
        <button
          type="button"
          onClick={handleCancelClick}
          className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
        >
          Cancel
        </button>
      </header>

      {mode === 'edit' && milestone && mp && (
        <section className={`${isCompleted ? 'neon-glow-lime-strong' : 'neon-glow-lime'} mb-6 rounded-[28px] p-5 sm:p-6`}>
          <div className="flex items-center justify-between gap-4">
            <span className={`font-display text-lg ${isCompleted ? 'text-[#C1F000]' : 'text-[#F5F4F1]'}`}>
              {formatMilestoneStatus(milestone.status)}
            </span>
            <span className="font-display text-2xl text-[#F5F4F1] tabular-nums">
              {mp.label}
            </span>
          </div>
          <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[#34343C]">
            {mp.displayPercent !== null && mp.displayPercent > 0 && (
              <div
                className={`progress-fill h-full rounded-full ${isCompleted ? 'bg-[#C1F000]' : 'bg-[#42C5EB]'}`}
                style={{ width: `${Math.max(3, Math.min(100, mp.displayPercent))}%` }}
              />
            )}
          </div>
          <p className="mt-3 text-sm text-[#A5A3AA]">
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
                className="min-h-[44px] rounded-full bg-[#C1F000] px-5 text-sm font-bold text-[#111114] transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:bg-[#24242B] disabled:text-[#A5A3AA]"
              >
                Mark completed
              </button>
            )}
            {isCompleted && onReopen && (
              <button
                type="button"
                onClick={onReopen}
                className="min-h-[44px] rounded-full bg-[#F5F4F1] px-5 text-sm font-bold text-[#111114]"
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
            className="rounded-[20px] border border-[#E07670]/50 bg-[#E07670]/14 px-4 py-3 text-sm font-medium text-[#F5F4F1]"
          >
            {error}
          </div>
        )}

        <section className="neon-surface space-y-5 rounded-[28px] p-5 sm:p-6">
          <div>
            <label htmlFor="ms-name" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
              Name
            </label>
            <input
              id="ms-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Content"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor="ms-desc" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
              Description <span className="font-normal text-[#A5A3AA]">(optional)</span>
            </label>
            <input
              id="ms-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add detail"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor="ms-criteria" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
              Completion criteria <span className="font-normal text-[#A5A3AA]">(optional)</span>
            </label>
            <input
              id="ms-criteria"
              type="text"
              value={criteria}
              onChange={(e) => setCriteria(e.target.value)}
              placeholder="All pages written"
              className={INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ms-start-date" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
                Start date <span className="font-normal text-[#A5A3AA]">(optional)</span>
              </label>
              <input
                id="ms-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="min-h-[52px] w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] px-4 text-sm text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="ms-date" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
                Target date <span className="font-normal text-[#A5A3AA]">(optional)</span>
              </label>
              <input
                id="ms-date"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="min-h-[52px] w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] px-4 text-sm text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
              />
            </div>
          </div>
        </section>

        {mode === 'edit' && onReorder && totalCount > 1 && (
          <div className="neon-surface flex items-center justify-between gap-4 rounded-[24px] p-4 sm:px-5">
            <span className="font-display text-base text-[#F5F4F1] tabular-nums">
              Order: {orderIndex + 1} of {totalCount}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={orderIndex <= 0}
                onClick={() => onReorder('up')}
                className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C] disabled:opacity-35"
              >
                Up
              </button>
              <button
                type="button"
                disabled={orderIndex >= totalCount - 1}
                onClick={() => onReorder('down')}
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
          {submitting ? 'Saving…' : 'Save milestone'}
        </button>

        {mode === 'edit' && onDelete && (
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            className="min-h-[48px] w-full rounded-full border border-[#E07670]/25 bg-[#24242B] px-6 text-sm font-semibold text-[#E07670] hover:bg-[#34343C]"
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
