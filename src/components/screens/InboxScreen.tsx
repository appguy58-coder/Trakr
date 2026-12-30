import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  type InboxItem,
  InboxItemType,
  InboxProcessingStatus,
  type Milestone,
  type Project,
  type Task,
} from '../../domain/types';
import { isProjectEligibleForNewWork } from '../../domain/rules';
import {
  formatDateTime,
  formatInboxType,
  formatRelativeDate,
  toDatetimeLocalValue,
} from '../../utils/format';
import { Modal } from '../ui/Modal';
import { ConfirmModal } from '../ui/ConfirmModal';

interface InboxScreenProps {
  items: InboxItem[];
  projects: Project[];
  milestones: Milestone[];
  tasks: Task[];
  highlightedReminderId?: string | null;
  onClearHighlight?: () => void;
  onBack: () => void;
  onOpenCapture: () => void;
  onOpenProject: (projectId: string) => void;
  onOpenTask: (projectId: string, taskId: string) => void;
  onConvertToTask: (
    itemId: string,
    opts: { project_id: string; milestone_id?: string | null; scheduled_at?: string | null }
  ) => Promise<boolean>;
  onConvertToProject: (
    itemId: string,
    opts: { name: string; desired_outcome: string }
  ) => Promise<boolean>;
  onUpdateReminder: (itemId: string, remindAt: number | null) => Promise<boolean>;
  onArchiveItem: (itemId: string) => Promise<boolean>;
  onDeleteItem: (itemId: string) => Promise<boolean>;
}

type InboxFilter = 'all' | 'idea' | 'task' | 'proposal' | 'reminder';

export const InboxScreen: React.FC<InboxScreenProps> = ({
  items,
  projects,
  milestones,
  tasks,
  highlightedReminderId = null,
  onClearHighlight,
  onBack,
  onOpenCapture,
  onOpenProject,
  onOpenTask,
  onConvertToTask,
  onConvertToProject,
  onUpdateReminder,
  onArchiveItem,
  onDeleteItem,
}) => {
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [showProcessed, setShowProcessed] = useState(false);
  const [missingReminderNotice, setMissingReminderNotice] = useState(false);
  const [missingEntityNotice, setMissingEntityNotice] = useState<string | null>(null);
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());

  const [taskModalItem, setTaskModalItem] = useState<InboxItem | null>(null);
  const [targetProjectId, setTargetProjectId] = useState('');
  const [targetMilestoneId, setTargetMilestoneId] = useState('');
  const [targetSchedule, setTargetSchedule] = useState('');

  const [projectModalItem, setProjectModalItem] = useState<InboxItem | null>(null);
  const [proposalName, setProposalName] = useState('');
  const [proposalOutcome, setProposalOutcome] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  const [scheduleModalItem, setScheduleModalItem] = useState<InboxItem | null>(null);
  const [reminderDraft, setReminderDraft] = useState('');
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  const [moreItem, setMoreItem] = useState<InboxItem | null>(null);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<InboxItem | null>(null);

  const nowMs = Date.now();
  const eligibleProjects = projects.filter(isProjectEligibleForNewWork);

  const liveItems = useMemo(
    () => items.filter((i) => i.deleted_at === null),
    [items]
  );

  useEffect(() => {
    if (!highlightedReminderId) {
      setMissingReminderNotice(false);
      return;
    }
    const target = liveItems.find((i) => i.id === highlightedReminderId);
    if (!target) {
      setMissingReminderNotice(true);
      return;
    }
    setMissingReminderNotice(false);
    setFilter('all');
    setShowProcessed(target.processing_status !== InboxProcessingStatus.Unprocessed);
  }, [highlightedReminderId, liveItems]);

  useEffect(() => {
    if (!highlightedReminderId || missingReminderNotice) return;
    const node = cardRefs.current.get(highlightedReminderId);
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedReminderId, missingReminderNotice, filter, showProcessed]);

  const unprocessedCount = liveItems.filter(
    (i) => i.processing_status === InboxProcessingStatus.Unprocessed
  ).length;

  const filtered = useMemo(() => {
    return liveItems
      .filter((i) =>
        showProcessed
          ? i.processing_status !== InboxProcessingStatus.Unprocessed
          : i.processing_status === InboxProcessingStatus.Unprocessed
      )
      .filter((i) => (filter === 'all' ? true : i.type === filter))
      .sort((a, b) => b.created_at - a.created_at);
  }, [filter, liveItems, showProcessed]);

  const openConvertToTask = (item: InboxItem) => {
    setModalError(null);
    const preferredEligible =
      item.project_id && eligibleProjects.some((p) => p.id === item.project_id)
        ? item.project_id
        : eligibleProjects[0]?.id ?? '';
    setTargetProjectId(preferredEligible);
    setTargetMilestoneId('');
    setTargetSchedule('');
    setTaskModalItem(item);
  };

  const openConvertToProject = (item: InboxItem) => {
    setModalError(null);
    setProposalName(item.content);
    setProposalOutcome('');
    setProjectModalItem(item);
  };

  const openScheduleModal = (item: InboxItem) => {
    setScheduleError(null);
    setReminderDraft(toDatetimeLocalValue(item.remind_at));
    setScheduleModalItem(item);
  };

  const openConvertedResult = (item: InboxItem) => {
    setMissingEntityNotice(null);
    if (item.converted_entity_type === 'project' && item.converted_entity_id) {
      const convertedProj = projects.find((p) => p.id === item.converted_entity_id);
      if (convertedProj) {
        onOpenProject(convertedProj.id);
      } else {
        setMissingEntityNotice('That converted project is no longer available.');
      }
    } else if (item.converted_entity_type === 'task' && item.converted_entity_id) {
      const convertedTask = tasks.find((t) => t.id === item.converted_entity_id && t.deleted_at === null);
      if (convertedTask) {
        onOpenTask(convertedTask.project_id, convertedTask.id);
      } else {
        setMissingEntityNotice('That converted task was deleted.');
      }
    }
  };

  const getTypeAccent = (type: InboxItemType, isOverdue: boolean) => {
    if (isOverdue) return { text: 'text-[#D5A76C]', dot: 'bg-[#D5A76C]', glow: 'neon-glow-orange' };
    switch (type) {
      case InboxItemType.Task:
        return { text: 'text-[#42C5EB]', dot: 'bg-[#42C5EB]', glow: 'neon-surface hover:border-[#42C5EB]/25' };
      case InboxItemType.Proposal:
        return { text: 'text-[#C3ADFF]', dot: 'bg-[#8957F5]', glow: 'neon-surface hover:border-[#8957F5]/30' };
      case InboxItemType.Reminder:
        return { text: 'text-[#C1F000]', dot: 'bg-[#C1F000]', glow: 'neon-surface hover:border-[#C1F000]/25' };
      case InboxItemType.Idea:
      default:
        return { text: 'text-[#FF6B42]', dot: 'bg-[#FF4B1F]', glow: 'neon-surface hover:border-[#FF4B1F]/25' };
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-5 pb-28 pt-6 sm:px-8 lg:max-w-4xl lg:px-10 lg:pb-14 lg:pt-10">
      <header className="mb-5 flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <h1 className="font-display text-3xl tracking-tight text-[#F5F4F1]">Inbox</h1>
          {unprocessedCount > 0 && (
            <span className="font-display text-xl text-[#C1F000] tabular-nums">{unprocessedCount}</span>
          )}
        </div>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
        >
          Back
        </button>
      </header>

      {/* Filter pills covering every Inbox type */}
      <div
        className="no-scrollbar -mx-5 mb-4 flex flex-nowrap gap-2 overflow-x-auto px-5 sm:mx-0 sm:px-0"
        role="tablist"
        aria-label="Filter inbox items"
      >
        {(
          [
            { id: 'all', label: `All ${unprocessedCount}` },
            { id: 'idea', label: 'Ideas' },
            { id: 'task', label: 'Tasks' },
            { id: 'proposal', label: 'Proposals' },
            { id: 'reminder', label: 'Reminders' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={filter === tab.id}
            onClick={() => setFilter(tab.id)}
            className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-5 text-sm font-semibold transition-colors ${
              filter === tab.id
                ? 'border-white/20 bg-[#F5F4F1] text-[#111114]'
                : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="mb-5 flex items-center justify-between text-xs text-[#A5A3AA]">
        <button
          type="button"
          onClick={() => setShowProcessed((v) => !v)}
          className="min-h-[44px] px-1 font-semibold text-[#42C5EB] hover:underline"
        >
          {showProcessed ? 'Show unprocessed' : 'Show converted & archived'}
        </button>
        <button
          type="button"
          onClick={onOpenCapture}
          className="min-h-[44px] px-1 font-semibold text-[#FF6B42] hover:underline"
        >
          + Quick capture
        </button>
      </div>

      {missingReminderNotice && (
        <div
          role="status"
          className="neon-surface mb-4 flex items-center justify-between gap-3 rounded-[20px] px-4 py-3 text-sm text-[#D5A76C]"
        >
          <span>That reminder is no longer in your Inbox.</span>
          {onClearHighlight && (
            <button
              type="button"
              onClick={() => {
                setMissingReminderNotice(false);
                onClearHighlight();
              }}
              className="min-h-[44px] shrink-0 rounded-full bg-[#24242B] px-4 text-xs font-semibold text-[#F5F4F1]"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {missingEntityNotice && (
        <div
          role="status"
          className="neon-surface mb-4 flex items-center justify-between gap-3 rounded-[20px] px-4 py-3 text-sm text-[#D5A76C]"
        >
          <span>{missingEntityNotice}</span>
          <button
            type="button"
            onClick={() => setMissingEntityNotice(null)}
            className="min-h-[44px] shrink-0 rounded-full bg-[#24242B] px-4 text-xs font-semibold text-[#F5F4F1]"
          >
            Dismiss
          </button>
        </div>
      )}

      {filtered.length === 0 ? (
        <div
          key={`empty-${filter}-${String(showProcessed)}`}
          className="motion-fade-up neon-glow-cyan rounded-[28px] p-6 text-center sm:p-8"
        >
          <p className="font-display text-lg text-[#F5F4F1]">
            {showProcessed ? 'Nothing converted yet' : 'Your Inbox is clear'}
          </p>
          <p className="mx-auto mt-1.5 max-w-xs text-sm text-[#A5A3AA]">
            {showProcessed
              ? 'Converted captures show up here.'
              : 'Quick ideas, tasks, and reminders land here.'}
          </p>
          {!showProcessed && (
            <button
              type="button"
              onClick={onOpenCapture}
              className="mt-5 min-h-[48px] rounded-full bg-[#FF4B1F] px-6 text-sm font-bold text-[#111114] shadow-[0_10px_24px_rgba(255,75,31,0.28)] hover:bg-[#FF633B]"
            >
              Capture something
            </button>
          )}
        </div>
      ) : (
        <div key={`list-${filter}-${String(showProcessed)}`} className="motion-fade-up space-y-3.5">
          {filtered.map((item) => {
            const isOverdue =
              item.type === InboxItemType.Reminder &&
              item.remind_at !== null &&
              item.remind_at < nowMs &&
              item.processing_status === InboxProcessingStatus.Unprocessed;
            const isConverted = item.processing_status === InboxProcessingStatus.Converted;
            const typeAccent = getTypeAccent(item.type, isOverdue);

            const typeHeading = isOverdue
              ? 'Reminder · Overdue'
              : `${formatInboxType(item.type)}${
                  isConverted
                    ? ` · ${item.converted_entity_type}`
                    : item.processing_status === InboxProcessingStatus.Archived
                      ? ' · Archived'
                      : ''
                }`;

            const isHighlighted = highlightedReminderId === item.id;
            return (
              <article
                key={item.id}
                ref={(el) => {
                  if (el) cardRefs.current.set(item.id, el);
                  else cardRefs.current.delete(item.id);
                }}
                className={`${typeAccent.glow} rounded-[28px] p-5 transition-colors sm:p-6 ${
                  isHighlighted ? '!border-[#42C5EB] ring-2 ring-[#42C5EB]/40' : ''
                }`}
              >
                <p className={`flex items-center gap-1.5 text-xs font-semibold ${typeAccent.text}`}>
                  <span className={`h-2 w-2 rounded-full ${typeAccent.dot}`} aria-hidden="true" />
                  <span>{typeHeading}</span>
                </p>
                <h2 className="mt-1.5 font-display text-xl leading-snug text-[#F5F4F1]">
                  {item.content}
                </h2>
                <p className="mt-1.5 text-xs font-medium text-[#A5A3AA] tabular-nums">
                  {item.remind_at
                    ? `${isOverdue ? 'Due' : 'Reminds'} ${formatDateTime(item.remind_at)}`
                    : formatRelativeDate(item.created_at)}
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  {isConverted ? (
                    <button
                      type="button"
                      onClick={() => openConvertedResult(item)}
                      className="min-h-[46px] rounded-full bg-[#C1F000] px-6 text-sm font-bold text-[#111114]"
                    >
                      Open {item.converted_entity_type}
                    </button>
                  ) : item.processing_status === InboxProcessingStatus.Unprocessed ? (
                    <>
                      {item.type === InboxItemType.Reminder && (
                        <button
                          type="button"
                          onClick={() => openScheduleModal(item)}
                          className="min-h-[46px] rounded-full bg-[#F5F4F1] px-6 text-sm font-bold text-[#111114]"
                        >
                          Schedule
                        </button>
                      )}
                      {(item.type === InboxItemType.Idea || item.type === InboxItemType.Task) && (
                        <button
                          type="button"
                          onClick={() => openConvertToTask(item)}
                          className="min-h-[46px] rounded-full bg-[#F5F4F1] px-6 text-sm font-bold text-[#111114]"
                        >
                          Convert to task
                        </button>
                      )}
                      {item.type === InboxItemType.Proposal && (
                        <button
                          type="button"
                          onClick={() => openConvertToProject(item)}
                          className="min-h-[46px] rounded-full bg-[#F5F4F1] px-6 text-sm font-bold text-[#111114]"
                        >
                          Create project
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-xs font-medium text-[#A5A3AA]">Archived</span>
                  )}

                  <button
                    type="button"
                    onClick={() => setMoreItem(item)}
                    className="min-h-[46px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
                  >
                    More
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Convert to Task Modal */}
      <Modal
        open={Boolean(taskModalItem)}
        title="Convert to task"
        onClose={() => setTaskModalItem(null)}
      >
        <div className="space-y-4 text-sm">
          {eligibleProjects.length === 0 ? (
            <p className="text-[#A5A3AA]">
              Create or reopen an Active, Planned, or Paused project first before converting this capture into a task.
            </p>
          ) : (
            <>
              <p className="rounded-[18px] border border-white/[0.06] bg-[#111114] p-3.5 text-[#F5F4F1]">
                {taskModalItem?.content}
              </p>
              {modalError && <p className="text-[#E07670]">{modalError}</p>}
              <div>
                <label htmlFor="conv-proj" className="mb-1.5 block font-semibold">
                  Project
                </label>
                <select
                  id="conv-proj"
                  value={targetProjectId}
                  onChange={(e) => {
                    setTargetProjectId(e.target.value);
                    setTargetMilestoneId('');
                  }}
                  className="min-h-[48px] w-full rounded-[18px] border border-[#5E5E68] bg-[#111114] px-4 text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
                >
                  {eligibleProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="conv-ms" className="mb-1.5 block font-semibold">
                  Milestone (optional)
                </label>
                <select
                  id="conv-ms"
                  value={targetMilestoneId}
                  onChange={(e) => setTargetMilestoneId(e.target.value)}
                  className="min-h-[48px] w-full rounded-[18px] border border-[#5E5E68] bg-[#111114] px-4 text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
                >
                  <option value="">No milestone</option>
                  {milestones
                    .filter((m) => m.project_id === targetProjectId && m.deleted_at === null)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label htmlFor="conv-sched" className="mb-1.5 block font-semibold">
                  Schedule date (optional)
                </label>
                <input
                  id="conv-sched"
                  type="date"
                  value={targetSchedule}
                  onChange={(e) => setTargetSchedule(e.target.value)}
                  className="min-h-[48px] w-full rounded-[18px] border border-[#5E5E68] bg-[#111114] px-4 text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (!taskModalItem || !targetProjectId) return;
                  try {
                    const ok = await onConvertToTask(taskModalItem.id, {
                      project_id: targetProjectId,
                      milestone_id: targetMilestoneId || null,
                      scheduled_at: targetSchedule || null,
                    });
                    if (ok) {
                      setTaskModalItem(null);
                    } else {
                      setModalError('Could not save locally. Please retry.');
                    }
                  } catch (err) {
                    setModalError(err instanceof Error ? err.message : 'Conversion failed.');
                  }
                }}
                className="min-h-[50px] w-full rounded-full bg-[#FF4B1F] font-bold text-[#111114] hover:bg-[#FF633B]"
              >
                Create task (keep original in Inbox)
              </button>
            </>
          )}
        </div>
      </Modal>

      {/* Convert to Planned Project Modal */}
      <Modal
        open={Boolean(projectModalItem)}
        title="Create project proposal"
        onClose={() => setProjectModalItem(null)}
      >
        <div className="space-y-4 text-sm">
          <p className="text-[#A5A3AA]">
            This creates a <strong className="text-[#F5F4F1]">Planned</strong> project with no
            attention role. Activate it explicitly when you are ready to focus on it.
          </p>
          {modalError && <p className="text-[#E07670]">{modalError}</p>}
          <div>
            <label htmlFor="prop-name" className="mb-1.5 block font-semibold">
              Project name
            </label>
            <input
              id="prop-name"
              type="text"
              value={proposalName}
              onChange={(e) => setProposalName(e.target.value)}
              className="min-h-[48px] w-full rounded-[18px] border border-[#5E5E68] bg-[#111114] px-4 text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="prop-outcome" className="mb-1.5 block font-semibold">
              Desired outcome (required)
            </label>
            <input
              id="prop-outcome"
              type="text"
              value={proposalOutcome}
              onChange={(e) => setProposalOutcome(e.target.value)}
              placeholder="What does success look like?"
              className="min-h-[48px] w-full rounded-[18px] border border-[#5E5E68] bg-[#111114] px-4 text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={async () => {
              if (!projectModalItem) return;
              if (!proposalOutcome.trim()) {
                setModalError('Desired outcome is required.');
                return;
              }
              try {
                const ok = await onConvertToProject(projectModalItem.id, {
                  name: proposalName.trim() || projectModalItem.content,
                  desired_outcome: proposalOutcome.trim(),
                });
                if (ok) {
                  setProjectModalItem(null);
                } else {
                  setModalError('Could not save locally. Please retry.');
                }
              } catch (err) {
                setModalError(err instanceof Error ? err.message : 'Unable to create project.');
              }
            }}
            className="min-h-[50px] w-full rounded-full bg-[#FF4B1F] font-bold text-[#111114] hover:bg-[#FF633B]"
          >
            Create as Planned project
          </button>
        </div>
      </Modal>

      {/* Schedule Reminder Modal */}
      <Modal
        open={Boolean(scheduleModalItem)}
        title="Reminder time"
        onClose={() => setScheduleModalItem(null)}
      >
        <div className="space-y-4 text-sm">
          <p className="rounded-[18px] border border-white/[0.06] bg-[#111114] p-3.5 text-[#F5F4F1]">
            {scheduleModalItem?.content}
          </p>
          <p className="text-xs text-[#A5A3AA]">
            Saved locally for the future Android app. Overdue reminders are highlighted in Inbox.
          </p>
          {scheduleError && <p className="text-[#E07670]">{scheduleError}</p>}
          <input
            type="datetime-local"
            aria-label="Reminder date and time"
            value={reminderDraft}
            onChange={(e) => setReminderDraft(e.target.value)}
            className="min-h-[50px] w-full rounded-[18px] border border-[#5E5E68] bg-[#111114] px-4 text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
          />
          <button
            type="button"
            onClick={async () => {
              if (!scheduleModalItem) return;
              const ts = reminderDraft ? new Date(reminderDraft).getTime() : null;
              if (reminderDraft && (ts === null || Number.isNaN(ts))) {
                setScheduleError('Enter a valid date and time.');
                return;
              }
              const ok = await onUpdateReminder(scheduleModalItem.id, ts);
              if (ok) {
                setScheduleModalItem(null);
              } else {
                setScheduleError('Could not save locally. Please retry.');
              }
            }}
            className="min-h-[50px] w-full rounded-full bg-[#FF4B1F] font-bold text-[#111114] hover:bg-[#FF633B]"
          >
            Save reminder time
          </button>
        </div>
      </Modal>

      {/* More Actions Modal */}
      <Modal open={Boolean(moreItem)} title="Inbox actions" onClose={() => setMoreItem(null)}>
        {moreItem && (
          <div className="space-y-2.5">
            {moreItem.processing_status === InboxProcessingStatus.Unprocessed && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const it = moreItem;
                    setMoreItem(null);
                    openConvertToTask(it);
                  }}
                  className="min-h-[48px] w-full rounded-full border border-white/[0.08] bg-[#24242B] px-5 font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
                >
                  Convert to task
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const it = moreItem;
                    setMoreItem(null);
                    openConvertToProject(it);
                  }}
                  className="min-h-[48px] w-full rounded-full border border-white/[0.08] bg-[#24242B] px-5 font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
                >
                  Create Planned project
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const it = moreItem;
                    setMoreItem(null);
                    openScheduleModal(it);
                  }}
                  className="min-h-[48px] w-full rounded-full border border-white/[0.08] bg-[#24242B] px-5 font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
                >
                  Set reminder time
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const id = moreItem.id;
                    const ok = await onArchiveItem(id);
                    if (ok) setMoreItem(null);
                  }}
                  className="min-h-[48px] w-full rounded-full border border-[#D5A76C]/25 bg-[#24242B] px-5 font-semibold text-[#D5A76C] hover:bg-[#34343C]"
                >
                  Archive item
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                const it = moreItem;
                setMoreItem(null);
                setPendingDeleteItem(it);
              }}
              className="min-h-[48px] w-full rounded-full border border-[#E07670]/25 bg-[#24242B] px-5 font-semibold text-[#E07670] hover:bg-[#34343C]"
            >
              Delete item
            </button>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(pendingDeleteItem)}
        title="Delete Inbox item?"
        message="This removes the item from your Inbox view while keeping its audit record in backups."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive
        onCancel={() => setPendingDeleteItem(null)}
        onConfirm={async () => {
          if (!pendingDeleteItem) return;
          const id = pendingDeleteItem.id;
          setPendingDeleteItem(null);
          await onDeleteItem(id);
        }}
      />
    </div>
  );
};
