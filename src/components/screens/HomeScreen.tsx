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
import { resolveProjectNextAction } from '../../domain/nextAction';
import { formatShortDate } from '../../utils/format';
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
  const mainNextActionResolved = resolveProjectNextAction(mainProject, tasks, milestones);
  const mainNextAction = mainNextActionResolved.task;

  const secondaryProjects = getSecondaryProjects(projects).slice(0, 2);
  const activeUnassignedCount = projects.filter(
    (p) => p.status === ProjectStatus.Active && p.attention_role === AttentionRole.None
  ).length;

  const dotsCount = Math.min(4, Math.max(0, reachedMilestones > 0 ? Math.min(4, reachedMilestones) : 0));

  return (
    <div className="mx-auto w-full max-w-2xl px-5 pb-28 pt-6 sm:px-8 lg:max-w-5xl lg:px-10 lg:pb-14 lg:pt-10">
      {/* Compact Header (mobile & desktop) */}
      <header className="mb-5 flex items-center justify-between gap-4 lg:mb-7">
        <h1 className="font-display text-3xl tracking-tight text-[#F5F4F1] lg:hidden">Trakr</h1>
        <h1 className="hidden font-display text-3xl tracking-tight text-[#F5F4F1] lg:block">Home</h1>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenInbox}
            aria-label={`Inbox, ${unprocessedInboxCount} unprocessed items`}
            className="flex min-h-[44px] items-center gap-2 rounded-full border border-white/[0.08] bg-[#1B1B20] px-5 text-sm font-semibold text-[#F5F4F1] transition-colors hover:bg-[#24242B] lg:hidden"
          >
            <span>Inbox</span>
            <span
              className={`tabular-nums font-bold ${
                unprocessedInboxCount > 0 ? 'text-[#C1F000]' : 'text-[#A5A3AA]'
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
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.08] bg-[#1B1B20] text-[#F5F4F1] transition-colors hover:bg-[#24242B] lg:hidden"
          >
            <SlidersHorizontal className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* EXACTLY THREE CARDS: Overview, Main Project, Secondary Projects */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12 lg:gap-5">
        {/* Card 1: Overview (two side-by-side ambient Neon modules) */}
        <section
          aria-label="Weekly Overview"
          data-testid="home-card-overview"
          className="grid grid-cols-2 gap-3.5 lg:col-span-12 lg:gap-5"
        >
          {/* Module 1: Weekly clock (Cyan task glow) */}
          <div className="neon-glow-cyan flex min-h-[188px] flex-col items-center justify-between rounded-[28px] p-5 text-center sm:min-h-[236px] sm:rounded-[36px] sm:p-6">
            <div className="flex flex-1 items-center justify-center">
              <WeeklyClock completed={weeklyCompleted} target={weeklyTarget} />
            </div>
            <div className="mt-2 space-y-0.5">
              <p className="font-display text-base leading-tight text-[#F5F4F1] tabular-nums sm:text-xl">
                {weeklyCompleted} of {weeklyTarget} tasks
              </p>
              <p className="text-xs font-medium text-[#A5A3AA] tabular-nums sm:text-sm">
                {weeklyRemaining} left this week
              </p>
            </div>
          </div>

          {/* Module 2: Milestones readout (Lime achievement glow) */}
          <div className="neon-glow-lime flex min-h-[188px] flex-col items-center justify-between rounded-[28px] p-5 text-center sm:min-h-[236px] sm:rounded-[36px] sm:p-6">
            <div className="flex flex-1 flex-col items-center justify-center">
              <span className="font-display text-[clamp(3.1rem,10vw,5.4rem)] leading-[0.88] text-[#F5F4F1] tabular-nums">
                {reachedMilestones}
              </span>
              <span className="mt-1 font-display text-sm leading-none text-[#C1F000] sm:text-xl">
                {reachedMilestones === 1 ? 'milestone' : 'milestones'}
              </span>
              <span className="mt-0.5 font-display text-lg leading-tight text-[#F5F4F1] sm:text-2xl">
                reached
              </span>
            </div>
            {/* Dotted achievement route */}
            <div className="mt-3 flex w-full max-w-[200px] items-center justify-between" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((idx) => (
                <React.Fragment key={idx}>
                  <span
                    className={`h-3.5 w-3.5 shrink-0 rounded-full sm:h-4 sm:w-4 ${
                      idx < (reachedMilestones === 0 ? 0 : Math.min(4, dotsCount))
                        ? 'bg-[#C1F000] shadow-[0_0_10px_rgba(193,240,0,0.55)]'
                        : 'border-[3px] border-[#34343C] bg-transparent'
                    }`}
                  />
                  {idx < 4 && (
                    <span
                      className={`mx-0.5 h-0.5 flex-1 border-b-2 border-dashed ${
                        idx < Math.max(0, dotsCount - 1)
                          ? 'border-[#C1F000]/65'
                          : 'border-[#34343C]'
                      }`}
                    />
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>
        </section>

        {/* Card 2: Main Project (Vibrant Orange Neon gradient slab) */}
        <section
          aria-label="Main project"
          data-testid="home-card-main"
          className="lg:col-span-7"
        >
          {mainProject && mainProgress ? (
            <button
              type="button"
              onClick={() => onOpenProject(mainProject.id)}
              className="neon-main-gradient relative flex min-h-[240px] w-full flex-col justify-between overflow-hidden rounded-[30px] p-5 text-left text-[#111114] transition-all active:scale-[0.99] hover:brightness-[1.03] sm:min-h-[264px] sm:rounded-[36px] sm:p-6 lg:h-full"
            >
              {/* Signature decorative dot & circle motif */}
              <div className="mb-3 flex items-center justify-between gap-4 sm:mb-4" aria-hidden="true">
                <div className="flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded-full bg-[#111114]" />
                  <span className="h-3.5 w-3.5 rounded-full bg-[#FDE1D5]/80" />
                  <span className="h-3.5 w-3.5 rounded-full bg-[#FDE1D5]/55" />
                </div>
                <div className="grid grid-cols-6 gap-1.5 pt-0.5 sm:gap-2">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <span key={i} className="h-1.5 w-1.5 rounded-full bg-[#111114]/25" />
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-[#111114]/75 sm:text-xs">
                  Main project
                </p>
                <h2 className="font-display text-[clamp(1.55rem,4.5vw,2.45rem)] leading-[1.05] tracking-tight text-[#111114]">
                  {mainProject.name}
                </h2>
                {(mainProject.desired_outcome || mainProject.description) && (
                  <p className="line-clamp-1 text-xs font-semibold text-[#111114]/75 sm:line-clamp-2 sm:text-sm">
                    {mainProject.desired_outcome || mainProject.description}
                  </p>
                )}
              </div>

              <div className="mt-3.5 space-y-2.5 sm:mt-5 sm:space-y-3">
                {mainProgress.displayPercent !== null ? (
                  <>
                    <div className="font-display text-[clamp(2.75rem,9vw,4.25rem)] leading-[0.9] text-[#111114] tabular-nums">
                      {mainProgress.displayPercent}%
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#FDE1D5]/70 sm:h-3">
                      <div
                        className="progress-fill h-full rounded-full bg-[#111114]"
                        style={{ width: `${Math.max(2, Math.min(100, mainProgress.displayPercent))}%` }}
                      />
                    </div>
                  </>
                ) : (
                  <div className="py-1 font-display text-2xl text-[#111114]/70">Not started</div>
                )}

                <div className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-full bg-[#111114] px-4 text-xs font-semibold text-[#F5F4F1] shadow-sm sm:min-h-[46px] sm:px-5 sm:text-sm">
                  <span className="truncate">
                    {mainNextAction
                      ? `Next: ${mainNextAction.title}`
                      : 'Choose a next action'}
                  </span>
                  {mainNextAction && mainNextActionResolved.date && (
                    <span className="shrink-0 text-xs font-medium text-[#A5A3AA] tabular-nums">
                      {formatShortDate(mainNextActionResolved.date)}
                    </span>
                  )}
                </div>
              </div>
            </button>
          ) : (
            <div className="neon-main-gradient flex min-h-[240px] w-full flex-col justify-between rounded-[30px] p-5 text-[#111114] sm:min-h-[264px] sm:rounded-[36px] sm:p-6 lg:h-full">
              <div className="mb-3 flex items-center justify-between gap-4 sm:mb-4" aria-hidden="true">
                <div className="flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded-full bg-[#111114]" />
                  <span className="h-3.5 w-3.5 rounded-full bg-[#FDE1D5]/80" />
                  <span className="h-3.5 w-3.5 rounded-full bg-[#FDE1D5]/55" />
                </div>
                <div className="grid grid-cols-6 gap-1.5 pt-0.5 sm:gap-2">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <span key={i} className="h-1.5 w-1.5 rounded-full bg-[#111114]/25" />
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-[#111114]/75">
                  Main project
                </p>
                <h2 className="font-display text-[clamp(1.65rem,5vw,1.9rem)] leading-[1.05] text-[#111114]">
                  No Main project yet
                </h2>
                <p className="text-sm font-semibold text-[#111114]/78">
                  Pick one project to focus on.
                </p>
              </div>
              <div className="mt-4 flex flex-wrap gap-2.5 sm:mt-6 sm:gap-3">
                <button
                  type="button"
                  onClick={() => onOpenCreateProject(AttentionRole.Main)}
                  className="min-h-[48px] rounded-full bg-[#111114] px-6 text-sm font-bold text-[#F5F4F1] transition-opacity hover:opacity-90"
                >
                  Create Main project
                </button>
                {(projects.length > 0 || activeUnassignedCount > 0) && (
                  <button
                    type="button"
                    onClick={onOpenProjects}
                    className="min-h-[48px] rounded-full bg-[#FDE1D5]/80 px-6 text-sm font-bold text-[#111114] transition-colors hover:bg-[#FDE1D5]"
                  >
                    Choose from Projects
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Card 3: Secondary Projects (Slot 1 = Purple glow, Slot 2 = Lime glow) */}
        <section
          aria-label="Secondary projects"
          data-testid="home-card-secondary"
          className="grid grid-cols-2 gap-3.5 lg:col-span-5 lg:grid-cols-1 lg:gap-4"
        >
          {[0, 1].map((slotIdx) => {
            const project = secondaryProjects[slotIdx] ?? null;
            const isPurple = slotIdx === 0;
            const cardGlow = isPurple ? 'neon-glow-violet-strong' : 'neon-glow-lime-strong';
            const labelColor = isPurple ? 'text-[#C3ADFF]' : 'text-[#C1F000]';
            const barColor = isPurple ? 'bg-[#8957F5]' : 'bg-[#C1F000]';
            const emptyGlow = isPurple ? 'neon-glow-violet' : 'neon-glow-lime';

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
                  className={`${emptyGlow} flex min-h-[156px] flex-col items-start justify-between rounded-[28px] p-5 text-left transition-all active:scale-[0.99] hover:brightness-110 sm:rounded-[36px] sm:p-6 lg:min-h-[154px]`}
                >
                  <span className={`text-xs font-bold uppercase tracking-wider ${labelColor}`}>
                    Secondary {slotIdx + 1}
                  </span>
                  <div>
                    <p className="font-display text-lg leading-tight text-[#F5F4F1]">Open slot</p>
                    <p className="mt-1 text-xs font-medium text-[#A5A3AA]">Tap to assign</p>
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
                className={`${cardGlow} flex min-h-[156px] flex-col justify-between rounded-[28px] p-5 text-left transition-all active:scale-[0.99] hover:brightness-110 sm:min-h-[154px] sm:rounded-[36px] sm:p-6`}
              >
                <div>
                  <span className={`text-xs font-bold uppercase tracking-wider ${labelColor}`}>
                    Secondary
                  </span>
                  <h3 className="mt-1 line-clamp-2 font-display text-base leading-tight text-[#F5F4F1] sm:text-xl">
                    {project.name}
                  </h3>
                  {(project.desired_outcome || project.description) && (
                    <p className="mt-1 hidden text-xs text-[#A5A3AA] sm:line-clamp-1 sm:block sm:text-sm">
                      {project.desired_outcome || project.description}
                    </p>
                  )}
                </div>

                <div className="mt-3 space-y-1.5 sm:mt-4 sm:space-y-2">
                  {prog.displayPercent !== null ? (
                    <>
                      <div className="font-display text-2xl leading-none text-[#F5F4F1] tabular-nums sm:text-3xl">
                        {prog.displayPercent}%
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#34343C]/90 sm:h-2.5">
                        <div
                          className={`progress-fill h-full rounded-full ${barColor}`}
                          style={{ width: `${Math.max(3, Math.min(100, prog.displayPercent))}%` }}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="text-sm font-semibold text-[#A5A3AA]">Not started</div>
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
