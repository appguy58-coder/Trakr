import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import {
  AttentionRole,
  type Milestone,
  Priority,
  type Project,
  ProjectStatus,
  type Task,
} from '../../domain/types';
import { calculateProjectProgress } from '../../domain/progress';
import { formatPriority, formatRoleShort, formatStatus } from '../../utils/format';
import { getProjectAccentTheme } from '../../utils/projectAccent';

interface ProjectsScreenProps {
  projects: Project[];
  milestones: Milestone[];
  tasks: Task[];
  onOpenProject: (projectId: string) => void;
  onCreateProject: () => void;
  onImportProject: () => void;
}

const STATUS_TABS: { id: ProjectStatus; label: string }[] = [
  { id: ProjectStatus.Active, label: 'Active' },
  { id: ProjectStatus.Planned, label: 'Planned' },
  { id: ProjectStatus.Paused, label: 'Paused' },
  { id: ProjectStatus.Completed, label: 'Completed' },
  { id: ProjectStatus.Archived, label: 'Archived' },
];

const PRIORITY_RANK: Record<Priority, number> = {
  [Priority.Critical]: 0,
  [Priority.High]: 1,
  [Priority.Medium]: 2,
  [Priority.Low]: 3,
};

const ROLE_RANK: Record<AttentionRole, number> = {
  [AttentionRole.Main]: 0,
  [AttentionRole.Secondary]: 1,
  [AttentionRole.None]: 2,
};

export const ProjectsScreen: React.FC<ProjectsScreenProps> = ({
  projects,
  milestones,
  tasks,
  onOpenProject,
  onCreateProject,
  onImportProject,
}) => {
  const [statusFilter, setStatusFilter] = useState<ProjectStatus>(ProjectStatus.Active);
  const [showSearch, setShowSearch] = useState(false);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'attention' | 'priority' | 'updated'>('attention');

  const countsByStatus = useMemo(() => {
    const map: Record<ProjectStatus, number> = {
      [ProjectStatus.Active]: 0,
      [ProjectStatus.Planned]: 0,
      [ProjectStatus.Paused]: 0,
      [ProjectStatus.Completed]: 0,
      [ProjectStatus.Archived]: 0,
    };
    for (const p of projects) map[p.status]++;
    return map;
  }, [projects]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects
      .filter((p) => p.status === statusFilter)
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.description?.toLowerCase().includes(q) ?? false) ||
          p.desired_outcome.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'priority') {
          return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.name.localeCompare(b.name);
        }
        if (sortBy === 'updated') {
          return b.updated_at - a.updated_at;
        }
        return (
          ROLE_RANK[a.attention_role] - ROLE_RANK[b.attention_role] ||
          PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
          a.name.localeCompare(b.name)
        );
      });
  }, [projects, query, sortBy, statusFilter]);

  return (
    <div className="mx-auto w-full max-w-2xl px-5 pb-28 pt-6 sm:px-8 lg:max-w-5xl lg:px-10 lg:pb-14 lg:pt-10">
      <header className="mb-5 flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl tracking-tight text-[#F5F4F1]">Projects</h1>
        <button
          type="button"
          onClick={() => {
            setShowSearch((prev) => !prev);
            if (showSearch) setQuery('');
          }}
          className="flex min-h-[44px] items-center gap-2 rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] transition-colors hover:bg-[#34343C]"
        >
          {showSearch ? <X className="h-4 w-4 text-[#42C5EB]" /> : <Search className="h-4 w-4 text-[#42C5EB]" />}
          <span>{showSearch ? 'Close' : 'Search'}</span>
        </button>
      </header>

      {showSearch && (
        <div className="motion-fade-up mb-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects by name or outcome…"
            aria-label="Search projects"
            autoFocus
            className="min-h-[48px] flex-1 rounded-[20px] border border-[#5E5E68] bg-[#1B1B20] px-4 text-sm text-[#F5F4F1] placeholder:text-[#A5A3AA] focus:border-[#42C5EB] focus:outline-none"
          />
          <select
            aria-label="Sort projects"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'attention' | 'priority' | 'updated')}
            className="min-h-[48px] rounded-[20px] border border-[#5E5E68] bg-[#1B1B20] px-4 text-sm text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
          >
            <option value="attention">Sort: Attention</option>
            <option value="priority">Sort: Priority</option>
            <option value="updated">Sort: Recently updated</option>
          </select>
        </div>
      )}

      {/* Lifecycle status filter button group */}
      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Filter projects by status">
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.id;
          const count = countsByStatus[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              onClick={() => setStatusFilter(tab.id)}
              className={`min-h-[44px] whitespace-nowrap rounded-full border px-5 text-sm font-semibold transition-colors ${
                active
                  ? tab.id === ProjectStatus.Completed
                    ? 'border-[#C1F000]/60 bg-[#C1F000] text-[#111114]'
                    : 'border-white/20 bg-[#F5F4F1] text-[#111114]'
                  : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
              }`}
            >
              {tab.label}
              {count > 0 && <span className="ml-1.5 tabular-nums opacity-75">{count}</span>}
            </button>
          );
        })}
      </div>

      {/* Project list with consistent per-project Neon accent identities */}
      {filtered.length === 0 ? (
        <div key={`empty-${statusFilter}`} className="motion-fade-up neon-surface rounded-[28px] p-8 text-center">
          <p className="font-display text-lg text-[#F5F4F1]">
            No {formatStatus(statusFilter).toLowerCase()} projects
          </p>
          <p className="mx-auto mt-1.5 max-w-xs text-sm text-[#A5A3AA]">
            {query.trim()
              ? 'No matching projects.'
              : statusFilter === ProjectStatus.Active
                ? 'Start a project to track it here.'
                : `Nothing ${formatStatus(statusFilter).toLowerCase()} yet.`}
          </p>
        </div>
      ) : (
        <div key={`list-${statusFilter}-${sortBy}`} className="motion-fade-up grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {filtered.map((project) => {
            const prog = calculateProjectProgress(project, milestones, tasks);
            const accent = getProjectAccentTheme(project, projects);
            const isMainHero = project.attention_role === AttentionRole.Main && project.status === ProjectStatus.Active;
            const roleLabel =
              project.attention_role !== AttentionRole.None
                ? `${formatRoleShort(project.attention_role)} · `
                : '';

            if (isMainHero) {
              return (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => onOpenProject(project.id)}
                  className="neon-main-gradient flex min-h-[140px] w-full flex-col justify-between rounded-[28px] p-5 text-left text-[#111114] transition-all active:scale-[0.99] hover:brightness-[1.03] sm:p-6"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#111114]/75">
                        {roleLabel}
                        {formatPriority(project.priority)}
                      </p>
                      <h2 className="mt-1 truncate font-display text-xl leading-tight text-[#111114]">
                        {project.name}
                      </h2>
                    </div>
                    <span className="shrink-0 font-display text-2xl text-[#111114] tabular-nums">
                      {prog.displayPercent !== null ? `${prog.displayPercent}%` : '—'}
                    </span>
                  </div>

                  <div className="mt-4">
                    {prog.displayPercent !== null ? (
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#FDE1D5]/70">
                        <div
                          className="progress-fill h-full rounded-full bg-[#111114]"
                          style={{ width: `${Math.max(3, Math.min(100, prog.displayPercent))}%` }}
                        />
                      </div>
                    ) : (
                      <p className="text-xs font-semibold text-[#111114]/75">Not started</p>
                    )}
                  </div>
                </button>
              );
            }

            const cardClass =
              project.attention_role === AttentionRole.Secondary && project.status === ProjectStatus.Active
                ? accent.strongGlowCardClass
                : project.status === ProjectStatus.Completed
                  ? 'neon-glow-lime'
                  : 'neon-surface hover:bg-[#222228]';

            return (
              <button
                key={project.id}
                type="button"
                onClick={() => onOpenProject(project.id)}
                className={`${cardClass} flex min-h-[140px] w-full flex-col justify-between rounded-[28px] p-5 text-left text-[#F5F4F1] transition-all active:scale-[0.99] hover:brightness-105 sm:p-6`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className={`flex items-center gap-1.5 text-xs font-semibold ${accent.textClass}`}>
                      <span className={`h-2 w-2 rounded-full ${accent.dotClass}`} aria-hidden="true" />
                      <span>
                        {roleLabel}
                        {formatPriority(project.priority)}
                      </span>
                    </p>
                    <h2 className="mt-1 truncate font-display text-xl leading-tight text-[#F5F4F1]">
                      {project.name}
                    </h2>
                  </div>
                  <span className="shrink-0 font-display text-2xl text-[#F5F4F1] tabular-nums">
                    {prog.displayPercent !== null ? `${prog.displayPercent}%` : '—'}
                  </span>
                </div>

                <div className="mt-4">
                  {prog.displayPercent !== null ? (
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#34343C]">
                      <div
                        className={`progress-fill h-full rounded-full ${accent.progressFillClass}`}
                        style={{ width: `${Math.max(3, Math.min(100, prog.displayPercent))}%` }}
                      />
                    </div>
                  ) : (
                    <p className="text-xs font-medium text-[#A5A3AA]">Not started</p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-5 flex flex-row gap-3">
        <button
          type="button"
          onClick={onCreateProject}
          className="min-h-[54px] flex-1 rounded-full bg-[#FF4B1F] px-6 text-base font-bold text-[#111114] shadow-[0_10px_24px_rgba(255,75,31,0.28)] transition-all hover:bg-[#FF633B]"
        >
          New project
        </button>
        <button
          type="button"
          onClick={onImportProject}
          className="min-h-[54px] flex-1 rounded-full border border-white/[0.08] bg-[#24242B] px-6 text-base font-semibold text-[#F5F4F1] transition-colors hover:bg-[#34343C]"
        >
          Import
        </button>
      </div>
    </div>
  );
};
