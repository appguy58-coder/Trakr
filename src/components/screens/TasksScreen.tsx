import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import {
  type Milestone,
  type Project,
  type Task,
  TaskStatus,
} from '../../domain/types';
import { calculateMilestoneProgress, isTaskOpen } from '../../domain/progress';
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
  const [filter, setFilter] = useState<'open' | 'completed' | 'all'>('all');

  const projectMilestones = useMemo(
    () =>
      milestones
        .filter((m) => m.project_id === project.id && m.deleted_at === null)
        .sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at),
    [milestones, project.id]
  );

  const projectTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.project_id === project.id && t.deleted_at === null)
        .sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at),
    [tasks, project.id]
  );

  const filteredTasks = useMemo(() => {
    if (filter === 'open') return projectTasks.filter(isTaskOpen);
    if (filter === 'completed') return projectTasks.filter((t) => t.status === TaskStatus.Completed);
    return projectTasks;
  }, [filter, projectTasks]);

  const nextActionTask = project.next_action_task_id
    ? projectTasks.find((t) => t.id === project.next_action_task_id && isTaskOpen(t)) ?? null
    : null;

  const activeMilestoneIds = useMemo(
    () => new Set(projectMilestones.map((m) => m.id)),
    [projectMilestones]
  );

  const standaloneTasks = filteredTasks.filter(
    (t) => t.milestone_id === null || !activeMilestoneIds.has(t.milestone_id)
  );

  const todayIso = new Date().toISOString().slice(0, 10);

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
    <div className="mx-auto w-full max-w-2xl px-4 pb-32 pt-5 sm:px-6 lg:max-w-4xl lg:px-8 lg:pb-16 lg:pt-8">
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
      <div key={`tasks-${filter}`} className="motion-fade-up space-y-4">
        {projectMilestones.map((m) => {
          const group = filteredTasks.filter((t) => t.milestone_id === m.id);
          const mp = calculateMilestoneProgress(m, projectTasks);
          return (
            <section key={m.id} className="rounded-[28px] bg-[#1D1D21] p-5 sm:p-6">
              <div className="mb-3 flex items-center justify-between gap-4">
                <h2 className="font-display text-lg text-[#F2F1EE]">{m.name}</h2>
                <span className="text-sm font-medium text-[#9A9AA2] tabular-nums">{mp.label}</span>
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

        {(standaloneTasks.length > 0 || projectMilestones.length === 0) && (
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
