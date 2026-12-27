# Trakr: Development Plan and QA

Owns: phases, tasks, dependencies, testing, release criteria.

## 16. MVP and Development Roadmap

The first usable release should solve the central problem on Android: manage a portfolio, manually designate one Main and up to two Secondary projects, and know what deserves attention. Web and cloud sync are later releases; the data model and domain boundaries should avoid blocking them, but the first release must not pretend they already exist.

### MVP 1 — Android core (local-first)

- Three-card Home with honest empty states.
- Projects library and create/edit project flows.
- Separate status, attention role, and priority.
- Manual Main selection and up to two Secondary roles.
- Project details, milestones, tasks, next-action task reference.
- Documented progress calculations.
- Direct capture and Inbox with conversion preservation.
- Local persistence, migrations, crash/process-death protection.
- Local notifications for Inbox reminders.
- Basic settings, accessibility, and manual export and restore of all local data.
- No cloud sync requirement and no web-release acceptance requirement.

### MVP 2 — Planning and focus

- Weekly Plans and up to three Weekly Objectives.
- Task scheduling distinct from due dates.
- Focus Mode and recoverable focus sessions.
- Review screen and meaningful-progress history.
- Informational project-health indicators.

### MVP 3 — Web and synchronization

- Responsive web application using the same product rules.
- Authentication/account only as required for sync.
- Cloud API, sync queue/outbox, conflict preservation and resolution.
- Cross-device consistency tests and visible sync status.
- User-controlled export/backup and restore across supported clients.

### MVP 4 — Refinement

- Accessibility and performance hardening.
- More detailed insights where they help decisions.
- Optional AI-assisted recommendations, always explainable and user-approved.
- No AI feature may change project status, priority, attention role, schedule, or task selection without explicit confirmation.

### Implementation milestones

| Milestone | Scope | Exit condition |
|---|---|---|
| M0 — Foundation | Domain model, lifecycle rules, attention-role constraints, task/milestone relationships, progress formulas, local persistence, migration strategy | Domain and database tests pass; no ambiguous core rule remains |
| M1 — Core experience | Home, Projects, create/edit, Project Details, milestones/tasks, next action, Inbox/direct capture | A user can manage a real portfolio offline without data loss |
| M2 — Planning and focus | Weekly objectives, task scheduling, Focus Mode, session recovery | Weekly commitments and sessions survive restart and remain understandable |
| M3 — Review | Activity history, progress changes, project-health signals, reflection | Insights are explainable and never change state automatically |
| M4 — Web and sync | Responsive web, account/API, conflict resolution, backups, cross-device tests | Same records and rules are preserved across devices and offline edits |
| M5 — Hardening | Accessibility, performance, security, recovery, release testing | All release acceptance criteria pass; no known data-loss issue remains |

## Task breakdown (MVP 1)

| ID | Task | Depends on |
|---|---|---|
| T01 | Verify the decided stack on a real Android phone | none |
| T02 | Project setup, CI, test harness | T01 |
| T03 | Domain model, lifecycle and role rules | T02 |
| T04 | Progress formulas with unit tests | T03 |
| T05 | Database, migrations, repositories, activity records | T03 |
| T06 | Design tokens and shared components | T02 |
| T07 | Projects library, create and edit | T05, T06 |
| T08 | Project Details, milestones, tasks, next action | T04, T07 |
| T09 | Home | T04, T08 |
| T10 | Quick Capture and Inbox conversion | T05, T07, T08 |
| T11 | Reminder notifications | T10 |
| T12 | Settings, export and restore | T05, T11 |
| T13 | Accessibility, offline, recovery and release testing | T09, T12 |

T01 to T05 are milestone M0. T06 to T13 are M1.

## Release criteria (MVP 1)

Every MVP 1 item in 02 Section 17 passes, tests are green, and no known data-loss defect is open.

## Testing strategy

### Testing requirements

- Unit tests for domain rules and progress formulas.
- Database tests for constraints, transactions, migrations, soft deletion, and recovery.
- UI tests for the three-card Home rule, empty states, role-switch confirmations, accessibility, and navigation.
- Offline tests for every core workflow.
- Export and restore round-trip tests, including invalid files, interrupted restores, and files from older schema versions.
- When sync is added: multi-device conflict, duplicate delivery, retry, deletion/tombstone, and interrupted-sync tests.

## Design order

1. Home — establish the exact three-card structure and the manual attention model.
2. Project Details — establish the core execution workspace and progress explanation.
3. Projects library and Create Project — make the full portfolio manageable without expanding Home.
4. Milestones and Tasks — define task relationships, next action, scheduling, and progress states.
5. Quick Capture and Inbox — make capture fast and conversion safe.
6. Planning, Focus, and Review — design after their underlying data rules are settled.
7. Responsive Web — design and implement as a later release, while preserving the product's visual and domain consistency.
