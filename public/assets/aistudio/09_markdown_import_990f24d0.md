# Trakr: Markdown Project Import

## Goal

Create a whole new project, with milestones and tasks, from one `.md` file or pasted text. Manual creation stays. Build this after F01 to F03 and F14 in `08`.

## Template

```markdown
# Portfolio website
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
- [ ] Buy a domain | low
```

## Rules

| Line | Meaning |
|---|---|
| `# Name` | Project name. Exactly one, first |
| `Outcome:` | Required |
| `Description:`, `Priority:`, `Start:`, `Deadline:`, `Notes:` | Optional, one line each, before any task or milestone |
| `## Name` | Milestone, in file order |
| `- [ ] Title` / `- [x] Title` | To do / completed task |
| `\| high`, `\| due DATE`, `\| scheduled DATE` | Optional task settings, any order |

- Tasks before the first `##` have no milestone.
- Priorities: `critical`, `high`, `medium`, `low`. Default `medium`.
- Dates: `YYYY-MM-DD`, and must be real dates.
- Accept blank lines, `*` for `-`, `X` for `x`, any letter case in keys and priorities, and Windows line endings.
- Reject everything else, including indented checklists, with the line number. Never guess.
- A `|` inside a title is written `\|`.
- Limits: 200 KB, 50 milestones, 500 tasks.

## Result

- Always a new project: status `planned`, no attention role, no next action.
- A milestone with every task checked is not marked completed; the user confirms it.
- Warn if the name already exists, and allow continuing.

## Screens

1. **Projects:** "Import" beside "New project".
2. **Import:** choose a file or paste, plus "Copy template". List all errors with line numbers.
3. **Preview:** view only. Project fields, milestones, tasks and counts, then "Create project" or "Cancel".

Use the flat card style from the other screens.

## Build

| ID | Task | Done when |
|---|---|---|
| I01 | Pure parser in `src/domain/importMarkdown.ts`, returning a draft or errors | Tests pass |
| I02 | One mutation that builds the whole snapshot using `createProjectMut`, `createMilestoneMut` and `createTaskMut` | One `commit`, all or nothing |
| I03 | Import and preview screens | Keyboard and phone widths work |
| I04 | End-to-end checks | Cases below pass |

## Test cases

- The template above gives 1 project, 3 milestones and 5 tasks, 1 of them completed.
- Missing outcome, bad date, two `#` headings or an indented task: error with line number, nothing saved.
- A failed save keeps the preview open.
- Text containing HTML is shown as plain text.
