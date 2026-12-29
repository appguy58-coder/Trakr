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
import { getSecondaryProjects } from '../../domain/rules';
import { formatPriority, formatRoleShort, formatStatus } from '../../utils/format';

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

  const secondarySlotById = useMemo(() => {
    const map = new Map<string, number>();
    const ordered = getSecondaryProjects(projects);
    ordered.forEach((p, idx) => {
      map.set(p.id, p.attention_slot ?? idx + 1);
    });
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
        <h1 className="font-display text-3xl tracking-tight text-[#F2F1EE]">Projects</h1>
        <button
          type="button"
          onClick={() => {
            setShowSearch((prev) => !prev);
            if (showSearch) setQuery('');
          }}
          className="flex min-h-[44px] items-center gap-2 rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E]"
        >
          {showSearch ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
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
            className="min-h-[48px] flex-1 rounded-[20px] border border-[#6A6A74] bg-[#1D1D21] px-4 text-sm text-[#F2F1EE] placeholder:text-[#9A9AA2]"
          />
          <select
            aria-label="Sort projects"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'attention' | 'priority' | 'updated')}
            className="min-h-[48px] rounded-[20px] border border-[#6A6A74] bg-[#1D1D21] px-4 text-sm text-[#F2F1EE]"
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
              className={`min-h-[44px] whitespace-nowrap rounded-full px-5 text-sm font-semibold transition-colors ${
                active
                  ? 'bg-[#F2F1EE] text-[#111111]'
                  : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#36363E]'
              }`}
            >
              {tab.label}
              {count > 0 && <span className="ml-1.5 tabular-nums opacity-80">{count}</span>}
            </button>
          );
        })}
      </div>

      {/* Project list */}
      {filtered.length === 0 ? (
        <div key={`empty-${statusFilter}`} className="motion-fade-up rounded-[28px] bg-[#1D1D21] p-8 text-center">
          <p className="font-display text-lg text-[#F2F1EE]">
            No {formatStatus(statusFilter).toLowerCase()} projects
          </p>
          <p className="mx-auto mt-2 max-w-sm text-sm text-[#9A9AA2]">
            {query.trim()
              ? 'No projects matched your search in this status group.'
              : statusFilter === ProjectStatus.Active
                ? 'Create your first project with a clear desired outcome to get started.'
                : `Projects marked ${formatStatus(statusFilter)} will appear here.`}
          </p>
        </div>
      ) : (
        <div key={`list-${statusFilter}-${sortBy}`} className="motion-fade-up grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {filtered.map((project) => {
            const prog = calculateProjectProgress(project, milestones, tasks);
            const isMain = project.attention_role === AttentionRole.Main;
            const slot = secondarySlotById.get(project.id);
            const barColor = isMain
              ? 'bg-[#111111]'
              : slot === 1
                ? 'bg-[#8B6BFF]'
                : slot === 2
                  ? 'bg-[#C6F21A]'
                  : 'bg-[#53C9F0]';

            const roleLabel =
              project.attention_role !== AttentionRole.None
                ? `${formatRoleShort(project.attention_role)} · `
                : '';

            return (
              <button
                key={project.id}
                type="button"
                onClick={() => onOpenProject(project.id)}
                className={`flex min-h-[132px] w-full flex-col justify-between rounded-[28px] p-5 text-left transition-transform active:scale-[0.99] sm:p-6 ${
                  isMain
                    ? 'bg-[#FA4A21] text-[#111111] hover:brightness-105'
                    : 'bg-[#1D1D21] text-[#F2F1EE] hover:bg-[#24242A]'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-medium ${
                        isMain ? 'text-[#111111]/85' : 'text-[#9A9AA2]'
                      }`}
                    >
                      {roleLabel}
                      {formatPriority(project.priority)} priority
                    </p>
                    <h2
                      className={`mt-1 truncate font-display text-xl leading-tight ${
                        isMain ? 'text-[#111111]' : 'text-[#F2F1EE]'
                      }`}
                    >
                      {project.name}
                    </h2>
                  </div>
                  <span
                    className={`shrink-0 font-display text-2xl tabular-nums ${
                      isMain ? 'text-[#111111]' : 'text-[#F2F1EE]'
                    }`}
                  >
                    {prog.displayPercent !== null ? `${prog.displayPercent}%` : '—'}
                  </span>
                </div>

                <div className="mt-4">
                  {prog.displayPercent !== null ? (
                    <div
                      className={`h-2.5 w-full overflow-hidden rounded-full ${
                        isMain ? 'bg-[#FDE1D5]/80' : 'bg-[#2A2A30]'
                      }`}
                    >
                      <div
                        className={`progress-fill h-full rounded-full ${barColor}`}
                        style={{ width: `${Math.max(3, Math.min(100, prog.displayPercent))}%` }}
                      />
                    </div>
                  ) : (
                    <p className={`text-xs font-medium ${isMain ? 'text-[#111111]/85' : 'text-[#9A9AA2]'}`}>
                      Not started
                    </p>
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
          className="min-h-[54px] flex-1 rounded-full bg-[#2A2A30] px-6 text-base font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E]"
        >
          New project
        </button>
        <button
          type="button"
          onClick={onImportProject}
          className="min-h-[54px] flex-1 rounded-full bg-[#1D1D21] px-6 text-base font-semibold text-[#F2F1EE] transition-colors hover:bg-[#2A2A30]"
        >
          Import
        </button>
      </div>
    </div>
  );
};
