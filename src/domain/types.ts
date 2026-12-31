// Pure domain types for Trakr MVP 1 (no React or database imports)

export enum ProjectStatus {
  Active = 'active',
  Planned = 'planned',
  Paused = 'paused',
  Completed = 'completed',
  Archived = 'archived',
}

export enum AttentionRole {
  Main = 'main',
  Secondary = 'secondary',
  None = 'none',
}

export enum Priority {
  Critical = 'critical',
  High = 'high',
  Medium = 'medium',
  Low = 'low',
}

export enum MilestoneStatus {
  NotStarted = 'not_started',
  InProgress = 'in_progress',
  Completed = 'completed',
}

export enum TaskStatus {
  Todo = 'todo',
  InProgress = 'in_progress',
  Completed = 'completed',
  Cancelled = 'cancelled',
}

export enum InboxItemType {
  Idea = 'idea',
  Task = 'task',
  Proposal = 'proposal',
  Reminder = 'reminder',
}

export enum InboxProcessingStatus {
  Unprocessed = 'unprocessed',
  Converted = 'converted',
  Archived = 'archived',
}

export type ConvertedEntityType = 'task' | 'project';

export interface Project {
  id: string;
  name: string;
  description: string | null;
  desired_outcome: string;
  priority: Priority;
  status: ProjectStatus;
  attention_role: AttentionRole;
  attention_slot: 1 | 2 | null; // Stable Home slot for Secondary projects (1 = violet, 2 = lime)
  start_date: string | null; // YYYY-MM-DD
  deadline: string | null; // YYYY-MM-DD
  next_action_task_id: string | null;
  notes: string | null;
  created_at: number; // UTC epoch ms
  updated_at: number;
  completed_at: number | null;
  archived_at: number | null;
}

export interface Milestone {
  id: string;
  project_id: string;
  name: string;
  description: string | null;
  completion_criteria: string | null;
  start_date?: string | null; // YYYY-MM-DD (optional for backward compatibility)
  target_date: string | null; // YYYY-MM-DD
  sort_order: number;
  status: MilestoneStatus;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
  deleted_at: number | null;
}

export interface Task {
  id: string;
  project_id: string;
  milestone_id: string | null;
  title: string;
  description: string | null;
  priority: Priority;
  status: TaskStatus;
  sort_order: number;
  scheduled_at: string | null; // YYYY-MM-DD
  due_at: string | null; // YYYY-MM-DD
  notes: string | null;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
  deleted_at: number | null;
}

export interface InboxItem {
  id: string;
  type: InboxItemType;
  content: string;
  project_id: string | null; // optional project association during capture
  remind_at: number | null; // UTC epoch ms (saved for future Android app; shown in Inbox)
  processing_status: InboxProcessingStatus;
  converted_entity_type: ConvertedEntityType | null;
  converted_entity_id: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface ActivityRecord {
  id: string;
  entity_type: 'project' | 'milestone' | 'task' | 'inbox_item' | 'preference';
  entity_id: string;
  event_type: string;
  summary: string;
  before_json: string | null;
  after_json: string | null;
  created_at: number;
}

export interface PreferenceRecord {
  key: string;
  value: string;
  updated_at: number;
}

export interface TrakrSnapshot {
  projects: Project[];
  milestones: Milestone[];
  tasks: Task[];
  inbox_items: InboxItem[];
  activity_records: ActivityRecord[];
  preferences: PreferenceRecord[];
}

export const CANONICAL_CHECKSUM_ALGORITHM = 'canonical-trakr-v1' as const;

export interface BackupPayload {
  format_version: number;
  schema_version: number;
  exported_at: number;
  checksum_algorithm?: typeof CANONICAL_CHECKSUM_ALGORITHM;
  checksum: string;
  tables: TrakrSnapshot;
}

export const CURRENT_FORMAT_VERSION = 1;
export const CURRENT_SCHEMA_VERSION = 2;
export const DEFAULT_WEEKLY_TARGET = 6;
export const MIN_WEEKLY_TARGET = 1;
export const MAX_WEEKLY_TARGET = 50;
export const MAX_SECONDARY_PROJECTS = 2;
export const MAX_MAIN_PROJECTS = 1;

export type PreviousMainOutcome =
  | { kind: 'none' }
  | { kind: 'pause' }
  | { kind: 'secondary'; displaceSecondaryId?: string };

export type OpenTaskResolution =
  | { action: 'complete' }
  | { action: 'cancel' }
  | { action: 'leave_open' }
  | { action: 'move'; targetProjectId: string };

export interface MilestoneProgressResult {
  milestoneId: string;
  percentage: number | null; // null when no eligible tasks and not completed
  displayPercent: number | null; // rounded integer for display
  completedCount: number;
  eligibleCount: number;
  openCount: number;
  readyToComplete: boolean;
  label: string; // e.g. "40%" or "Not started" or "100%"
}

export interface ProjectProgressContributor {
  kind: 'milestone' | 'project_tasks';
  id: string;
  name: string;
  percentage: number; // 0..100 used in arithmetic mean
  displayPercent: number;
  isEmptyIncomplete: boolean;
  completedCount: number;
  eligibleCount: number;
}

export interface ProjectProgressResult {
  percentage: number | null; // exact float 0..100 or null when not measurable
  displayPercent: number | null; // rounded integer 0..100 or null
  isLifecycleCompleted: boolean;
  isMeasurable: boolean;
  explanation: string;
  contributors: ProjectProgressContributor[];
  completedMilestones: number;
  totalMilestones: number;
  completedTasks: number;
  eligibleTasks: number;
}
