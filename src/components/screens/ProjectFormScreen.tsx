import React, { useEffect, useRef, useState } from 'react';
import {
  AttentionRole,
  MAX_SECONDARY_PROJECTS,
  type PreviousMainOutcome,
  Priority,
  type Project,
  ProjectStatus,
} from '../../domain/types';
import {
  formatPriority,
  formatRoleShort,
  formatShortDate,
  formatStatus,
} from '../../utils/format';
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

const CREATE_STEPS = [
  { id: 1, title: 'Basics', subtitle: 'Name your project and define what success looks like.' },
  {
    id: 2,
    title: 'Focus & priority',
    subtitle: 'Choose priority, starting status, and Home focus role.',
  },
  {
    id: 3,
    title: 'Schedule & start',
    subtitle: 'Add optional dates and a first milestone, then create.',
  },
] as const;

type CreateStepId = 1 | 2 | 3;

const INPUT_CLASS =
  'min-h-[52px] w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] px-4 text-base text-[#F5F4F1] placeholder:text-[#A5A3AA] focus:border-[#42C5EB] focus:outline-none';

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
  const [step, setStep] = useState<CreateStepId>(1);
  const [name, setName] = useState(initialProject?.name ?? '');
  const [desiredOutcome, setDesiredOutcome] = useState(initialProject?.desired_outcome ?? '');
  const [description, setDescription] = useState(initialProject?.description ?? '');
  const [priority, setPriority] = useState<Priority>(initialProject?.priority ?? Priority.Medium);
  const [status, setStatus] = useState<ProjectStatus.Active | ProjectStatus.Planned>(
    ProjectStatus.Active
  );
  const [attentionRole, setAttentionRole] = useState<AttentionRole>(
    mode === 'create' ? presetRole : initialProject?.attention_role ?? AttentionRole.None
  );
  const [startDate, setStartDate] = useState(initialProject?.start_date ?? '');
  const [deadline, setDeadline] = useState(initialProject?.deadline ?? '');
  const [firstMilestone, setFirstMilestone] = useState('');

  const currentMain = allProjects.find((p) => p.attention_role === AttentionRole.Main) ?? null;
  const currentSecondaries = allProjects.filter(
    (p) => p.attention_role === AttentionRole.Secondary
  );
  const secondariesFull = currentSecondaries.length >= MAX_SECONDARY_PROJECTS;

  const [prevMainOutcomeKind, setPrevMainOutcomeKind] = useState<'none' | 'secondary' | 'pause'>(
    secondariesFull ? 'none' : 'secondary'
  );
  const [displaceId, setDisplaceId] = useState(currentSecondaries[0]?.id ?? '');

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const outcomeInputRef = useRef<HTMLInputElement | null>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const didMountRef = useRef(false);

  const isDirty =
    mode === 'create'
      ? Boolean(
          name.trim() ||
            desiredOutcome.trim() ||
            description.trim() ||
            firstMilestone.trim() ||
            startDate ||
            deadline
        )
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

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (mode === 'create') {
      stepHeadingRef.current?.focus();
    }
  }, [step, mode]);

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

  const validateBasics = (): boolean => {
    if (!name.trim()) {
      setError('Project name is required.');
      nameInputRef.current?.focus();
      return false;
    }
    if (!desiredOutcome.trim()) {
      setError('Desired outcome is required.');
      outcomeInputRef.current?.focus();
      return false;
    }
    return true;
  };

  const validateDates = (): boolean => {
    if (startDate && deadline && startDate > deadline) {
      setError('Start date cannot be after deadline.');
      return false;
    }
    return true;
  };

  const handleNextStep = () => {
    if (step === 1 && !validateBasics()) {
      return;
    }
    setError(null);
    setStep((prev) => (prev < 3 ? ((prev + 1) as CreateStepId) : prev));
  };

  const handlePrevStep = () => {
    setError(null);
    setStep((prev) => (prev > 1 ? ((prev - 1) as CreateStepId) : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (mode === 'create' && step < 3) {
      handleNextStep();
      return;
    }

    if (!validateBasics()) {
      if (mode === 'create') setStep(1);
      return;
    }
    if (!validateDates()) {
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

  const activeStepMeta = CREATE_STEPS[step - 1];
  const effectiveRole = status === ProjectStatus.Planned ? AttentionRole.None : attentionRole;

  const basicsFields = (
    <div className="space-y-5">
      <div>
        <label htmlFor="project-name" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
          Name
        </label>
        <input
          ref={nameInputRef}
          id="project-name"
          type="text"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
          placeholder="Portfolio website"
          className={INPUT_CLASS}
        />
      </div>

      <div>
        <label
          htmlFor="project-outcome"
          className="mb-2 block text-sm font-semibold text-[#F5F4F1]"
        >
          Desired outcome
        </label>
        <input
          ref={outcomeInputRef}
          id="project-outcome"
          type="text"
          value={desiredOutcome}
          onChange={(e) => {
            setDesiredOutcome(e.target.value);
            if (error) setError(null);
          }}
          placeholder="What does success look like?"
          className={INPUT_CLASS}
        />
      </div>

      <div>
        <label
          htmlFor="project-description"
          className="mb-2 block text-sm font-semibold text-[#F5F4F1]"
        >
          Description <span className="font-normal text-[#A5A3AA]">(optional)</span>
        </label>
        <input
          id="project-description"
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="A little context"
          className={INPUT_CLASS}
        />
      </div>
    </div>
  );

  const prioritySelector = (
    <div>
      <span className="mb-2 block text-sm font-semibold text-[#F5F4F1]">Priority</span>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {PRIORITIES.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPriority(p)}
            className={`min-h-[48px] rounded-full border px-4 text-sm font-semibold transition-colors ${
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
  );

  const datesInputs = (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor="project-start" className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
          Start date <span className="font-normal text-[#A5A3AA]">(optional)</span>
        </label>
        <input
          id="project-start"
          type="date"
          value={startDate}
          onChange={(e) => {
            setStartDate(e.target.value);
            if (error) setError(null);
          }}
          className="min-h-[52px] w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] px-4 text-sm text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
        />
      </div>
      <div>
        <label
          htmlFor="project-deadline"
          className="mb-2 block text-sm font-semibold text-[#F5F4F1]"
        >
          Deadline <span className="font-normal text-[#A5A3AA]">(optional)</span>
        </label>
        <input
          id="project-deadline"
          type="date"
          value={deadline}
          onChange={(e) => {
            setDeadline(e.target.value);
            if (error) setError(null);
          }}
          className="min-h-[52px] w-full rounded-[20px] border border-[#5E5E68] bg-[#111114] px-4 text-sm text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
        />
      </div>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-2xl px-5 pb-20 pt-6 sm:px-8 lg:max-w-3xl lg:px-10 lg:pb-14 lg:pt-10">
      <header className="mb-6 flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl tracking-tight text-[#F5F4F1]">
          {mode === 'create' ? 'New project' : 'Edit project'}
        </h1>
        <button
          type="button"
          onClick={handleCancelClick}
          className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] transition-colors hover:bg-[#34343C]"
        >
          Cancel
        </button>
      </header>

      {mode === 'create' && (
        <div className="mb-6" aria-label="Project setup progress">
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <p className="text-xs font-semibold text-[#A5A3AA] tabular-nums">
              Step {step} of {CREATE_STEPS.length} ·{' '}
              <span className="text-[#F5F4F1]">{activeStepMeta.title}</span>
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {CREATE_STEPS.map((item) => {
              const isActive = item.id === step;
              const isComplete = item.id < step;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'step' : undefined}
                  aria-label={`Step ${item.id}: ${item.title}`}
                  disabled={item.id > step && (!name.trim() || !desiredOutcome.trim())}
                  onClick={() => {
                    if (item.id > 1 && !validateBasics()) {
                      setStep(1);
                      return;
                    }
                    setError(null);
                    setStep(item.id);
                  }}
                  className="group py-1.5 text-left disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span
                    className={`block h-1.5 w-full rounded-full transition-colors ${
                      isActive
                        ? 'bg-[#FF4B1F] shadow-[0_0_10px_rgba(255,75,31,0.5)]'
                        : isComplete
                          ? 'bg-[#C1F000]'
                          : 'bg-[#34343C] group-hover:bg-[#464652]'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error && (
          <div
            role="alert"
            className="motion-fade-up rounded-[20px] border border-[#E07670]/50 bg-[#E07670]/14 px-4 py-3 text-sm font-medium text-[#F5F4F1]"
          >
            {error}
          </div>
        )}

        {mode === 'create' ? (
          <>
            <div key={`create-step-${step}`} className="motion-fade-up space-y-4">
              <section className="neon-surface rounded-[28px] p-5 sm:p-6">
                <div className="mb-5">
                  <h2
                    ref={stepHeadingRef}
                    tabIndex={-1}
                    className="font-display text-2xl tracking-tight text-[#F5F4F1] outline-none"
                  >
                    {activeStepMeta.title}
                  </h2>
                  <p className="mt-1 text-sm text-[#A5A3AA]">{activeStepMeta.subtitle}</p>
                </div>

                {step === 1 && basicsFields}

                {step === 2 && (
                  <div className="space-y-5">
                    {prioritySelector}

                    {/* Status selector */}
                    <div>
                      <span className="mb-2 block text-sm font-semibold text-[#F5F4F1]">Status</span>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => handleStatusChange(ProjectStatus.Active)}
                          className={`min-h-[48px] rounded-full border px-5 text-sm font-semibold transition-colors ${
                            status === ProjectStatus.Active
                              ? 'border-[#42C5EB]/60 bg-[#42C5EB] text-[#111114]'
                              : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
                          }`}
                        >
                          Active
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(ProjectStatus.Planned)}
                          className={`min-h-[48px] rounded-full border px-5 text-sm font-semibold transition-colors ${
                            status === ProjectStatus.Planned
                              ? 'border-white/20 bg-[#F5F4F1] text-[#111114]'
                              : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
                          }`}
                        >
                          Planned
                        </button>
                      </div>
                    </div>

                    {/* Attention role selector (Active projects only) */}
                    <div>
                      <span className="mb-2 block text-sm font-semibold text-[#F5F4F1]">
                        Attention role
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { id: AttentionRole.None, label: 'None', active: 'border-white/20 bg-[#F5F4F1] text-[#111114]' },
                            { id: AttentionRole.Main, label: 'Main', active: 'border-[#FF4B1F]/60 bg-[#FF4B1F] text-[#111114]' },
                            { id: AttentionRole.Secondary, label: 'Secondary', active: 'border-[#8957F5]/60 bg-[#8957F5] text-[#F5F4F1]' },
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
                              className={`min-h-[48px] rounded-full border px-3 text-sm font-semibold transition-colors disabled:opacity-35 ${
                                attentionRole === role.id
                                  ? role.active
                                  : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
                              }`}
                            >
                              {role.label}
                            </button>
                          );
                        })}
                      </div>
                      {status === ProjectStatus.Planned && (
                        <p className="mt-2 text-xs text-[#A5A3AA]">
                          Planned projects stay out of Home slots until you activate them.
                        </p>
                      )}
                    </div>

                    {/* Inline role conflict confirmation */}
                    {attentionRole === AttentionRole.Main && currentMain && (
                      <div className="space-y-3 rounded-[20px] border border-[#D5A76C]/30 bg-[#111114] p-4">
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
                              className={`min-h-[42px] rounded-full border px-4 text-xs font-semibold ${
                                prevMainOutcomeKind === opt.id
                                  ? 'border-white/20 bg-[#F5F4F1] text-[#111114]'
                                  : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        {prevMainOutcomeKind === 'secondary' && secondariesFull && (
                          <div className="space-y-2 pt-1">
                            <p className="text-xs text-[#A5A3AA]">
                              Both Secondary slots are full. Pick which one steps down:
                            </p>
                            <select
                              aria-label="Secondary project to replace"
                              value={displaceId}
                              onChange={(e) => setDisplaceId(e.target.value)}
                              className="min-h-[44px] w-full rounded-[16px] border border-[#5E5E68] bg-[#1B1B20] px-3 text-sm text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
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
                      <div className="space-y-2 rounded-[20px] border border-[#D5A76C]/30 bg-[#111114] p-4">
                        <p className="text-sm text-[#D5A76C]">
                          Both Secondary slots are full. Choose which project steps down to no role:
                        </p>
                        <select
                          aria-label="Secondary project to replace"
                          value={displaceId}
                          onChange={(e) => setDisplaceId(e.target.value)}
                          className="min-h-[44px] w-full rounded-[16px] border border-[#5E5E68] bg-[#1B1B20] px-3 text-sm text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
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

                {step === 3 && (
                  <div className="space-y-5">
                    {datesInputs}

                    <div>
                      <label
                        htmlFor="project-first-milestone"
                        className="mb-2 block text-sm font-semibold text-[#F5F4F1]"
                      >
                        First milestone <span className="font-normal text-[#A5A3AA]">(optional)</span>
                      </label>
                      <input
                        id="project-first-milestone"
                        type="text"
                        value={firstMilestone}
                        onChange={(e) => setFirstMilestone(e.target.value)}
                        placeholder="Name a milestone"
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>
                )}
              </section>

              {step === 3 && (
                <section
                  aria-label="Review project summary"
                  className={`${
                    effectiveRole === AttentionRole.Main
                      ? 'neon-glow-orange'
                      : effectiveRole === AttentionRole.Secondary
                        ? 'neon-glow-violet'
                        : 'neon-glow-cyan'
                  } rounded-[28px] p-5 sm:p-6`}
                >
                  <p className="text-xs font-bold uppercase tracking-wider text-[#A5A3AA]">Review</p>
                  <h3 className="mt-1 break-words font-display text-xl text-[#F5F4F1]">
                    {name.trim() || 'Untitled project'}
                  </h3>
                  <p className="mt-1 break-words text-sm text-[#D8D7DC]">{desiredOutcome.trim()}</p>
                  <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-[#A5A3AA]">Priority</dt>
                      <dd className="mt-0.5 font-medium text-[#F5F4F1]">
                        {formatPriority(priority)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[#A5A3AA]">Status</dt>
                      <dd className="mt-0.5 font-medium text-[#F5F4F1]">{formatStatus(status)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[#A5A3AA]">Role</dt>
                      <dd className="mt-0.5 font-medium text-[#F5F4F1]">
                        {formatRoleShort(effectiveRole)}
                      </dd>
                    </div>
                    {(startDate || deadline) && (
                      <div className="col-span-2 sm:col-span-3">
                        <dt className="text-xs text-[#A5A3AA]">Dates</dt>
                        <dd className="mt-0.5 font-medium text-[#F5F4F1] tabular-nums">
                          {startDate && deadline
                            ? `${formatShortDate(startDate)} – ${formatShortDate(deadline)}`
                            : startDate
                              ? `Starts ${formatShortDate(startDate)}`
                              : `Deadline ${formatShortDate(deadline)}`}
                        </dd>
                      </div>
                    )}
                    {firstMilestone.trim() && (
                      <div className="col-span-2 sm:col-span-3">
                        <dt className="text-xs text-[#A5A3AA]">First milestone</dt>
                        <dd className="mt-0.5 break-words font-medium text-[#C1F000]">
                          {firstMilestone.trim()}
                        </dd>
                      </div>
                    )}
                  </dl>
                </section>
              )}
            </div>

            {/* Step navigation actions */}
            <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row">
              {step > 1 && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handlePrevStep}
                  className="min-h-[54px] rounded-full border border-white/[0.08] bg-[#24242B] px-7 text-base font-semibold text-[#F5F4F1] transition-colors hover:bg-[#34343C] disabled:opacity-50 sm:min-w-[140px]"
                >
                  Back
                </button>
              )}
              {step < 3 ? (
                <button
                  key="project-step-next"
                  type="button"
                  onClick={handleNextStep}
                  className="min-h-[54px] flex-1 rounded-full bg-[#FF4B1F] px-6 text-base font-bold text-[#111114] shadow-[0_12px_28px_rgba(255,75,31,0.28)] transition-all hover:bg-[#FF633B]"
                >
                  Next
                </button>
              ) : (
                <button
                  key="project-step-submit"
                  type="submit"
                  disabled={submitting}
                  className="min-h-[54px] flex-1 rounded-full bg-[#FF4B1F] px-6 text-base font-bold text-[#111114] shadow-[0_12px_28px_rgba(255,75,31,0.28)] transition-all hover:bg-[#FF633B] disabled:opacity-50"
                >
                  {submitting ? 'Creating…' : 'Create project'}
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <section className="neon-surface rounded-[28px] p-5 sm:p-6">
              <h2 className="mb-4 font-display text-lg text-[#F5F4F1]">Basics</h2>
              {basicsFields}
            </section>

            <section className="neon-surface space-y-5 rounded-[28px] p-5 sm:p-6">
              <h2 className="font-display text-lg text-[#F5F4F1]">Priority &amp; dates</h2>
              {prioritySelector}
              {datesInputs}
            </section>

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 min-h-[56px] w-full rounded-full bg-[#FF4B1F] px-6 text-base font-bold text-[#111114] shadow-[0_12px_28px_rgba(255,75,31,0.28)] transition-all hover:bg-[#FF633B] disabled:opacity-50"
            >
              {submitting ? 'Saving…' : 'Save changes'}
            </button>
          </>
        )}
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
