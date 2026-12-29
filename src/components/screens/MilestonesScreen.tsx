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

interface MilestonesScreenProps {
  project: Project;
  milestones: Milestone[];
  tasks: Task[];
  onBack: () => void;
  onAddMilestone: () => void;
  onEditMilestone: (milestoneId: string) => void;
  onCompleteMilestone: (milestoneId: string) => Promise<void>;
}

export const MilestonesScreen: React.FC<MilestonesScreenProps> = ({
  project,
  milestones,
  tasks,
  onBack,
  onAddMilestone,
  onEditMilestone,
  onCompleteMilestone,
}) => {
  const nowMs = useLocalNowMs();
  const [scopeOverride, setScopeOverride] = useState<'week' | 'all' | null>(null);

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
          <h1 className="font-display text-3xl tracking-tight text-[#F2F1EE]">Milestones</h1>
          <p className="mt-1 text-sm text-[#9A9AA2]">
            {project.name}
            {progress.displayPercent !== null ? `, ${progress.displayPercent}%` : ', Not started'}
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] shrink-0 rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
        >
          Back
        </button>
      </header>

      {/* Orange Project Progress Block */}
      <section className="mb-5 rounded-[28px] bg-[#FA4A21] p-6 text-[#111111]">
        <p className="text-sm font-semibold text-[#111111]">Project progress</p>
        <div className="mt-1 font-display text-[clamp(3rem,10vw,4.25rem)] leading-[0.9] tabular-nums">
          {progress.displayPercent !== null ? `${progress.displayPercent}%` : 'Not started'}
        </div>
        <p className="mt-2 text-sm font-medium text-[#111111]">
          {completedCount} of {projectMilestones.length} milestone
          {projectMilestones.length === 1 ? '' : 's'} completed
        </p>
      </section>

      {weekSchedule.hasSchedule && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-medium text-[#9A9AA2] tabular-nums">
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

      {projectMilestones.length === 0 ? (
        <div className="rounded-[28px] bg-[#1D1D21] p-8 text-center">
          <p className="font-display text-lg text-[#F2F1EE]">No milestones yet</p>
          <p className="mt-2 text-sm text-[#9A9AA2]">
            Milestones are equally weighted stages inside a project.
          </p>
        </div>
      ) : visibleMilestones.length === 0 ? (
        <div className="rounded-[28px] bg-[#1D1D21] p-8 text-center">
          <p className="font-display text-lg text-[#F2F1EE]">No milestones this week</p>
          <p className="mt-2 text-sm text-[#9A9AA2]">
            Nothing is scheduled for {weekSchedule.weekLabel}. Switch to All to review other weeks.
          </p>
        </div>
      ) : (
        <div key={`ms-${activeScope}`} className="motion-fade-up space-y-3.5">
          {visibleMilestones.map((m) => {
            const mp = calculateMilestoneProgress(m, tasks);
            const isCompleted = m.status === MilestoneStatus.Completed;
            const barColor = isCompleted ? 'bg-[#C6F21A]' : 'bg-[#53C9F0]';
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
              <div key={m.id} className="rounded-[28px] bg-[#1D1D21] p-5 sm:p-6">
                <button
                  type="button"
                  onClick={() => onEditMilestone(m.id)}
                  className="block w-full text-left"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="font-display text-xl text-[#F2F1EE]">{m.name}</h2>
                      <p className="mt-1 text-sm text-[#9A9AA2]">
                        {mp.displayPercent === null && !isCompleted
                          ? 'No tasks yet'
                          : `${formatMilestoneStatus(m.status)}${
                              mp.eligibleCount > 0
                                ? ` · ${mp.completedCount} of ${mp.eligibleCount} tasks`
                                : ''
                            }`}
                      </p>
                      {dateLabel && (
                        <p className="mt-0.5 text-xs text-[#9A9AA2] tabular-nums">{dateLabel}</p>
                      )}
                    </div>
                    <span
                      className={`shrink-0 font-display tabular-nums ${
                        mp.displayPercent !== null ? 'text-2xl text-[#F2F1EE]' : 'text-sm font-sans font-semibold text-[#9A9AA2]'
                      }`}
                    >
                      {mp.label}
                    </span>
                  </div>

                  <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-[#2A2A30]">
                    {fillWidth > 0 && (
                      <div
                        className={`progress-fill h-full rounded-full ${barColor}`}
                        style={{ width: `${Math.max(3, Math.min(100, fillWidth))}%` }}
                      />
                    )}
                  </div>
                </button>

                {mp.readyToComplete && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#2A2A30] pt-3">
                    <span className="text-sm font-medium text-[#C6F21A]">
                      All eligible tasks done. Ready to complete?
                    </span>
                    <button
                      type="button"
                      onClick={() => onCompleteMilestone(m.id)}
                      className="min-h-[42px] rounded-full bg-[#C6F21A] px-5 text-xs font-bold text-[#111111]"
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
        className="mt-6 min-h-[56px] w-full rounded-full bg-[#FA4A21] px-6 text-base font-bold text-[#111111] transition-opacity hover:opacity-95"
      >
        Add milestone
      </button>
    </div>
  );
};
