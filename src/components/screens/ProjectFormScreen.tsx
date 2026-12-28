import React, { useEffect, useState } from 'react';
import {
  AttentionRole,
  MAX_SECONDARY_PROJECTS,
  type PreviousMainOutcome,
  Priority,
  type Project,
  ProjectStatus,
} from '../../domain/types';
import { formatPriority } from '../../utils/format';
import { ConfirmModal } from '../ui/ConfirmModal';

interface ProjectFormScreenProps {
  mode: 'create' | 'edit';
  initialProject?: Project | null;
  presetRole?: AttentionRole;
  allProjects: Project[];
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSubmitCreate: (data: {
    name: string;
    desired_outcome: string;
    description: string | null;
    priority: Priority;
    status: ProjectStatus.Active | ProjectStatus.Planned;
    attention_role: AttentionRole;
    start_date: string | null;
    deadline: string | null;
    first_milestone_name: string | null;
    previousMainOutcome?: PreviousMainOutcome;
    displaceSecondaryId?: string;
  }) => Promise<boolean>;
  onSubmitEdit: (data: {
    name: string;
    desired_outcome: string;
    description: string | null;
    priority: Priority;
    start_date: string | null;
    deadline: string | null;
  }) => Promise<boolean>;
}

const PRIORITIES = [Priority.Critical, Priority.High, Priority.Medium, Priority.Low];

export const ProjectFormScreen: React.FC<ProjectFormScreenProps> = ({
  mode,
  initialProject,
  presetRole = AttentionRole.None,
  allProjects,
  onCancel,
  onDirtyChange,
  onSubmitCreate,
  onSubmitEdit,
}) => {
  const [name, setName] = useState(initialProject?.name ?? '');
  const [desiredOutcome, setDesiredOutcome] = useState(initialProject?.desired_outcome ?? '');
  const [description, setDescription] = useState(initialProject?.description ?? '');
  const [priority, setPriority] = useState<Priority>(initialProject?.priority ?? Priority.Medium);
  const [status, setStatus] = useState<ProjectStatus.Active | ProjectStatus.Planned>(
    presetRole !== AttentionRole.None ? ProjectStatus.Active : ProjectStatus.Active
  );
  const [attentionRole, setAttentionRole] = useState<AttentionRole>(
    mode === 'create' ? presetRole : initialProject?.attention_role ?? AttentionRole.None
  );
  const [startDate, setStartDate] = useState(initialProject?.start_date ?? '');
  const [deadline, setDeadline] = useState(initialProject?.deadline ?? '');
  const [firstMilestone, setFirstMilestone] = useState('');

  // Conflict resolution inside creation when user picks Main or Secondary
  const currentMain = allProjects.find((p) => p.attention_role === AttentionRole.Main) ?? null;
  const currentSecondaries = allProjects.filter((p) => p.attention_role === AttentionRole.Secondary);
  const secondariesFull = currentSecondaries.length >= MAX_SECONDARY_PROJECTS;

  const [prevMainOutcomeKind, setPrevMainOutcomeKind] = useState<'none' | 'secondary' | 'pause'>(
    secondariesFull ? 'none' : 'secondary'
  );
  const [displaceId, setDisplaceId] = useState(currentSecondaries[0]?.id ?? '');

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const isDirty =
    mode === 'create'
      ? Boolean(name.trim() || desiredOutcome.trim() || description.trim() || firstMilestone.trim() || startDate || deadline)
      : name !== (initialProject?.name ?? '') ||
        desiredOutcome !== (initialProject?.desired_outcome ?? '') ||
        description !== (initialProject?.description ?? '') ||
        priority !== (initialProject?.priority ?? Priority.Medium) ||
        startDate !== (initialProject?.start_date ?? '') ||
        deadline !== (initialProject?.deadline ?? '');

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

  const handleStatusChange = (nextStatus: ProjectStatus.Active | ProjectStatus.Planned) => {
    setStatus(nextStatus);
    if (nextStatus === ProjectStatus.Planned) {
      setAttentionRole(AttentionRole.None);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Project name is required.');
      return;
    }
    if (!desiredOutcome.trim()) {
      setError('Desired outcome is required.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      let ok = false;
      if (mode === 'create') {
        ok = await onSubmitCreate({
          name: name.trim(),
          desired_outcome: desiredOutcome.trim(),
          description: description.trim() || null,
          priority,
          status,
          attention_role: status === ProjectStatus.Planned ? AttentionRole.None : attentionRole,
          start_date: startDate || null,
          deadline: deadline || null,
          first_milestone_name: firstMilestone.trim() || null,
          previousMainOutcome:
            attentionRole === AttentionRole.Main && currentMain
              ? {
                  kind: prevMainOutcomeKind,
                  displaceSecondaryId:
                    prevMainOutcomeKind === 'secondary' && secondariesFull
                      ? displaceId
                      : undefined,
                }
              : undefined,
          displaceSecondaryId:
            attentionRole === AttentionRole.Secondary && secondariesFull ? displaceId : undefined,
        });
      } else {
        ok = await onSubmitEdit({
          name: name.trim(),
          desired_outcome: desiredOutcome.trim(),
          description: description.trim() || null,
          priority,
          start_date: startDate || null,
          deadline: deadline || null,
        });
      }
      if (ok) {
        onDirtyChange?.(false);
      } else {
        setError('Could not save locally. Your edits are still here — please retry.');
        setSubmitting(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save project.');
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-16 pt-5 sm:px-6 lg:max-w-3xl lg:px-8 lg:pt-8">
      <header className="mb-6 flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl tracking-tight text-[#F2F1EE]">
          {mode === 'create' ? 'New project' : 'Edit project'}
        </h1>
        <button
          type="button"
          onClick={handleCancelClick}
          className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E]"
        >
          Cancel
        </button>
      </header>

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
          <label htmlFor="project-name" className="mb-2 block text-sm font-semibold text-[#F2F1EE]">
            Name
          </label>
          <input
            id="project-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Portfolio website"
            className="min-h-[52px] w-full rounded-[20px] border border-[#6A6A74] bg-[#18181B] px-4 text-base text-[#F2F1EE] placeholder:text-[#9A9AA2]"
          />
        </div>

        <div>
          <label
            htmlFor="project-outcome"
            className="mb-2 block text-sm font-semibold text-[#F2F1EE]"
          >
            Desired outcome (required)
          </label>
          <input
            id="project-outcome"
            type="text"
            value={desiredOutcome}
            onChange={(e) => setDesiredOutcome(e.target.value)}
            placeholder="What does success look like?"
            className="min-h-[52px] w-full rounded-[20px] border border-[#6A6A74] bg-[#18181B] px-4 text-base text-[#F2F1EE] placeholder:text-[#9A9AA2]"
          />
        </div>

        <div>
          <label
            htmlFor="project-description"
            className="mb-2 block text-sm font-semibold text-[#F2F1EE]"
          >
            Description (optional)
          </label>
          <input
            id="project-description"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="A little context"
            className="min-h-[52px] w-full rounded-[20px] border border-[#6A6A74] bg-[#18181B] px-4 text-base text-[#F2F1EE] placeholder:text-[#9A9AA2]"
          />
        </div>

        {/* Priority selector */}
        <div>
          <span className="mb-2 block text-sm font-semibold text-[#F2F1EE]">Priority</span>
          <div className="flex flex-wrap gap-2">
            {PRIORITIES.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPriority(p)}
                className={`min-h-[48px] flex-1 rounded-full px-4 text-sm font-semibold transition-colors sm:flex-none sm:px-6 ${
                  priority === p
                    ? 'bg-[#F2F1EE] text-[#111111]'
                    : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#36363E]'
                }`}
              >
                {formatPriority(p)}
              </button>
            ))}
          </div>
        </div>

        {mode === 'create' && (
          <>
            {/* Status selector */}
            <div>
              <span className="mb-2 block text-sm font-semibold text-[#F2F1EE]">Status</span>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleStatusChange(ProjectStatus.Active)}
                  className={`min-h-[48px] rounded-full px-5 text-sm font-semibold transition-colors ${
                    status === ProjectStatus.Active
                      ? 'bg-[#F2F1EE] text-[#111111]'
                      : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#36363E]'
                  }`}
                >
                  Active
                </button>
                <button
                  type="button"
                  onClick={() => handleStatusChange(ProjectStatus.Planned)}
                  className={`min-h-[48px] rounded-full px-5 text-sm font-semibold transition-colors ${
                    status === ProjectStatus.Planned
                      ? 'bg-[#F2F1EE] text-[#111111]'
                      : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#36363E]'
                  }`}
                >
                  Planned
                </button>
              </div>
            </div>

            {/* Attention role selector (Active projects only) */}
            <div>
              <span className="mb-2 block text-sm font-semibold text-[#F2F1EE]">
                Attention role
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: AttentionRole.None, label: 'None' },
                    { id: AttentionRole.Main, label: 'Main' },
                    { id: AttentionRole.Secondary, label: 'Secondary' },
                  ] as const
                ).map((role) => {
                  const disabled =
                    status === ProjectStatus.Planned && role.id !== AttentionRole.None;
                  return (
                    <button
                      key={role.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => setAttentionRole(role.id)}
                      className={`min-h-[48px] rounded-full px-3 text-sm font-semibold transition-colors disabled:opacity-35 ${
                        attentionRole === role.id
                          ? 'bg-[#F2F1EE] text-[#111111]'
                          : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#36363E]'
                      }`}
                    >
                      {role.label}
                    </button>
                  );
                })}
              </div>
              {status === ProjectStatus.Planned && (
                <p className="mt-2 text-xs text-[#9A9AA2]">
                  Planned projects stay out of Home slots until you activate them.
                </p>
              )}
            </div>

            {/* Inline role conflict confirmation */}
            {attentionRole === AttentionRole.Main && currentMain && (
              <div className="space-y-3 rounded-[24px] bg-[#1D1D21] p-4">
                <p className="text-sm text-[#D5A76C]">
                  “{currentMain.name}” is currently Main. Choose what happens to it:
                </p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'secondary', label: 'Move to Secondary' },
                      { id: 'none', label: 'Keep Active (no role)' },
                      { id: 'pause', label: 'Pause it' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPrevMainOutcomeKind(opt.id)}
                      className={`min-h-[42px] rounded-full px-4 text-xs font-semibold ${
                        prevMainOutcomeKind === opt.id
                          ? 'bg-[#F2F1EE] text-[#111111]'
                          : 'bg-[#2A2A30] text-[#F2F1EE]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {prevMainOutcomeKind === 'secondary' && secondariesFull && (
                  <div className="space-y-2 pt-1">
                    <p className="text-xs text-[#9A9AA2]">
                      Both Secondary slots are full. Pick which one steps down:
                    </p>
                    <select
                      aria-label="Secondary project to replace"
                      value={displaceId}
                      onChange={(e) => setDisplaceId(e.target.value)}
                      className="min-h-[44px] w-full rounded-[16px] border border-[#6A6A74] bg-[#18181B] px-3 text-sm text-[#F2F1EE]"
                    >
                      {currentSecondaries.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            {attentionRole === AttentionRole.Secondary && secondariesFull && (
              <div className="space-y-2 rounded-[24px] bg-[#1D1D21] p-4">
                <p className="text-sm text-[#D5A76C]">
                  Both Secondary slots are full. Choose which project steps down to no role:
                </p>
                <select
                  aria-label="Secondary project to replace"
                  value={displaceId}
                  onChange={(e) => setDisplaceId(e.target.value)}
                  className="min-h-[44px] w-full rounded-[16px] border border-[#6A6A74] bg-[#18181B] px-3 text-sm text-[#F2F1EE]"
                >
                  {currentSecondaries.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="project-start"
              className="mb-2 block text-sm font-semibold text-[#F2F1EE]"
            >
              Start date (optional)
            </label>
            <input
              id="project-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="min-h-[52px] w-full rounded-[20px] border border-[#6A6A74] bg-[#18181B] px-4 text-sm text-[#F2F1EE]"
            />
          </div>
          <div>
            <label
              htmlFor="project-deadline"
              className="mb-2 block text-sm font-semibold text-[#F2F1EE]"
            >
              Deadline (optional)
            </label>
            <input
              id="project-deadline"
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="min-h-[52px] w-full rounded-[20px] border border-[#6A6A74] bg-[#18181B] px-4 text-sm text-[#F2F1EE]"
            />
          </div>
        </div>

        {mode === 'create' && (
          <div>
            <label
              htmlFor="project-first-milestone"
              className="mb-2 block text-sm font-semibold text-[#F2F1EE]"
            >
              First milestone (optional)
            </label>
            <input
              id="project-first-milestone"
              type="text"
              value={firstMilestone}
              onChange={(e) => setFirstMilestone(e.target.value)}
              placeholder="Name a milestone"
              className="min-h-[52px] w-full rounded-[20px] border border-[#6A6A74] bg-[#18181B] px-4 text-base text-[#F2F1EE] placeholder:text-[#9A9AA2]"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="mt-2 min-h-[56px] w-full rounded-full bg-[#FA4A21] px-6 text-base font-bold text-[#111111] transition-opacity hover:opacity-95 disabled:opacity-50"
        >
          {submitting ? 'Saving…' : mode === 'create' ? 'Create project' : 'Save changes'}
        </button>
      </form>

      <ConfirmModal
        open={showDiscardConfirm}
        title="Discard changes?"
        message="You have unsaved project edits. Leave this form without saving?"
        confirmLabel="Discard"
        destructive
        onCancel={() => setShowDiscardConfirm(false)}
        onConfirm={() => {
          setShowDiscardConfirm(false);
          onDirtyChange?.(false);
          onCancel();
        }}
      />
    </div>
  );
};
