import React, { useMemo, useState } from 'react';
import {
  type Milestone,
  MilestoneStatus,
  type Project,
  type Task,
} from '../../domain/types';
import { calculateMilestoneProgress, calculateProjectProgress } from '../../domain/progress';
import { getProjectWeekSchedule } from '../../domain/schedule';
import { useLocalNowMs } from '../../hooks/useLocalNowMs';
import { formatMilestoneStatus, formatShortDate } from '../../utils/format';
import { getProjectAccentTheme } from '../../utils/projectAccent';

interface MilestonesScreenProps {
  project: Project;
  allProjects?: Project[];
  milestones: Milestone[];
  tasks: Task[];
  onBack: () => void;
  onAddMilestone: () => void;
  onEditMilestone: (milestoneId: string) => void;
  onCompleteMilestone: (milestoneId: string) => Promise<void>;
}

export const MilestonesScreen: React.FC<MilestonesScreenProps> = ({
  project,
  allProjects,
  milestones,
  tasks,
  onBack,
  onAddMilestone,
  onEditMilestone,
  onCompleteMilestone,
}) => {
  const nowMs = useLocalNowMs();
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
  const visibleMilestones =
    activeScope === 'week' ? weekSchedule.milestones : projectMilestones;

  const progress = useMemo(
    () => calculateProjectProgress(project, milestones, tasks),
    [project, milestones, tasks]
  );

  const completedCount = projectMilestones.filter(
    (m) => m.status === MilestoneStatus.Completed
  ).length;

  return (
    <div className="mx-auto w-full max-w-2xl px-5 pb-28 pt-6 sm:px-8 lg:max-w-4xl lg:px-10 lg:pb-14 lg:pt-10">
      <header className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl tracking-tight text-[#F5F4F1]">Milestones</h1>
          <p className="mt-1 text-sm text-[#A5A3AA]">
            {project.name}
            {progress.displayPercent !== null ? `, ${progress.displayPercent}%` : ', Not started'}
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] shrink-0 rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
        >
          Back
        </button>
      </header>

      {/* Project Progress Block — keeps project's exact accent colour */}
      <section className={`${accent.heroCardClass} mb-5 rounded-[30px] p-5 sm:p-6`}>
        <p
          className={`text-xs font-bold uppercase tracking-wider ${
            isOrangeHero ? 'text-[#111114]/75' : accent.textClass
          }`}
        >
          Project progress
        </p>
        <div
          className={`mt-1 font-display text-[clamp(3rem,10vw,4.25rem)] leading-[0.9] tabular-nums ${
            isOrangeHero ? 'text-[#111114]' : 'text-[#F5F4F1]'
          }`}
        >
          {progress.displayPercent !== null ? `${progress.displayPercent}%` : 'Not started'}
        </div>
        <p
          className={`mt-2 text-sm font-medium ${
            isOrangeHero ? 'text-[#111114]/80' : 'text-[#A5A3AA]'
          }`}
        >
          {completedCount} of {projectMilestones.length} milestone
          {projectMilestones.length === 1 ? '' : 's'} completed
        </p>
      </section>

      {weekSchedule.hasSchedule && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-medium text-[#A5A3AA] tabular-nums">
            {activeScope === 'week'
              ? `This week · ${weekSchedule.weekLabel}`
              : `All ${projectMilestones.length} milestone${projectMilestones.length === 1 ? '' : 's'}`}
          </p>
          <div className="flex gap-2" role="tablist" aria-label="Milestone schedule scope">
            {(
              [
                { id: 'week', label: 'This week' },
                { id: 'all', label: 'All' },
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
                    ? 'border-[#C1F000]/60 bg-[#C1F000] text-[#111114]'
                    : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {projectMilestones.length === 0 ? (
        <div className="neon-glow-lime rounded-[28px] p-6 text-center sm:p-8">
          <p className="font-display text-lg text-[#F5F4F1]">No milestones yet</p>
          <p className="mt-1.5 text-sm text-[#A5A3AA]">Break this project into stages.</p>
        </div>
      ) : visibleMilestones.length === 0 ? (
        <div className="neon-surface rounded-[28px] p-6 text-center sm:p-8">
          <p className="font-display text-lg text-[#F5F4F1]">Nothing due this week</p>
          <p className="mt-1.5 text-sm text-[#A5A3AA]">{weekSchedule.weekLabel}</p>
        </div>
      ) : (
        <div key={`ms-${activeScope}`} className="motion-fade-up space-y-3.5">
          {visibleMilestones.map((m) => {
            const mp = calculateMilestoneProgress(m, tasks);
            const isCompleted = m.status === MilestoneStatus.Completed;
            const barColor = isCompleted ? 'bg-[#C1F000]' : 'bg-[#42C5EB]';
            const fillWidth = mp.displayPercent ?? 0;
            const dateLabel =
              m.start_date && m.target_date
                ? `${formatShortDate(m.start_date)} – ${formatShortDate(m.target_date)}`
                : m.start_date
                  ? `Starts ${formatShortDate(m.start_date)}`
                  : m.target_date
                    ? `Target ${formatShortDate(m.target_date)}`
                    : null;

            return (
              <div
                key={m.id}
                className={`${isCompleted ? 'neon-glow-lime' : 'neon-surface'} rounded-[28px] p-5 sm:p-6`}
              >
                <button
                  type="button"
                  onClick={() => onEditMilestone(m.id)}
                  className="block w-full text-left"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="font-display text-xl text-[#F5F4F1]">{m.name}</h2>
                      <p className="mt-1 text-xs font-medium text-[#A5A3AA] tabular-nums">
                        {mp.displayPercent === null && !isCompleted
                          ? 'No tasks yet'
                          : `${formatMilestoneStatus(m.status)}${
                              mp.eligibleCount > 0
                                ? ` · ${mp.completedCount}/${mp.eligibleCount} tasks`
                                : ''
                            }`}
                        {dateLabel ? ` · ${dateLabel}` : ''}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 font-display tabular-nums ${
                        mp.displayPercent !== null
                          ? `text-2xl ${isCompleted ? 'text-[#C1F000]' : 'text-[#F5F4F1]'}`
                          : 'text-sm font-sans font-semibold text-[#A5A3AA]'
                      }`}
                    >
                      {mp.label}
                    </span>
                  </div>

                  <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-[#34343C]">
                    {fillWidth > 0 && (
                      <div
                        className={`progress-fill h-full rounded-full ${barColor}`}
                        style={{ width: `${Math.max(3, Math.min(100, fillWidth))}%` }}
                      />
                    )}
                  </div>
                </button>

                {mp.readyToComplete && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-3">
                    <span className="text-xs font-bold text-[#C1F000]">All tasks done</span>
                    <button
                      type="button"
                      onClick={() => onCompleteMilestone(m.id)}
                      className="min-h-[42px] rounded-full bg-[#C1F000] px-5 text-xs font-bold text-[#111114] hover:brightness-105"
                    >
                      Complete milestone
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <button
        type="button"
        onClick={onAddMilestone}
        className="mt-6 min-h-[56px] w-full rounded-full bg-[#FF4B1F] px-6 text-base font-bold text-[#111114] shadow-[0_12px_28px_rgba(255,75,31,0.28)] transition-all hover:bg-[#FF633B]"
      >
        Add milestone
      </button>
    </div>
  );
};
