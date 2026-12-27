import {
  AttentionRole,
  InboxItemType,
  MilestoneStatus,
  Priority,
  ProjectStatus,
  TaskStatus,
} from '../domain/types';

export function formatStatus(status: ProjectStatus): string {
  switch (status) {
    case ProjectStatus.Active:
      return 'Active';
    case ProjectStatus.Planned:
      return 'Planned';
    case ProjectStatus.Paused:
      return 'Paused';
    case ProjectStatus.Completed:
      return 'Completed';
    case ProjectStatus.Archived:
      return 'Archived';
  }
}

export function formatRole(role: AttentionRole): string {
  switch (role) {
    case AttentionRole.Main:
      return 'Main project';
    case AttentionRole.Secondary:
      return 'Secondary';
    case AttentionRole.None:
      return 'No role';
  }
}

export function formatRoleShort(role: AttentionRole): string {
  switch (role) {
    case AttentionRole.Main:
      return 'Main';
    case AttentionRole.Secondary:
      return 'Secondary';
    case AttentionRole.None:
      return 'None';
  }
}

export function formatPriority(priority: Priority): string {
  switch (priority) {
    case Priority.Critical:
      return 'Critical';
    case Priority.High:
      return 'High';
    case Priority.Medium:
      return 'Medium';
    case Priority.Low:
      return 'Low';
  }
}

export function formatMilestoneStatus(status: MilestoneStatus): string {
  switch (status) {
    case MilestoneStatus.NotStarted:
      return 'Not started';
    case MilestoneStatus.InProgress:
      return 'In progress';
    case MilestoneStatus.Completed:
      return 'Completed';
  }
}

export function formatTaskStatus(status: TaskStatus): string {
  switch (status) {
    case TaskStatus.Todo:
      return 'To do';
    case TaskStatus.InProgress:
      return 'In progress';
    case TaskStatus.Completed:
      return 'Completed';
    case TaskStatus.Cancelled:
      return 'Cancelled';
  }
}

export function formatInboxType(type: InboxItemType): string {
  switch (type) {
    case InboxItemType.Idea:
      return 'Idea';
    case InboxItemType.Task:
      return 'Task';
    case InboxItemType.Proposal:
      return 'Project proposal';
    case InboxItemType.Reminder:
      return 'Reminder';
  }
}

export function formatShortDate(dateStr: string | null): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
}

export function formatRelativeDate(ts: number): string {
  const now = new Date();
  const target = new Date(ts);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const dayDiff = Math.round((startToday - startTarget) / 86400000);
  if (dayDiff === 0) return 'today';
  if (dayDiff === 1) return 'yesterday';
  if (dayDiff > 1 && dayDiff < 7) {
    return target.toLocaleDateString(undefined, { weekday: 'long' });
  }
  return target.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const day = formatRelativeDate(ts);
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (day === 'today' || day === 'yesterday') {
    return `${day}, ${time}`;
  }
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${time}`;
}

export function toDatetimeLocalValue(ts: number | null): string {
  if (ts === null) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
