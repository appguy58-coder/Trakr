import React, { useEffect, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import {
  AttentionRole,
  type Milestone,
  type Project,
  ProjectStatus,
  type Task,
} from '../../domain/types';
import {
  calculateProjectProgress,
  countReachedMilestones,
  countWeeklyCompletedTasks,
  getMsUntilNextLocalWeekBoundary,
} from '../../domain/progress';
import { getMainProject, getSecondaryProjects } from '../../domain/rules';
import { WeeklyClock } from '../ui/WeeklyClock';
import { SyncStatusButton, type SyncStatusKind } from '../ui/SyncStatusButton';

interface HomeScreenProps {
  projects: Project[];
  milestones: Milestone[];
  tasks: Task[];
  weeklyTarget: number;
  unprocessedInboxCount: number;
  syncStatus?: SyncStatusKind;
  onOpenProject: (projectId: string) => void;
  onOpenProjects: () => void;
  onOpenCreateProject: (presetRole?: AttentionRole) => void;
  onOpenInbox: () => void;
  onOpenSettings: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  projects,
  milestones,
  tasks,
  weeklyTarget,
  unprocessedInboxCount,
  syncStatus = 'local_only',
  onOpenProject,
  onOpenProjects,
  onOpenCreateProject,
  onOpenInbox,
  onOpenSettings,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let timerId: number | null = null;
    const schedule = () => {
      const current = Date.now();
      const delay = Math.min(getMsUntilNextLocalWeekBoundary(current), 2_147_483_647);
      timerId = window.setTimeout(() => {
        setNowMs(Date.now());
        schedule();
      }, delay);
    };
    const refresh = () => {
      setNowMs(Date.now());
      if (timerId !== null) window.clearTimeout(timerId);
      schedule();
    };
    schedule();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  const weeklyCompleted = countWeeklyCompletedTasks(tasks, nowMs);
  const weeklyRemaining = Math.max(0, weeklyTarget - weeklyCompleted);
  const reachedMilestones = countReachedMilestones(projects, milestones);

  const mainProject = getMainProject(projects);
  const mainProgress = mainProject
    ? calculateProjectProgress(mainProject, milestones, tasks)
    : null;
  const mainNextAction = mainProject?.next_action_task_id
    ? tasks.find((t) => t.id === mainProject.next_action_task_id && t.deleted_at === null) ?? null
    : null;

  const secondaryProjects = getSecondaryProjects(projects).slice(0, 2);
  const activeUnassignedCount = projects.filter(
    (p) => p.status === ProjectStatus.Active && p.attention_role === AttentionRole.None
  ).length;

  const dotsCount = Math.min(4, Math.max(0, reachedMilestones > 0 ? Math.min(4, reachedMilestones) : 0));

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-24 pt-3.5 sm:px-6 lg:max-w-5xl lg:px-8 lg:pb-12 lg:pt-8">
      {/* Compact Header (mobile & desktop) */}
      <header className="mb-3.5 flex items-center justify-between gap-4 lg:mb-7">
        <h1 className="font-display text-3xl tracking-tight text-[#F2F1EE] lg:hidden">Trakr</h1>
        <h1 className="hidden font-display text-3xl tracking-tight text-[#F2F1EE] lg:block">Home</h1>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenInbox}
            aria-label={`Inbox, ${unprocessedInboxCount} unprocessed items`}
            className="flex min-h-[44px] items-center gap-2 rounded-full bg-[#242429] px-5 text-sm font-semibold text-[#F2F1EE] transition-colors hover:bg-[#303038] lg:hidden"
          >
            <span>Inbox</span>
            <span
              className={`tabular-nums font-bold ${
                unprocessedInboxCount > 0 ? 'text-[#C6F21A]' : 'text-[#9A9AA2]'
              }`}
            >
              {unprocessedInboxCount}
            </span>
          </button>
          {syncStatus !== 'local_only' && (
            <div className="lg:hidden">
              <SyncStatusButton status={syncStatus} variant="icon" onClick={onOpenSettings} />
            </div>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1D1D21] text-[#F2F1EE] transition-colors hover:bg-[#2A2A30] lg:hidden"
          >
            <SlidersHorizontal className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* EXACTLY THREE CARDS: Overview, Main Project, Secondary Projects */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:gap-5">
        {/* Card 1: Overview (two side-by-side modules, non-clickable per 02 §4) */}
        <section
          aria-label="Weekly Overview"
          data-testid="home-card-overview"
          className="grid grid-cols-2 gap-3 lg:col-span-12 lg:gap-5"
        >
          {/* Module 1: Weekly clock */}
          <div className="home-glow-cyan flex min-h-[186px] flex-col items-center justify-between rounded-[30px] p-3.5 text-center sm:min-h-[236px] sm:rounded-[36px] sm:p-6">
            <div className="flex flex-1 items-center justify-center">
              <WeeklyClock completed={weeklyCompleted} target={weeklyTarget} />
            </div>
            <div className="mt-1.5">
              <p className="font-display text-base leading-tight text-[#F2F1EE] tabular-nums sm:text-xl">
                {weeklyCompleted} of {weeklyTarget} tasks
              </p>
              <p className="mt-0.5 text-xs font-medium text-[#D6D6DB] tabular-nums sm:text-sm">
                {weeklyRemaining} left this week
              </p>
            </div>
          </div>

          {/* Module 2: Milestones readout */}
          <div className="home-glow-lime flex min-h-[186px] flex-col items-center justify-between rounded-[30px] p-3.5 text-center sm:min-h-[236px] sm:rounded-[36px] sm:p-6">
            <div className="flex flex-1 flex-col items-center justify-center">
              <span className="font-display text-[clamp(3.1rem,10vw,5.4rem)] leading-[0.88] text-[#F2F1EE] tabular-nums">
                {reachedMilestones}
              </span>
              <span className="mt-1 font-display text-sm leading-none text-[#C6F21A] sm:text-xl">
                {reachedMilestones === 1 ? 'milestone' : 'milestones'}
              </span>
              <span className="mt-0.5 font-display text-lg leading-tight text-[#F2F1EE] sm:text-2xl">
                reached
              </span>
            </div>
            {/* Decorative dotted route */}
            <div className="mt-3 flex w-full max-w-[200px] items-center justify-between" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((idx) => (
                <React.Fragment key={idx}>
                  <span
                    className={`h-3.5 w-3.5 shrink-0 rounded-full sm:h-4 sm:w-4 ${
                      idx < (reachedMilestones === 0 ? 0 : Math.min(4, dotsCount))
                        ? 'bg-[#C6F21A]'
                        : 'border-[3px] border-[#C6F21A] bg-transparent'
                    }`}
                  />
                  {idx < 4 && (
                    <span className="mx-0.5 h-0.5 flex-1 border-b-2 border-dashed border-[#C6F21A]/70" />
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>
        </section>

        {/* Card 2: Main Project */}
        <section
          aria-label="Main project"
          data-testid="home-card-main"
          className="lg:col-span-7"
        >
          {mainProject && mainProgress ? (
            <button
              type="button"
              onClick={() => onOpenProject(mainProject.id)}
              className="home-main-gradient relative flex min-h-[236px] w-full flex-col justify-between overflow-hidden rounded-[32px] p-5 text-left text-[#111111] transition-transform active:scale-[0.99] hover:brightness-[1.02] sm:min-h-[264px] sm:rounded-[36px] sm:p-7 lg:h-full"
            >
              {/* Decorative top shapes matching Home mockup */}
              <div className="mb-3 flex items-start justify-between gap-4 sm:mb-4" aria-hidden="true">
                <div className="flex items-center gap-1.5">
                  <span className="h-6 w-6 rounded-full bg-[#111111] sm:h-7 sm:w-7" />
                  <span className="h-6 w-6 rounded-full bg-[#111111] sm:h-7 sm:w-7" />
                  <span className="h-6 w-6 rounded-full bg-[#F2F1EE] sm:h-7 sm:w-7" />
                </div>
                <div className="grid grid-cols-6 gap-1.5 pt-0.5 sm:gap-2">
                  {Array.from({ length: 18 }).map((_, i) => (
                    <span key={i} className="h-1.5 w-1.5 rounded-full bg-[#111111] sm:h-2 sm:w-2" />
                  ))}
                </div>
              </div>

              <div className="space-y-0.5 sm:space-y-1">
                <p className="text-xs font-bold text-[#111111] sm:text-sm">Main project</p>
                <h2 className="font-display text-[clamp(1.55rem,4.5vw,2.45rem)] leading-[1.05] tracking-tight text-[#111111]">
                  {mainProject.name}
                </h2>
                <p className="line-clamp-2 text-xs font-medium text-[#111111]/90 sm:text-base">
                  {mainProject.desired_outcome || mainProject.description}
                </p>
              </div>

              <div className="mt-3.5 space-y-2.5 sm:mt-5 sm:space-y-3">
                {mainProgress.displayPercent !== null ? (
                  <>
                    <div className="font-display text-[clamp(2.75rem,9vw,4.25rem)] leading-[0.9] text-[#111111] tabular-nums">
                      {mainProgress.displayPercent}%
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#FDE1D5]/80 sm:h-3">
                      <div
                        className="progress-fill h-full rounded-full bg-[#111111]"
                        style={{ width: `${Math.max(2, Math.min(100, mainProgress.displayPercent))}%` }}
                      />
                    </div>
                  </>
                ) : (
                  <div className="py-1 font-display text-2xl text-[#111111]">Not started</div>
                )}

                <div className="flex min-h-[44px] w-full items-center rounded-full bg-[#111111] px-4 text-xs font-semibold text-[#F2F1EE] sm:min-h-[46px] sm:px-5 sm:text-sm">
                  <span className="truncate">
                    {mainNextAction
                      ? `Next: ${mainNextAction.title}`
                      : 'Choose a next action'}
                  </span>
                </div>
              </div>
            </button>
          ) : (
            <div className="home-main-gradient flex min-h-[264px] w-full flex-col justify-between rounded-[36px] p-6 text-[#111111] sm:p-7 lg:h-full">
              <div className="mb-4 flex items-start justify-between gap-4" aria-hidden="true">
                <div className="flex items-center gap-1.5">
                  <span className="h-7 w-7 rounded-full bg-[#111111]" />
                  <span className="h-7 w-7 rounded-full bg-[#111111]" />
                  <span className="h-7 w-7 rounded-full bg-[#F2F1EE]" />
                </div>
                <div className="grid grid-cols-6 gap-2 pt-0.5">
                  {Array.from({ length: 18 }).map((_, i) => (
                    <span key={i} className="h-2 w-2 rounded-full bg-[#111111]" />
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-sm font-bold text-[#111111]">Main project</p>
                <h2 className="font-display text-3xl leading-[1.05] text-[#111111]">
                  No Main project yet
                </h2>
                <p className="max-w-md text-sm font-medium text-[#111111]/90">
                  Trakr never picks your focus for you. Choose one project to receive your greatest
                  attention.
                </p>
              </div>
              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => onOpenCreateProject(AttentionRole.Main)}
                  className="min-h-[48px] rounded-full bg-[#111111] px-6 text-sm font-semibold text-[#F2F1EE] transition-opacity hover:opacity-90"
                >
                  Create Main project
                </button>
                {(projects.length > 0 || activeUnassignedCount > 0) && (
                  <button
                    type="button"
                    onClick={onOpenProjects}
                    className="min-h-[48px] rounded-full bg-[#FDE1D5]/80 px-6 text-sm font-bold text-[#111111] transition-colors hover:bg-[#FDE1D5]"
                  >
                    Choose from Projects
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Card 3: Secondary Projects (exactly two slots) */}
        <section
          aria-label="Secondary projects"
          data-testid="home-card-secondary"
          className="grid grid-cols-2 gap-3.5 lg:col-span-5 lg:grid-cols-1 lg:gap-4"
        >
          {[0, 1].map((slotIdx) => {
            const project = secondaryProjects[slotIdx] ?? null;
            const glowClass = slotIdx === 0 ? 'home-glow-violet' : 'home-glow-lime-strong';
            const barColor = slotIdx === 0 ? 'bg-[#8B6BFF]' : 'bg-[#C6F21A]';

            if (!project) {
              return (
                <button
                  key={slotIdx}
                  type="button"
                  onClick={() =>
                    projects.some(
                      (p) => p.status === ProjectStatus.Active && p.attention_role === AttentionRole.None
                    )
                      ? onOpenProjects()
                      : onOpenCreateProject(AttentionRole.Secondary)
                  }
                  className={`${glowClass} flex min-h-[168px] flex-col items-start justify-between rounded-[32px] p-5 text-left transition-transform active:scale-[0.99] sm:rounded-[36px] sm:p-6 lg:min-h-[154px]`}
                >
                  <span className="text-xs font-medium text-[#D6D6DB]">Secondary slot {slotIdx + 1}</span>
                  <div>
                    <p className="font-display text-lg leading-tight text-[#F2F1EE]">Open slot</p>
                    <p className="mt-1 text-xs text-[#C4C4CC]">
                      Tap to pick or create a Secondary project
                    </p>
                  </div>
                </button>
              );
            }

            const prog = calculateProjectProgress(project, milestones, tasks);
            return (
              <button
                key={project.id}
                type="button"
                onClick={() => onOpenProject(project.id)}
                className={`${glowClass} flex min-h-[138px] flex-col justify-between rounded-[28px] p-4 text-left transition-transform active:scale-[0.99] hover:brightness-110 sm:min-h-[154px] sm:rounded-[36px] sm:p-6`}
              >
                <div>
                  <span className="text-xs font-medium text-[#E5E4E1]">Secondary</span>
                  <h3 className="mt-1 line-clamp-2 font-display text-base leading-tight text-[#F2F1EE] sm:text-xl">
                    {project.name}
                  </h3>
                  <p className="mt-0.5 line-clamp-1 text-xs text-[#D6D6DB] sm:text-sm">
                    {project.desired_outcome || project.description}
                  </p>
                </div>

                <div className="mt-3 space-y-1.5 sm:mt-4 sm:space-y-2">
                  {prog.displayPercent !== null ? (
                    <>
                      <div className="font-display text-2xl leading-none text-[#F2F1EE] tabular-nums sm:text-3xl">
                        {prog.displayPercent}%
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#3A3A42] sm:h-2.5">
                        <div
                          className={`progress-fill h-full rounded-full ${barColor}`}
                          style={{ width: `${Math.max(3, Math.min(100, prog.displayPercent))}%` }}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="text-sm font-semibold text-[#D6D6DB]">Not started</div>
                  )}
                </div>
              </button>
            );
          })}
        </section>
      </div>
    </div>
  );
};
