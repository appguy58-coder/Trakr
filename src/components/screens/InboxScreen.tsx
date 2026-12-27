import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  type InboxItem,
  InboxItemType,
  InboxProcessingStatus,
  type Milestone,
  type Project,
  ProjectStatus,
  type Task,
} from '../../domain/types';
import {
  formatDateTime,
  formatInboxType,
  formatRelativeDate,
  toDatetimeLocalValue,
} from '../../utils/format';
import { Modal } from '../ui/Modal';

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
  ) => Promise<void>;
  onConvertToProject: (
    itemId: string,
    opts: { name: string; desired_outcome: string }
  ) => Promise<void>;
  onUpdateReminder: (itemId: string, remindAt: number | null, enabled: boolean) => Promise<void>;
  onArchiveItem: (itemId: string) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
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
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());

  // Dialog state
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

  const [moreItem, setMoreItem] = useState<InboxItem | null>(null);

  const nowMs = Date.now();
  const activeProjects = projects.filter((p) => p.status !== ProjectStatus.Archived);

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
    setTargetProjectId(item.project_id || activeProjects[0]?.id || '');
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
    setReminderDraft(toDatetimeLocalValue(item.remind_at));
    setScheduleModalItem(item);
  };

  const openConvertedResult = (item: InboxItem) => {
    if (item.converted_entity_type === 'project' && item.converted_entity_id) {
      onOpenProject(item.converted_entity_id);
    } else if (item.converted_entity_type === 'task' && item.converted_entity_id) {
      const convertedTask = tasks.find((t) => t.id === item.converted_entity_id && t.deleted_at === null);
      if (convertedTask) {
        onOpenTask(convertedTask.project_id, convertedTask.id);
      }
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-5 sm:px-6 lg:max-w-4xl lg:px-8 lg:pb-12 lg:pt-8">
      <header className="mb-5 flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl tracking-tight text-[#F2F1EE]">Inbox</h1>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
        >
          Back
        </button>
      </header>

      {/* Filter pills covering every Inbox type */}
      <div
        className="no-scrollbar -mx-4 mb-4 flex flex-nowrap gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0"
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
            className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full px-5 text-sm font-semibold transition-colors ${
              filter === tab.id
                ? 'bg-[#F2F1EE] text-[#111111]'
                : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#36363E]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="mb-5 flex items-center justify-between text-xs text-[#9A9AA2]">
        <button
          type="button"
          onClick={() => setShowProcessed((v) => !v)}
          className="min-h-[44px] px-1 font-semibold text-[#53C9F0] hover:underline"
        >
          {showProcessed ? 'Show unprocessed' : 'Show converted & archived'}
        </button>
        <button
          type="button"
          onClick={onOpenCapture}
          className="min-h-[44px] px-1 font-semibold text-[#F2F1EE] hover:underline"
        >
          + Quick capture
        </button>
      </div>

      {missingReminderNotice && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between gap-3 rounded-[20px] bg-[#1D1D21] px-4 py-3 text-sm text-[#D5A76C]"
        >
          <span>That reminder is no longer in your Inbox.</span>
          {onClearHighlight && (
            <button
              type="button"
              onClick={() => {
                setMissingReminderNotice(false);
                onClearHighlight();
              }}
              className="min-h-[44px] shrink-0 rounded-full bg-[#2A2A30] px-4 text-xs font-semibold text-[#F2F1EE]"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {filtered.length === 0 ? (
        <div key={`empty-${filter}-${String(showProcessed)}`} className="motion-fade-up rounded-[28px] bg-[#1D1D21] p-8 text-center">
          <p className="font-display text-lg text-[#F2F1EE]">
            {showProcessed ? 'Nothing converted yet' : 'Your Inbox is clear'}
          </p>
          <p className="mx-auto mt-2 max-w-sm text-sm text-[#9A9AA2]">
            {showProcessed
              ? 'Converted items stay preserved here so you never lose your original capture.'
              : 'Capture an idea, task, project proposal, or reminder in seconds without breaking focus.'}
          </p>
          {!showProcessed && (
            <button
              type="button"
              onClick={onOpenCapture}
              className="mt-5 min-h-[48px] rounded-full bg-[#FA4A21] px-6 text-sm font-bold text-[#111111]"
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

            const typeHeading = isOverdue
              ? 'Reminder, overdue'
              : `${formatInboxType(item.type)}${
                  isConverted
                    ? ` · converted to ${item.converted_entity_type}`
                    : item.processing_status === InboxProcessingStatus.Archived
                      ? ' · archived'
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
                className={`rounded-[28px] bg-[#1D1D21] p-5 sm:p-6 ${
                  isHighlighted ? 'ring-2 ring-[#53C9F0]' : ''
                }`}
              >
                <p className={`text-sm font-medium ${isOverdue ? 'text-[#D5A76C]' : 'text-[#9A9AA2]'}`}>
                  {typeHeading}
                </p>
                <h2 className="mt-1 font-display text-xl leading-snug text-[#F2F1EE]">
                  {item.content}
                </h2>
                <p className="mt-1 text-sm text-[#9A9AA2]">
                  {item.remind_at
                    ? `${isOverdue ? 'Due' : 'Remind'} ${formatDateTime(item.remind_at)}`
                    : `Captured ${formatRelativeDate(item.created_at)}`}
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  {isConverted ? (
                    <button
                      type="button"
                      onClick={() => openConvertedResult(item)}
                      className="min-h-[46px] rounded-full bg-[#F2F1EE] px-6 text-sm font-bold text-[#111111]"
                    >
                      Open {item.converted_entity_type}
                    </button>
                  ) : item.processing_status === InboxProcessingStatus.Unprocessed ? (
                    <>
                      {item.type === InboxItemType.Reminder && (
                        <button
                          type="button"
                          onClick={() => openScheduleModal(item)}
                          className="min-h-[46px] rounded-full bg-[#F2F1EE] px-6 text-sm font-bold text-[#111111]"
                        >
                          Schedule
                        </button>
                      )}
                      {(item.type === InboxItemType.Idea || item.type === InboxItemType.Task) && (
                        <button
                          type="button"
                          onClick={() => openConvertToTask(item)}
                          className="min-h-[46px] rounded-full bg-[#F2F1EE] px-6 text-sm font-bold text-[#111111]"
                        >
                          Convert to task
                        </button>
                      )}
                      {item.type === InboxItemType.Proposal && (
                        <button
                          type="button"
                          onClick={() => openConvertToProject(item)}
                          className="min-h-[46px] rounded-full bg-[#F2F1EE] px-6 text-sm font-bold text-[#111111]"
                        >
                          Create project
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-xs font-medium text-[#9A9AA2]">Archived</span>
                  )}

                  <button
                    type="button"
                    onClick={() => setMoreItem(item)}
                    className="min-h-[46px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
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
          {activeProjects.length === 0 ? (
            <p className="text-[#9A9AA2]">
              Create a project first before converting this capture into a task.
            </p>
          ) : (
            <>
              <p className="rounded-[18px] bg-[#121214] p-3.5 text-[#F2F1EE]">
                {taskModalItem?.content}
              </p>
              {modalError && <p className="text-[#CE7772]">{modalError}</p>}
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
                  className="min-h-[48px] w-full rounded-[18px] border border-[#6A6A74] bg-[#18181B] px-4 text-[#F2F1EE]"
                >
                  {activeProjects.map((p) => (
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
                  className="min-h-[48px] w-full rounded-[18px] border border-[#6A6A74] bg-[#18181B] px-4 text-[#F2F1EE]"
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
                  className="min-h-[48px] w-full rounded-[18px] border border-[#6A6A74] bg-[#18181B] px-4 text-[#F2F1EE]"
                />
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (!taskModalItem || !targetProjectId) return;
                  try {
                    await onConvertToTask(taskModalItem.id, {
                      project_id: targetProjectId,
                      milestone_id: targetMilestoneId || null,
                      scheduled_at: targetSchedule || null,
                    });
                    setTaskModalItem(null);
                  } catch (err) {
                    setModalError(err instanceof Error ? err.message : 'Conversion failed.');
                  }
                }}
                className="min-h-[50px] w-full rounded-full bg-[#FA4A21] font-bold text-[#111111]"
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
          <p className="text-[#9A9AA2]">
            This creates a <strong className="text-[#F2F1EE]">Planned</strong> project with no
            attention role. Activate it explicitly when you are ready to focus on it.
          </p>
          {modalError && <p className="text-[#CE7772]">{modalError}</p>}
          <div>
            <label htmlFor="prop-name" className="mb-1.5 block font-semibold">
              Project name
            </label>
            <input
              id="prop-name"
              type="text"
              value={proposalName}
              onChange={(e) => setProposalName(e.target.value)}
              className="min-h-[48px] w-full rounded-[18px] border border-[#6A6A74] bg-[#18181B] px-4 text-[#F2F1EE]"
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
              className="min-h-[48px] w-full rounded-[18px] border border-[#6A6A74] bg-[#18181B] px-4 text-[#F2F1EE]"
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
                await onConvertToProject(projectModalItem.id, {
                  name: proposalName.trim() || projectModalItem.content,
                  desired_outcome: proposalOutcome.trim(),
                });
                setProjectModalItem(null);
              } catch (err) {
                setModalError(err instanceof Error ? err.message : 'Unable to create project.');
              }
            }}
            className="min-h-[50px] w-full rounded-full bg-[#FA4A21] font-bold text-[#111111]"
          >
            Create as Planned project
          </button>
        </div>
      </Modal>

      {/* Schedule Reminder Modal */}
      <Modal
        open={Boolean(scheduleModalItem)}
        title="Schedule reminder"
        onClose={() => setScheduleModalItem(null)}
      >
        <div className="space-y-4 text-sm">
          <p className="rounded-[18px] bg-[#121214] p-3.5 text-[#F2F1EE]">
            {scheduleModalItem?.content}
          </p>
          <input
            type="datetime-local"
            aria-label="Reminder date and time"
            value={reminderDraft}
            onChange={(e) => setReminderDraft(e.target.value)}
            className="min-h-[50px] w-full rounded-[18px] border border-[#6A6A74] bg-[#18181B] px-4 text-[#F2F1EE]"
          />
          <button
            type="button"
            onClick={async () => {
              if (!scheduleModalItem) return;
              const ts = reminderDraft ? new Date(reminderDraft).getTime() : null;
              await onUpdateReminder(
                scheduleModalItem.id,
                ts && !Number.isNaN(ts) ? ts : null,
                Boolean(ts)
              );
              setScheduleModalItem(null);
            }}
            className="min-h-[50px] w-full rounded-full bg-[#FA4A21] font-bold text-[#111111]"
          >
            Save schedule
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
                  className="min-h-[48px] w-full rounded-full bg-[#2A2A30] px-5 font-semibold text-[#F2F1EE]"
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
                  className="min-h-[48px] w-full rounded-full bg-[#2A2A30] px-5 font-semibold text-[#F2F1EE]"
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
                  className="min-h-[48px] w-full rounded-full bg-[#2A2A30] px-5 font-semibold text-[#F2F1EE]"
                >
                  Set reminder time
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const id = moreItem.id;
                    setMoreItem(null);
                    await onArchiveItem(id);
                  }}
                  className="min-h-[48px] w-full rounded-full bg-[#2A2A30] px-5 font-semibold text-[#D5A76C]"
                >
                  Archive item
                </button>
              </>
            )}
            <button
              type="button"
              onClick={async () => {
                const ok = window.confirm('Delete this Inbox item?');
                if (!ok) return;
                const id = moreItem.id;
                setMoreItem(null);
                await onDeleteItem(id);
              }}
              className="min-h-[48px] w-full rounded-full bg-[#2A2A30] px-5 font-semibold text-[#E08E89]"
            >
              Delete item
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
};
