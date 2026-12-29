import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import {
  type Milestone,
  type Project,
  type Task,
  TaskStatus,
} from '../../domain/types';
import { calculateMilestoneProgress, isTaskOpen } from '../../domain/progress';
import { formatLocalDateIso, getProjectWeekSchedule } from '../../domain/schedule';
import { useLocalNowMs } from '../../hooks/useLocalNowMs';
import { formatPriority, formatShortDate } from '../../utils/format';

interface TasksScreenProps {
  project: Project;
  milestones: Milestone[];
  tasks: Task[];
  onBack: () => void;
  onAddTask: (milestoneId?: string | null) => void;
  onEditTask: (taskId: string) => void;
  onToggleTaskDone: (task: Task) => Promise<void>;
}

export const TasksScreen: React.FC<TasksScreenProps> = ({
  project,
  milestones,
  tasks,
  onBack,
  onAddTask,
  onEditTask,
  onToggleTaskDone,
}) => {
  const nowMs = useLocalNowMs();
  const [filter, setFilter] = useState<'open' | 'completed' | 'all'>('all');
  const [scopeOverride, setScopeOverride] = useState<'week' | 'all' | null>(null);

  const weekSchedule = useMemo(
    () => getProjectWeekSchedule(project.id, milestones, tasks, nowMs),
    [project.id, milestones, tasks, nowMs]
  );

  const activeScope: 'week' | 'all' = weekSchedule.hasSchedule
    ? (scopeOverride ?? 'week')
    : 'all';

  const projectMilestones = weekSchedule.allMilestones;
  const projectTasks = weekSchedule.allTasks;
  const visibleMilestones =
    activeScope === 'week' ? weekSchedule.milestones : projectMilestones;
  const scopedTasks = activeScope === 'week' ? weekSchedule.tasks : projectTasks;

  const filteredTasks = useMemo(() => {
    if (filter === 'open') return scopedTasks.filter(isTaskOpen);
    if (filter === 'completed') return scopedTasks.filter((t) => t.status === TaskStatus.Completed);
    return scopedTasks;
  }, [filter, scopedTasks]);

  const nextActionTask = project.next_action_task_id
    ? scopedTasks.find((t) => t.id === project.next_action_task_id && isTaskOpen(t)) ?? null
    : null;

  const visibleMilestoneIds = useMemo(
    () => new Set(visibleMilestones.map((m) => m.id)),
    [visibleMilestones]
  );

  const standaloneTasks = filteredTasks.filter(
    (t) => t.milestone_id === null || !visibleMilestoneIds.has(t.milestone_id)
  );

  const todayIso = formatLocalDateIso(nowMs);

  const renderTaskRow = (t: Task) => {
    const done = t.status === TaskStatus.Completed;
    const cancelled = t.status === TaskStatus.Cancelled;
    const isOverdue = isTaskOpen(t) && Boolean(t.due_at && t.due_at < todayIso);
    return (
      <div
        key={t.id}
        className="flex min-h-[54px] items-center gap-2 border-b border-[#2A2A30]/70 py-1.5 last:border-b-0"
      >
        <button
          type="button"
          onClick={() => onToggleTaskDone(t)}
          aria-label={done ? `Reopen "${t.title}"` : `Mark "${t.title}" completed`}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        >
          <span
            className={`h-6 w-6 rounded-full transition-colors ${
              done
                ? 'bg-[#9A9AA2]'
                : cancelled
                  ? 'bg-[#4E4E56]'
                  : 'border-[2.5px] border-[#9A9AA2]'
            }`}
          />
        </button>
        <button
          type="button"
          onClick={() => onEditTask(t.id)}
          className="min-w-0 flex-1 py-1.5 text-left"
        >
          <p
            className={`truncate text-sm sm:text-base ${
              done || cancelled ? 'text-[#9A9AA2] line-through' : 'font-medium text-[#F2F1EE]'
            }`}
          >
            {t.title}
          </p>
          {(t.scheduled_at || t.due_at || t.status === TaskStatus.InProgress || cancelled) && (
            <p className={`mt-0.5 text-xs ${isOverdue ? 'text-[#D5A76C]' : 'text-[#9A9AA2]'}`}>
              {cancelled ? 'Cancelled' : t.status === TaskStatus.InProgress ? 'In progress' : ''}
              {t.scheduled_at
                ? `${t.status === TaskStatus.InProgress ? ' · ' : ''}Scheduled ${formatShortDate(t.scheduled_at)}`
                : ''}
              {t.due_at
                ? `${t.scheduled_at || t.status === TaskStatus.InProgress ? ' · ' : ''}${isOverdue ? 'Overdue ' : 'Due '}${formatShortDate(t.due_at)}`
                : ''}
            </p>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-5 pb-32 pt-6 sm:px-8 lg:max-w-4xl lg:px-10 lg:pb-16 lg:pt-10">
      <header className="mb-5 flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl tracking-tight text-[#F2F1EE]">Tasks</h1>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
        >
          Back
        </button>
      </header>

      {/* Schedule scope toggle (only when project has durations/dates) */}
      {weekSchedule.hasSchedule && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-medium text-[#9A9AA2] tabular-nums">
            {activeScope === 'week'
              ? `This week · ${weekSchedule.weekLabel}`
              : `All ${projectTasks.length} task${projectTasks.length === 1 ? '' : 's'}`}
          </p>
          <div className="flex gap-2" role="tablist" aria-label="Task schedule scope">
            {(
              [
                { id: 'week', label: 'This week' },
                { id: 'all', label: 'All weeks' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeScope === tab.id}
                onClick={() => setScopeOverride(tab.id)}
                className={`min-h-[38px] rounded-full px-4 text-xs font-semibold transition-colors ${
                  activeScope === tab.id
                    ? 'bg-[#F2F1EE] text-[#111111]'
                    : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#36363E]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Filter pills */}
      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Filter tasks">
        {(
          [
            { id: 'open', label: 'Open' },
            { id: 'completed', label: 'Completed' },
            { id: 'all', label: 'All' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={filter === tab.id}
            onClick={() => setFilter(tab.id)}
            className={`min-h-[44px] rounded-full px-6 text-sm font-semibold transition-colors ${
              filter === tab.id
                ? 'bg-[#F2F1EE] text-[#111111]'
                : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#36363E]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Next Action Orange Highlight Card */}
      {nextActionTask && (
        <section className="mb-5 rounded-[28px] bg-[#FA4A21] p-6 text-[#111111]">
          <p className="text-sm font-medium text-[#111111]">Next action</p>
          <button
            type="button"
            onClick={() => onEditTask(nextActionTask.id)}
            className="mt-1 block text-left font-display text-2xl leading-tight text-[#111111] hover:underline"
          >
            {nextActionTask.title}
          </button>
          <p className="mt-1.5 text-sm font-medium text-[#111111]/90">
            {[
              nextActionTask.milestone_id
                ? projectMilestones.find((m) => m.id === nextActionTask.milestone_id)?.name
                : 'Project task',
              `${formatPriority(nextActionTask.priority).toLowerCase()} priority`,
              nextActionTask.due_at ? `due ${formatShortDate(nextActionTask.due_at)}` : null,
            ]
              .filter(Boolean)
              .join(', ')}
          </p>
          <button
            type="button"
            onClick={() => onToggleTaskDone(nextActionTask)}
            className="mt-4 min-h-[48px] rounded-full bg-[#111111] px-7 text-sm font-bold text-[#F2F1EE] hover:opacity-90"
          >
            Mark done
          </button>
        </section>
      )}

      {/* Milestone-grouped tasks */}
      <div key={`tasks-${activeScope}-${filter}`} className="motion-fade-up space-y-4">
        {activeScope === 'week' && visibleMilestones.length === 0 && standaloneTasks.length === 0 ? (
          <section className="rounded-[28px] bg-[#1D1D21] p-8 text-center">
            <p className="font-display text-lg text-[#F2F1EE]">No tasks this week</p>
            <p className="mt-2 text-sm text-[#9A9AA2]">
              Nothing is scheduled for {weekSchedule.weekLabel}. Switch to All weeks to review other tasks.
            </p>
          </section>
        ) : (
          <>
            {visibleMilestones.map((m) => {
              const group = filteredTasks.filter((t) => t.milestone_id === m.id);
              const mp = calculateMilestoneProgress(m, projectTasks);
              const dateLabel =
                m.start_date && m.target_date
                  ? `${formatShortDate(m.start_date)} – ${formatShortDate(m.target_date)}`
                  : m.start_date
                    ? `Starts ${formatShortDate(m.start_date)}`
                    : m.target_date
                      ? `Target ${formatShortDate(m.target_date)}`
                      : null;
              return (
                <section key={m.id} className="rounded-[28px] bg-[#1D1D21] p-5 sm:p-6">
                  <div className="mb-3 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="font-display text-lg text-[#F2F1EE]">{m.name}</h2>
                      {dateLabel && (
                        <p className="mt-0.5 text-xs text-[#9A9AA2] tabular-nums">{dateLabel}</p>
                      )}
                    </div>
                    <span className="shrink-0 text-sm font-medium text-[#9A9AA2] tabular-nums">
                      {mp.label}
                    </span>
                  </div>
                  {group.length === 0 ? (
                    <p className="py-2 text-sm text-[#9A9AA2]">
                      {filter === 'all' ? 'No tasks in this milestone yet.' : `No ${filter} tasks here.`}
                    </p>
                  ) : (
                    <div>{group.map(renderTaskRow)}</div>
                  )}
                </section>
              );
            })}

            {(standaloneTasks.length > 0 || (activeScope === 'all' && visibleMilestones.length === 0)) && (
              <section className="rounded-[28px] bg-[#1D1D21] p-5 sm:p-6">
                <div className="mb-3 flex items-center justify-between gap-4">
                  <h2 className="font-display text-lg text-[#F2F1EE]">Project tasks</h2>
                  <span className="text-sm text-[#9A9AA2] tabular-nums">
                    {standaloneTasks.length}
                  </span>
                </div>
                {standaloneTasks.length === 0 ? (
                  <p className="py-2 text-sm text-[#9A9AA2]">No tasks yet. Tap + to add one.</p>
                ) : (
                  <div>{standaloneTasks.map(renderTaskRow)}</div>
                )}
              </section>
            )}
          </>
        )}
      </div>

      {/* Add Task floating button */}
      <button
        type="button"
        onClick={() => onAddTask(null)}
        aria-label="Add task"
        className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[#FA4A21] text-[#111111] shadow-lg transition-transform hover:brightness-105 active:scale-95 lg:bottom-8 lg:right-8"
      >
        <Plus className="h-7 w-7 stroke-[2.5]" />
      </button>
    </div>
  );
};
