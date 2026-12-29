import { Priority, type Project, TaskStatus } from './types';
import { isValidDateOnly } from './rules';

export const MAX_IMPORT_BYTES = 200 * 1024;
export const MAX_IMPORT_MILESTONES = 50;
export const MAX_IMPORT_TASKS = 500;

export const MARKDOWN_IMPORT_TEMPLATE = `# Portfolio website
Outcome: A live site that shows my best work
Description: Five pages
Priority: high
Start: 2027-01-04
Deadline: 2027-03-01
Notes: Ask two friends to review

- [ ] Collect feedback

## Design
- [x] Choose a layout

## Content
- [ ] Write the About page | high | due 2027-01-15
- [ ] Add project photos | scheduled 2027-01-08

## Launch
- [ ] Buy a domain | low`;

export interface MarkdownImportError {
  line: number;
  message: string;
}

export interface ImportedMilestoneDraft {
  name: string;
  start_date: string | null;
  target_date: string | null;
}

export interface ImportedTaskDraft {
  title: string;
  status: TaskStatus.Todo | TaskStatus.Completed;
  priority: Priority;
  due_at: string | null;
  scheduled_at: string | null;
  milestoneIndex: number | null;
}

export interface ImportedProjectDraft {
  name: string;
  desired_outcome: string;
  description: string | null;
  priority: Priority;
  start_date: string | null;
  deadline: string | null;
  notes: string | null;
  milestones: ImportedMilestoneDraft[];
  tasks: ImportedTaskDraft[];
}

export type ParseMarkdownResult =
  | { ok: true; draft: ImportedProjectDraft }
  | { ok: false; errors: MarkdownImportError[] };

const METADATA_KEYS = ['outcome', 'description', 'priority', 'start', 'deadline', 'notes'] as const;
type MetadataKey = (typeof METADATA_KEYS)[number];

const PRIORITY_MAP = new Map<string, Priority>([
  ['critical', Priority.Critical],
  ['high', Priority.High],
  ['medium', Priority.Medium],
  ['low', Priority.Low],
]);

const PROJECT_HEADING_RE = /^# (.+)$/;
const MILESTONE_HEADING_RE = /^## (.+)$/;
const CHECKLIST_RE = /^[-*] \[([ xX])\] (.*)$/;
const METADATA_RE = /^([A-Za-z]+):(.*)$/;
const DUE_RE = /^due\s+(\S+)$/i;
const SCHEDULED_RE = /^scheduled\s+(\S+)$/i;
const START_RE = /^start\s+(\S+)$/i;
const TARGET_RE = /^target\s+(\S+)$/i;

function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Splits a task line payload on unescaped `|` characters.
 * `\|` inside a title (or segment) becomes a literal `|`.
 */
function splitTaskSegments(payload: string): { segments: string[]; trailingEscape: boolean } {
  const segments: string[] = [];
  let current = '';
  let i = 0;

  while (i < payload.length) {
    const ch = payload[i];
    if (ch === '\\' && i + 1 < payload.length && payload[i + 1] === '|') {
      current += '|';
      i += 2;
      continue;
    }
    if (ch === '|') {
      segments.push(current);
      current = '';
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }

  segments.push(current);
  return { segments, trailingEscape: false };
}

function isMetadataKey(value: string): value is MetadataKey {
  return (METADATA_KEYS as readonly string[]).includes(value);
}

/**
 * Strictly parses a Trakr Markdown project document into a validated draft
 * or a list of line-numbered errors. Never guesses or silently skips content.
 */
export function parseProjectMarkdown(rawInput: string): ParseMarkdownResult {
  if (typeof rawInput !== 'string') {
    return {
      ok: false,
      errors: [{ line: 1, message: 'Import text must be a valid Markdown string.' }],
    };
  }

  const byteLength = getUtf8ByteLength(rawInput);
  if (byteLength > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      errors: [
        {
          line: 1,
          message: `File is too large (${Math.ceil(byteLength / 1024)} KB). Maximum size is 200 KB.`,
        },
      ],
    };
  }

  const normalized = rawInput.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const errors: MarkdownImportError[] = [];

  let seenProjectHeading = false;
  let seenBody = false; // true after first ## milestone or first task line
  let projectName = '';
  let currentMilestoneIndex: number | null = null;

  const metadata: Partial<Record<MetadataKey, string>> = {};
  const milestones: ImportedMilestoneDraft[] = [];
  const tasks: ImportedTaskDraft[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const rawLine = lines[idx];

    if (rawLine.trim() === '') {
      continue;
    }

    // Reject any line with leading whitespace (including indented checklists)
    if (/^\s/.test(rawLine)) {
      if (/^\s+[-*]\s*\[[ xX]?\]/.test(rawLine)) {
        errors.push({
          line: lineNum,
          message: 'Indented checklists are not supported. Start tasks at the left margin.',
        });
      } else {
        errors.push({
          line: lineNum,
          message: 'Leading spaces or tabs are not allowed.',
        });
      }
      continue;
    }

    // Project heading (# Name) — must be exactly one, first non-blank line
    if (rawLine.startsWith('#') && !rawLine.startsWith('##')) {
      const match = PROJECT_HEADING_RE.exec(rawLine);
      if (!match || !match[1].trim()) {
        errors.push({
          line: lineNum,
          message: 'Project heading must look like "# Project name".',
        });
        seenProjectHeading = true;
        continue;
      }

      if (seenProjectHeading) {
        errors.push({
          line: lineNum,
          message: 'Only one "#" project heading is allowed per import.',
        });
        continue;
      }

      seenProjectHeading = true;
      projectName = match[1].trim();
      continue;
    }

    // If first non-blank line was not a project heading, record error once
    if (!seenProjectHeading) {
      errors.push({
        line: lineNum,
        message: 'First line must be a project heading starting with "# ".',
      });
      // Mark seen so we still validate subsequent lines cleanly
      seenProjectHeading = true;
      // Fall through so lines with other issues also get reported accurately
    }

    // Reject deeper headings (###, ####, etc.)
    if (rawLine.startsWith('###')) {
      errors.push({
        line: lineNum,
        message: 'Only "#" (project) and "##" (milestone) headings are supported.',
      });
      continue;
    }

    // Milestone heading (## Name [| start YYYY-MM-DD] [| target YYYY-MM-DD])
    if (rawLine.startsWith('##')) {
      const match = MILESTONE_HEADING_RE.exec(rawLine);
      if (!match || !match[1].trim()) {
        errors.push({
          line: lineNum,
          message: 'Milestone heading must look like "## Milestone name".',
        });
        seenBody = true;
        continue;
      }

      seenBody = true;
      if (milestones.length >= MAX_IMPORT_MILESTONES) {
        errors.push({
          line: lineNum,
          message: `Too many milestones. Maximum is ${MAX_IMPORT_MILESTONES}.`,
        });
        continue;
      }

      const { segments } = splitTaskSegments(match[1]);
      const milestoneName = segments[0].trim();
      if (!milestoneName) {
        errors.push({
          line: lineNum,
          message: 'Milestone name cannot be empty.',
        });
        continue;
      }

      let startDate: string | null = null;
      let targetDate: string | null = null;
      let msValid = true;

      for (let sIdx = 1; sIdx < segments.length; sIdx++) {
        const seg = segments[sIdx].trim();
        if (!seg) {
          errors.push({
            line: lineNum,
            message:
              'Empty milestone setting after "|". Use "\\|" to put a literal pipe in the milestone name.',
          });
          msValid = false;
          continue;
        }

        const startMatch = START_RE.exec(seg) ?? SCHEDULED_RE.exec(seg);
        if (startMatch) {
          const dateStr = startMatch[1];
          if (startDate !== null) {
            errors.push({
              line: lineNum,
              message: 'Duplicate start date on milestone.',
            });
            msValid = false;
            continue;
          }
          if (!isValidDateOnly(dateStr)) {
            errors.push({
              line: lineNum,
              message: `Invalid milestone start date "${dateStr}". Use a real YYYY-MM-DD date.`,
            });
            msValid = false;
            continue;
          }
          startDate = dateStr;
          continue;
        }

        const targetMatch = TARGET_RE.exec(seg) ?? DUE_RE.exec(seg);
        if (targetMatch) {
          const dateStr = targetMatch[1];
          if (targetDate !== null) {
            errors.push({
              line: lineNum,
              message: 'Duplicate target/due date on milestone.',
            });
            msValid = false;
            continue;
          }
          if (!isValidDateOnly(dateStr)) {
            errors.push({
              line: lineNum,
              message: `Invalid milestone target date "${dateStr}". Use a real YYYY-MM-DD date.`,
            });
            msValid = false;
            continue;
          }
          targetDate = dateStr;
          continue;
        }

        errors.push({
          line: lineNum,
          message: `Unknown milestone setting "${seg}". Allowed: start YYYY-MM-DD, scheduled YYYY-MM-DD, target YYYY-MM-DD, due YYYY-MM-DD.`,
        });
        msValid = false;
      }

      if (msValid && startDate && targetDate && startDate > targetDate) {
        errors.push({
          line: lineNum,
          message: `Milestone start date "${startDate}" cannot be after target date "${targetDate}".`,
        });
        msValid = false;
      }

      if (msValid) {
        currentMilestoneIndex = milestones.length;
        milestones.push({ name: milestoneName, start_date: startDate, target_date: targetDate });
      }
      continue;
    }

    // Task checklist (- [ ] Title or - [x] Title; * and X accepted)
    const checklistMatch = CHECKLIST_RE.exec(rawLine);
    if (checklistMatch) {
      seenBody = true;
      if (tasks.length >= MAX_IMPORT_TASKS) {
        errors.push({
          line: lineNum,
          message: `Too many tasks. Maximum is ${MAX_IMPORT_TASKS}.`,
        });
        continue;
      }

      const status =
        checklistMatch[1].toLowerCase() === 'x' ? TaskStatus.Completed : TaskStatus.Todo;
      const { segments } = splitTaskSegments(checklistMatch[2]);
      const title = segments[0].trim();

      if (!title) {
        errors.push({
          line: lineNum,
          message: 'Task title cannot be empty.',
        });
        continue;
      }

      let taskPriority: Priority = Priority.Medium;
      let hasPriority = false;
      let dueAt: string | null = null;
      let scheduledAt: string | null = null;
      let taskValid = true;

      for (let sIdx = 1; sIdx < segments.length; sIdx++) {
        const seg = segments[sIdx].trim();
        if (!seg) {
          errors.push({
            line: lineNum,
            message: 'Empty task setting after "|". Use "\\|" to put a literal pipe in the title.',
          });
          taskValid = false;
          continue;
        }

        const priorityCandidate = PRIORITY_MAP.get(seg.toLowerCase());
        if (priorityCandidate) {
          if (hasPriority) {
            errors.push({
              line: lineNum,
              message: `Duplicate priority "${seg}" on task.`,
            });
            taskValid = false;
            continue;
          }
          taskPriority = priorityCandidate;
          hasPriority = true;
          continue;
        }

        const dueMatch = DUE_RE.exec(seg);
        if (dueMatch) {
          const dateStr = dueMatch[1];
          if (dueAt !== null) {
            errors.push({
              line: lineNum,
              message: 'Duplicate "due" date on task.',
            });
            taskValid = false;
            continue;
          }
          if (!isValidDateOnly(dateStr)) {
            errors.push({
              line: lineNum,
              message: `Invalid due date "${dateStr}". Use a real YYYY-MM-DD date.`,
            });
            taskValid = false;
            continue;
          }
          dueAt = dateStr;
          continue;
        }

        const scheduledMatch = SCHEDULED_RE.exec(seg);
        if (scheduledMatch) {
          const dateStr = scheduledMatch[1];
          if (scheduledAt !== null) {
            errors.push({
              line: lineNum,
              message: 'Duplicate "scheduled" date on task.',
            });
            taskValid = false;
            continue;
          }
          if (!isValidDateOnly(dateStr)) {
            errors.push({
              line: lineNum,
              message: `Invalid scheduled date "${dateStr}". Use a real YYYY-MM-DD date.`,
            });
            taskValid = false;
            continue;
          }
          scheduledAt = dateStr;
          continue;
        }

        errors.push({
          line: lineNum,
          message: `Unknown task setting "${seg}". Allowed: critical, high, medium, low, due YYYY-MM-DD, scheduled YYYY-MM-DD.`,
        });
        taskValid = false;
      }

      if (taskValid) {
        tasks.push({
          title,
          status,
          priority: taskPriority,
          due_at: dueAt,
          scheduled_at: scheduledAt,
          milestoneIndex: currentMilestoneIndex,
        });
      }
      continue;
    }

    // Metadata key: value line (must appear before any task or milestone)
    const metaMatch = METADATA_RE.exec(rawLine);
    if (metaMatch) {
      const lowerKey = metaMatch[1].toLowerCase();
      if (isMetadataKey(lowerKey)) {
        if (seenBody) {
          errors.push({
            line: lineNum,
            message: `"${metaMatch[1]}:" must appear before any milestone or task.`,
          });
          continue;
        }
        if (metadata[lowerKey] !== undefined) {
          errors.push({
            line: lineNum,
            message: `Duplicate "${metaMatch[1]}:" line. Each project field can appear only once.`,
          });
          continue;
        }

        const value = metaMatch[2].trim();
        if (!value) {
          errors.push({
            line: lineNum,
            message: `"${metaMatch[1]}:" cannot be empty.`,
          });
          continue;
        }

        if (lowerKey === 'priority') {
          if (!PRIORITY_MAP.has(value.toLowerCase())) {
            errors.push({
              line: lineNum,
              message: `Invalid priority "${value}". Use critical, high, medium, or low.`,
            });
            continue;
          }
        } else if (lowerKey === 'start' || lowerKey === 'deadline') {
          if (!isValidDateOnly(value)) {
            errors.push({
              line: lineNum,
              message: `Invalid ${lowerKey} date "${value}". Use a real YYYY-MM-DD date.`,
            });
            continue;
          }
        }

        metadata[lowerKey] = value;
        continue;
      }
    }

    // Everything else is rejected explicitly
    errors.push({
      line: lineNum,
      message: `Unrecognized line: "${rawLine.length > 60 ? `${rawLine.slice(0, 60)}…` : rawLine}".`,
    });
  }

  if (!seenProjectHeading) {
    errors.push({
      line: 1,
      message: 'Project heading is required. Start with "# Project name".',
    });
  }

  if (!metadata.outcome) {
    // Only add missing outcome error if there wasn't already a validation error on an Outcome line
    const hasOutcomeError = errors.some((e) => /\boutcome:/i.test(e.message));
    if (!hasOutcomeError) {
      errors.push({
        line: seenProjectHeading ? Math.min(2, Math.max(1, lines.length)) : 1,
        message: 'Required "Outcome:" line is missing.',
      });
    }
  }

  if (errors.length > 0) {
    errors.sort((a, b) => a.line - b.line);
    return { ok: false, errors };
  }

  const projectPriority = metadata.priority
    ? PRIORITY_MAP.get(metadata.priority.toLowerCase()) ?? Priority.Medium
    : Priority.Medium;

  return {
    ok: true,
    draft: {
      name: projectName,
      desired_outcome: metadata.outcome!,
      description: metadata.description ?? null,
      priority: projectPriority,
      start_date: metadata.start ?? null,
      deadline: metadata.deadline ?? null,
      notes: metadata.notes ?? null,
      milestones,
      tasks,
    },
  };
}

export function getImportDraftStats(draft: ImportedProjectDraft): {
  milestoneCount: number;
  taskCount: number;
  completedTaskCount: number;
  unassignedTaskCount: number;
} {
  let completedTaskCount = 0;
  let unassignedTaskCount = 0;
  for (const task of draft.tasks) {
    if (task.status === TaskStatus.Completed) completedTaskCount++;
    if (task.milestoneIndex === null) unassignedTaskCount++;
  }
  return {
    milestoneCount: draft.milestones.length,
    taskCount: draft.tasks.length,
    completedTaskCount,
    unassignedTaskCount,
  };
}

export function hasDuplicateProjectName(projects: Project[], candidateName: string): boolean {
  const target = candidateName.trim().toLowerCase();
  if (!target) return false;
  return projects.some((p) => p.name.trim().toLowerCase() === target);
}
