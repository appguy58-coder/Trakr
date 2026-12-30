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
import { resolveProjectNextAction } from '../../domain/nextAction';
import { useLocalNowMs } from '../../hooks/useLocalNowMs';
import { formatPriority, formatShortDate } from '../../utils/format';
import { getProjectAccentTheme } from '../../utils/projectAccent';

interface TasksScreenProps {
  project: Project;
  allProjects?: Project[];
  milestones: Milestone[];
  tasks: Task[];
  onBack: () => void;
  onAddTask: (milestoneId?: string | null) => void;
  onEditTask: (taskId: string) => void;
  onToggleTaskDone: (task: Task) => Promise<void>;
}

export const TasksScreen: React.FC<TasksScreenProps> = ({
  project,
  allProjects,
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

  const accent = useMemo(
    () => getProjectAccentTheme(project, allProjects),
    [project, allProjects]
  );
  const isOrangeHero = accent.kind === 'orange';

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

  const resolvedNextAction = useMemo(
    () => resolveProjectNextAction(project, scopedTasks, visibleMilestones),
    [project, scopedTasks, visibleMilestones]
  );
  const nextActionTask = resolvedNextAction.task;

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
        className="flex min-h-[54px] items-center gap-2 border-b border-white/[0.06] py-1.5 last:border-b-0"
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
                ? 'bg-[#C1F000] shadow-[0_0_8px_rgba(193,240,0,0.45)]'
                : cancelled
                  ? 'bg-[#4E4E56]'
                  : 'border-[2.5px] border-[#42C5EB]/85'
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
              done || cancelled ? 'text-[#A5A3AA] line-through' : 'font-medium text-[#F5F4F1]'
            }`}
          >
            {t.title}
          </p>
          {(t.scheduled_at || t.due_at || t.status === TaskStatus.InProgress || cancelled) && (
            <p className={`mt-0.5 text-xs ${isOverdue ? 'text-[#D5A76C]' : 'text-[#A5A3AA]'}`}>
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
        <div>
          <h1 className="font-display text-3xl tracking-tight text-[#F5F4F1]">Tasks</h1>
          <p className={`mt-0.5 text-xs font-semibold ${accent.textClass}`}>{project.name}</p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
        >
          Back
        </button>
      </header>

      {/* Schedule scope toggle (only when project has durations/dates) */}
      {weekSchedule.hasSchedule && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-medium text-[#42C5EB] tabular-nums">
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
                className={`min-h-[38px] rounded-full border px-4 text-xs font-semibold transition-colors ${
                  activeScope === tab.id
                    ? 'border-[#42C5EB]/60 bg-[#42C5EB] text-[#111114]'
                    : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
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
            className={`min-h-[44px] rounded-full border px-6 text-sm font-semibold transition-colors ${
              filter === tab.id
                ? tab.id === 'completed'
                  ? 'border-[#C1F000]/60 bg-[#C1F000] text-[#111114]'
                  : 'border-white/20 bg-[#F5F4F1] text-[#111114]'
                : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Next Action Highlight Card — keeps project's exact Neon accent */}
      {nextActionTask && (
        <section className={`${accent.heroCardClass} mb-5 rounded-[30px] p-5 sm:p-6`}>
          <p
            className={`text-xs font-bold uppercase tracking-wider ${
              isOrangeHero ? 'text-[#111114]/75' : accent.textClass
            }`}
          >
            Next action
            {resolvedNextAction.source === 'auto' && (
              <span className={isOrangeHero ? 'text-[#111114]/60' : 'text-[#A5A3AA]'}>
                {' · '}Auto
              </span>
            )}
          </p>
          <button
            type="button"
            onClick={() => onEditTask(nextActionTask.id)}
            className={`mt-1 block text-left font-display text-2xl leading-tight hover:underline ${
              isOrangeHero ? 'text-[#111114]' : 'text-[#F5F4F1]'
            }`}
          >
            {nextActionTask.title}
          </button>
          <p
            className={`mt-1.5 text-xs font-medium sm:text-sm ${
              isOrangeHero ? 'text-[#111114]/78' : 'text-[#A5A3AA]'
            }`}
          >
            {[
              nextActionTask.milestone_id
                ? projectMilestones.find((m) => m.id === nextActionTask.milestone_id)?.name
                : 'Project task',
              formatPriority(nextActionTask.priority),
              nextActionTask.due_at ? `Due ${formatShortDate(nextActionTask.due_at)}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <button
            type="button"
            onClick={() => onToggleTaskDone(nextActionTask)}
            className={`mt-4 min-h-[48px] rounded-full px-7 text-sm font-bold transition-all hover:opacity-92 ${
              isOrangeHero
                ? 'bg-[#111114] text-[#F5F4F1]'
                : 'bg-[#F5F4F1] text-[#111114]'
            }`}
          >
            Mark done
          </button>
        </section>
      )}

      {/* Milestone-grouped tasks */}
      <div key={`tasks-${activeScope}-${filter}`} className="motion-fade-up space-y-4">
        {activeScope === 'week' && visibleMilestones.length === 0 && standaloneTasks.length === 0 ? (
          <section className="neon-surface rounded-[28px] p-6 text-center sm:p-8">
            <p className="font-display text-lg text-[#F5F4F1]">Nothing due this week</p>
            <p className="mt-1.5 text-sm text-[#A5A3AA]">{weekSchedule.weekLabel}</p>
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
                <section key={m.id} className="neon-surface rounded-[28px] p-5 sm:p-6">
                  <div className="mb-3 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="font-display text-lg text-[#F5F4F1]">{m.name}</h2>
                      {dateLabel && (
                        <p className="mt-0.5 text-xs text-[#A5A3AA] tabular-nums">{dateLabel}</p>
                      )}
                    </div>
                    <span
                      className={`shrink-0 text-sm font-semibold tabular-nums ${
                        m.status === 'completed'
                          ? 'text-[#C1F000]'
                          : mp.percentage !== null && mp.percentage > 0
                            ? 'text-[#42C5EB]'
                            : 'text-[#A5A3AA]'
                      }`}
                    >
                      {mp.label}
                    </span>
                  </div>
                  {group.length === 0 ? (
                    <p className="py-2 text-sm text-[#A5A3AA]">
                      {filter === 'all' ? 'No tasks in this milestone yet.' : `No ${filter} tasks here.`}
                    </p>
                  ) : (
                    <div>{group.map(renderTaskRow)}</div>
                  )}
                </section>
              );
            })}

            {(standaloneTasks.length > 0 || (activeScope === 'all' && visibleMilestones.length === 0)) && (
              <section className="neon-surface rounded-[28px] p-5 sm:p-6">
                <div className="mb-3 flex items-center justify-between gap-4">
                  <h2 className="font-display text-lg text-[#F5F4F1]">Project tasks</h2>
                  <span className="text-sm font-semibold text-[#42C5EB] tabular-nums">
                    {standaloneTasks.length}
                  </span>
                </div>
                {standaloneTasks.length === 0 ? (
                  <p className="py-2 text-sm text-[#A5A3AA]">No tasks yet.</p>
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
        className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[#FF4B1F] text-[#111114] shadow-[0_10px_28px_rgba(255,75,31,0.45)] transition-transform hover:brightness-105 active:scale-95 lg:bottom-8 lg:right-8"
      >
        <Plus className="h-7 w-7 stroke-[2.5]" />
      </button>
    </div>
  );
};
