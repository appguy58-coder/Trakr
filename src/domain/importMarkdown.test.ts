import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AttentionRole,
  MilestoneStatus,
  Priority,
  ProjectStatus,
  TaskStatus,
} from './types';
import {
  MARKDOWN_IMPORT_TEMPLATE,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_MILESTONES,
  MAX_IMPORT_TASKS,
  getImportDraftStats,
  hasDuplicateProjectName,
  parseProjectMarkdown,
} from './importMarkdown';
import { createEmptySnapshot } from '../data/migrations';
import { createProjectMut, importProjectFromMarkdownMut } from '../data/mutations';

test('parses the spec template into 1 project, 3 milestones, and 5 tasks with 1 completed', () => {
  const result = parseProjectMarkdown(MARKDOWN_IMPORT_TEMPLATE);
  assert.equal(result.ok, true);
  if (!result.ok) return;

  const { draft } = result;
  assert.equal(draft.name, 'Portfolio website');
  assert.equal(draft.desired_outcome, 'A live site that shows my best work');
  assert.equal(draft.description, 'Five pages');
  assert.equal(draft.priority, Priority.High);
  assert.equal(draft.start_date, '2027-01-04');
  assert.equal(draft.deadline, '2027-03-01');
  assert.equal(draft.notes, 'Ask two friends to review');

  const stats = getImportDraftStats(draft);
  assert.equal(stats.milestoneCount, 3);
  assert.equal(stats.taskCount, 5);
  assert.equal(stats.completedTaskCount, 1);
  assert.equal(stats.unassignedTaskCount, 1);

  assert.deepEqual(
    draft.milestones.map((m) => m.name),
    ['Design', 'Content', 'Launch']
  );

  // Check task ordering, defaults, and settings
  assert.equal(draft.tasks[0].title, 'Collect feedback');
  assert.equal(draft.tasks[0].milestoneIndex, null);
  assert.equal(draft.tasks[0].priority, Priority.Medium);
  assert.equal(draft.tasks[0].status, TaskStatus.Todo);

  assert.equal(draft.tasks[1].title, 'Choose a layout');
  assert.equal(draft.tasks[1].milestoneIndex, 0);
  assert.equal(draft.tasks[1].status, TaskStatus.Completed);

  assert.equal(draft.tasks[2].title, 'Write the About page');
  assert.equal(draft.tasks[2].priority, Priority.High);
  assert.equal(draft.tasks[2].due_at, '2027-01-15');
  assert.equal(draft.tasks[2].scheduled_at, null);

  assert.equal(draft.tasks[3].title, 'Add project photos');
  assert.equal(draft.tasks[3].scheduled_at, '2027-01-08');
  assert.equal(draft.tasks[3].due_at, null);

  assert.equal(draft.tasks[4].title, 'Buy a domain');
  assert.equal(draft.tasks[4].priority, Priority.Low);
  assert.equal(draft.tasks[4].milestoneIndex, 2);
});

test('accepts CRLF line endings, BOM, * bullets, uppercase X, case-insensitive keys/priorities, and escaped pipes', () => {
  const input = [
    '\uFEFF# My Project',
    'OUTCOME: Ship v1: fast & clean',
    'pRiOrItY: CRITICAL',
    '',
    '* [X] Compare A \\| B | scheduled 2027-02-01 | HIGH | due 2027-02-10',
    '## Phase 1',
    '* [x] Done step | lOw',
  ].join('\r\n');

  const result = parseProjectMarkdown(input);
  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.equal(result.draft.name, 'My Project');
  assert.equal(result.draft.desired_outcome, 'Ship v1: fast & clean');
  assert.equal(result.draft.priority, Priority.Critical);
  assert.equal(result.draft.tasks[0].title, 'Compare A | B');
  assert.equal(result.draft.tasks[0].status, TaskStatus.Completed);
  assert.equal(result.draft.tasks[0].priority, Priority.High);
  assert.equal(result.draft.tasks[0].scheduled_at, '2027-02-01');
  assert.equal(result.draft.tasks[0].due_at, '2027-02-10');
  assert.equal(result.draft.tasks[1].priority, Priority.Low);
});

test('rejects missing outcome with line number', () => {
  const result = parseProjectMarkdown('# Solo\n\n- [ ] Task one\n');
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.errors.some((e) => e.line > 0 && /outcome/i.test(e.message)));
});

test('rejects invalid calendar dates, two # headings, indented checklists, and late metadata with exact line numbers', () => {
  const input = [
    '# First project',
    'Outcome: Test errors',
    'Start: 2027-02-29',
    '## One',
    '  - [ ] Indented task',
    '- [ ] Bad due | due 2027-13-01',
    'Description: Too late',
    '# Second project',
    'Random prose line',
    '### Unsupported heading',
  ].join('\n');

  const result = parseProjectMarkdown(input);
  assert.equal(result.ok, false);
  if (result.ok) return;

  const byLine = (line: number) => result.errors.filter((e) => e.line === line);
  assert.ok(byLine(3).length >= 1, 'Expected bad start date error on line 3');
  assert.ok(byLine(5).some((e) => /indented/i.test(e.message)), 'Expected indented checklist error on line 5');
  assert.ok(byLine(6).some((e) => /due date/i.test(e.message)), 'Expected invalid due date error on line 6');
  assert.ok(byLine(7).some((e) => /before any milestone or task/i.test(e.message)), 'Expected late metadata error on line 7');
  assert.ok(byLine(8).some((e) => /only one/i.test(e.message)), 'Expected second # heading error on line 8');
  assert.ok(byLine(9).length >= 1, 'Expected unrecognized line error on line 9');
  assert.ok(byLine(10).length >= 1, 'Expected ### heading error on line 10');
});

test('rejects duplicate metadata, empty values, trailing unescaped pipe, and duplicate task settings', () => {
  const input = [
    '# Dupes',
    'Outcome: Good',
    'Outcome: Again',
    'Notes:',
    '- [ ] Empty pipe |',
    '- [ ] Two priorities | high | low',
    '- [ ] Unknown flag | urgent',
  ].join('\n');

  const result = parseProjectMarkdown(input);
  assert.equal(result.ok, false);
  if (result.ok) return;

  assert.ok(result.errors.some((e) => e.line === 3 && /duplicate/i.test(e.message)));
  assert.ok(result.errors.some((e) => e.line === 4 && /empty/i.test(e.message)));
  assert.ok(result.errors.some((e) => e.line === 5 && /pipe/i.test(e.message)));
  assert.ok(result.errors.some((e) => e.line === 6 && /duplicate priority/i.test(e.message)));
  assert.ok(result.errors.some((e) => e.line === 7 && /unknown task setting/i.test(e.message)));
});

test('enforces 200 KB, 50 milestone, and 500 task limits', () => {
  const tooLarge = `# Huge\nOutcome: Big\nNotes: ${'a'.repeat(MAX_IMPORT_BYTES)}\n`;
  const sizeRes = parseProjectMarkdown(tooLarge);
  assert.equal(sizeRes.ok, false);
  if (!sizeRes.ok) assert.ok(sizeRes.errors.some((e) => /200 KB/.test(e.message)));

  const manyMilestones = [
    '# MS',
    'Outcome: Many',
    ...Array.from({ length: MAX_IMPORT_MILESTONES + 1 }, (_, i) => `## M${i + 1}`),
  ].join('\n');
  const msRes = parseProjectMarkdown(manyMilestones);
  assert.equal(msRes.ok, false);
  if (!msRes.ok) assert.ok(msRes.errors.some((e) => e.line === MAX_IMPORT_MILESTONES + 3));

  const manyTasks = [
    '# Tasks',
    'Outcome: Many',
    ...Array.from({ length: MAX_IMPORT_TASKS + 1 }, (_, i) => `- [ ] T${i + 1}`),
  ].join('\n');
  const tRes = parseProjectMarkdown(manyTasks);
  assert.equal(tRes.ok, false);
  if (!tRes.ok) assert.ok(tRes.errors.some((e) => e.line === MAX_IMPORT_TASKS + 3));
});

test('importProjectFromMarkdownMut creates one Planned project with no role, no next action, and never auto-completes milestones', () => {
  const parsed = parseProjectMarkdown(MARKDOWN_IMPORT_TEMPLATE);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const base = createEmptySnapshot();
  const res = importProjectFromMarkdownMut(base, parsed.draft, 1_700_000_000_000);

  assert.equal(res.snapshot.projects.length, 1);
  assert.equal(res.snapshot.milestones.length, 3);
  assert.equal(res.snapshot.tasks.length, 5);

  const project = res.project;
  assert.equal(project.status, ProjectStatus.Planned);
  assert.equal(project.attention_role, AttentionRole.None);
  assert.equal(project.attention_slot, null);
  assert.equal(project.next_action_task_id, null);
  assert.equal(project.notes, 'Ask two friends to review');

  // "Design" has 1 task and it is checked ([x]); milestone must NOT be marked Completed
  const design = res.milestones.find((m) => m.name === 'Design');
  assert.ok(design);
  assert.notEqual(design.status, MilestoneStatus.Completed);
  assert.equal(design.status, MilestoneStatus.InProgress);

  // Order preserved
  assert.deepEqual(
    res.milestones.map((m) => [m.name, m.sort_order]),
    [
      ['Design', 0],
      ['Content', 1],
      ['Launch', 2],
    ]
  );

  // Completed task count
  assert.equal(res.tasks.filter((t) => t.status === TaskStatus.Completed).length, 1);

  // Unassigned task before first milestone
  const unassigned = res.tasks.find((t) => t.title === 'Collect feedback');
  assert.ok(unassigned);
  assert.equal(unassigned.milestone_id, null);

  // Duplicate name detection (case-insensitive)
  assert.equal(hasDuplicateProjectName(res.snapshot.projects, 'portfolio website'), true);
  assert.equal(hasDuplicateProjectName(res.snapshot.projects, 'Other project'), false);

  // HTML strings stay untouched as plain text
  const htmlParsed = parseProjectMarkdown(
    '# <b>HTML</b>\nOutcome: <script>alert(1)</script>\n- [ ] <img src=x onerror=alert(1)>'
  );
  assert.equal(htmlParsed.ok, true);
  if (!htmlParsed.ok) return;
  assert.equal(htmlParsed.draft.name, '<b>HTML</b>');
  assert.equal(htmlParsed.draft.desired_outcome, '<script>alert(1)</script>');
  assert.equal(htmlParsed.draft.tasks[0].title, '<img src=x onerror=alert(1)>');

  // Original snapshot not mutated
  assert.equal(base.projects.length, 0);

  // Importing a duplicate name still creates a separate new project
  const existing = createProjectMut(base, { name: 'Portfolio website', desired_outcome: 'Existing' }, 100);
  const dupImport = importProjectFromMarkdownMut(existing.snapshot, parsed.draft, 200);
  assert.equal(dupImport.snapshot.projects.length, 2);
});
