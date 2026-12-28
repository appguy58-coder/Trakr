# Trakr: Technical Specification

Owns: domain rules, progress formulas, data model, architecture. The stack in Section 15 is decided.

## 15. Technical Architecture Direction

### Architecture principles

- Offline-first local persistence is the source of truth for the initial Android release.
- UI, domain rules, repositories, persistence, and future synchronization are separate layers.
- Progress formulas and project lifecycle rules are implemented once per platform contract and covered by shared test cases.
- No AI or network service is required for core functionality.
- Avoid selecting a cross-platform framework solely to reduce code duplication; Android interaction quality and a maintainable web experience are both important.

### Decided stack

| Area | Choice |
|---|---|
| App | React Native with Expo (development builds), TypeScript in strict mode |
| Navigation | Expo Router |
| Database | SQLite through `expo-sqlite`, Drizzle ORM and migrations |
| Domain | Plain TypeScript with no React or database imports |
| Notifications | `expo-notifications`, local only |
| Backup files | `expo-file-system`, `expo-document-picker`, `expo-sharing` |
| Tests | Jest and React Native Testing Library; Maestro for device flows |

**Why:** it suits a web developer reviewing agent-written code, and the TypeScript domain layer can be reused by the MVP 3 web app. The trade-off is slightly less native control than Kotlin.

Use current stable versions at setup and lock them. The T01 spike must verify durable writes and reminders after a device restart on a real Android phone. The web UI approach is decided before MVP 3.

### Logical layers

| Layer | Responsibility |
|---|---|
| UI | Screens, components, navigation, accessibility, responsive behavior |
| Domain | Project lifecycle, attention-role constraints, progress calculations, planning rules |
| Data | Local database, repositories, transactions, migrations |
| Sync (later) | Outbox/queue, remote API, conflict detection and resolution |
| Insights | Activity history, review summaries, project-health indicators |

### Persistence and save behavior

- Use transactions for multi-entity operations.
- Persist user changes promptly; do not rely on an in-memory state as the only copy.
- Show Saved only after the local database confirms the write.
- On write failure, retain the user's input where possible, show an honest error, and provide retry.
- Test force-stop/process-death immediately after edits, during role changes, Inbox conversion, and project completion.

## 5. Project Management

### Three separate concepts: status, attention role, and priority

These fields must never be combined or represented as interchangeable options.

**Status** describes the lifecycle of a project:
- `Active`
- `Planned`
- `Paused`
- `Completed`
- `Archived`

**Attention role** describes the project's place in the current attention system:
- `Main` — the single project receiving the greatest attention.
- `Secondary` — one of up to two projects receiving controlled attention.
- `None` — the project remains in the portfolio but is not designated for current attention.

**Priority** describes relative importance and is independent of both status and attention role:
- `Critical`
- `High`
- `Medium`
- `Low`

Only `Active` projects may have an attention role of `Main` or `Secondary`. A Planned project must be explicitly activated before it can be assigned an attention role. Paused, Completed, and Archived projects always have attention role `None`.

Examples: a High-priority project can be Paused; an Active project can have no attention role; a Main project can be Medium priority.

### Portfolio limits

- There can be exactly zero or one Main project.
- There can be zero, one, or two Secondary projects.
- The two-secondary limit applies only to designated attention roles and the Home card. It does not limit the total number of projects in the portfolio.
- Any number of Active projects may have attention role `None`.
- Planned, Paused, Completed, and Archived projects remain accessible from Projects but do not occupy Home attention slots.
- The application must not silently assign or remove attention roles to satisfy a limit.

### Project fields

| Field | Purpose | Required |
|---|---|---|
| `id` | Stable unique identifier | Yes |
| `name` | Project identity | Yes |
| `description` | Context about the project | No |
| `desired_outcome` | Defines what success means | Yes |
| `priority` | Critical, High, Medium, Low (default: Medium) | Yes |
| `status` | Project lifecycle state | Yes |
| `attention_role` | Main, Secondary, None | Yes |
| `start_date` | Project start | No |
| `deadline` | Target completion date | No |
| `next_action_task_id` | Reference to the task manually designated as next action | No |
| `created_at`, `updated_at` | Audit timestamps | Yes |
| `completed_at`, `archived_at` | Lifecycle timestamps | No |

Do not store a separate free-text `next_action` alongside tasks. The next action is a reference to an existing, incomplete task belonging to the project. The user selects it. The app may suggest a task, but must not change the selection without confirmation. If the referenced task is completed, cancelled, deleted, or moved to another project, clear the reference and ask the user to select another next action; do not silently choose one.

Projects may also contain milestones, tasks, notes, and activity history.

### Main project selection and switching

- The user manually selects the Main project; the app never selects one automatically.
- Selecting a Main project requires an explicit user action and a confirmation step when another Main project already exists.
- When replacing the current Main project, offer these outcomes for the previous Main project: move to Secondary (only if a Secondary slot is available), remain Active with role None, or pause it (which also clears its attention role).
- If both Secondary slots are occupied, do not silently displace either project. Ask the user to choose which Secondary project, if any, should lose that role before assigning the previous Main project there.
- Promoting a Planned project requires an explicit choice to activate it first.
- The app may provide recommendations, but cannot enforce them.
- The user can remove an attention role without changing the project's Active status.

### Project lifecycle actions

Create, edit, change priority, assign/remove attention role, pause, resume, complete, archive, and restore. Archiving must not destroy project data. Restoring an Archived project clears `archived_at` and keeps task and milestone states. If it was Completed before archiving (`completed_at` is set), it returns to Completed; otherwise it returns to Active. Either way its attention role is None. Reopening a Completed project clears `completed_at`, with the earlier completion kept in history. Resuming a Paused project returns it to Active with role None; the user then chooses whether to assign an attention role.

### Completing a project

Before completion, show unfinished and in-progress tasks and ask the user how to handle them. For each, the user may mark complete, cancel, leave open in the completed project, or move it to another project. No task is silently deleted or cancelled. After confirmation, set project status to Completed, clear its attention role, set `completed_at`, and preserve all history. A completed project displays 100% completion as a lifecycle result, while retaining its pre-completion calculated progress in history. Reopening a completed project is an explicit action; it returns to Active with attention role None and preserves task states and history.

## 7. Project Hierarchy

```text
Project
├── Desired Outcome
├── Milestones
│   ├── Tasks
│   └── Completion Criteria
├── Project-level Tasks (tasks not assigned to a milestone)
├── Notes
└── Activity History

Weekly Plan
├── Weekly Objectives (up to three)
└── Scheduled Tasks
    └── Objective links (many-to-many)
```

A project is an outcome supported by milestones and tasks. A task belongs to exactly one project and may optionally belong to one milestone within that same project. A task may also support multiple Weekly Objectives without being moved out of its project. Inbox items are captured independently and may link to a task or project created from them. Focus sessions reference a task or, when no task is selected, a project.

## 8. Balancing and Prioritization System

### Attention roles

- **Main:** zero or one Active project, manually selected by the user.
- **Secondary:** up to two Active projects, manually selected by the user.
- **No attention role:** all other projects, including any number of additional Active projects.
- **Backlog:** represented by Planned projects, not a separate attention role.

The Main and Secondary roles express attention allocation, not project importance or lifecycle status. Priority remains a separate field. The Home card displays the Main project and up to two Secondary projects; the Projects library remains the complete portfolio.

### Recommendations

The app may help evaluate importance, potential impact, urgency, effort, and alignment with broader goals. It must explain the reasons behind a recommendation and wait for the user's action. It must never silently change project status, priority, attention role, schedule, or next action.

### Switching projects

When the user selects a new Main project, confirm the previous Main project's outcome: Secondary (if a slot is available), Active with no role, or Paused. If both Secondary slots are occupied, ask the user which project to remove from Secondary before assigning that slot. The whole role change must be committed atomically so that the account never has two Main projects. No project data is deleted by role changes.

## 9. Progress Tracking Rules

Progress must be deterministic, explainable, and derived from work records rather than arbitrary percentages.

### Task eligibility

- Completed tasks count as completed work.
- To do and In progress tasks count as incomplete work.
- Cancelled tasks are excluded from both numerator and denominator.
- Reopening a completed task immediately recalculates affected progress and creates an activity record.
- A group with zero eligible tasks has no measurable task-derived percentage; it must not be treated as 0% or 100% without an explicit lifecycle state. The one exception: in project progress, an empty, incomplete milestone counts as 0% once the project has measurable work.

### Milestone progress

For a milestone with one or more eligible tasks:

`milestone progress = completed eligible tasks / total eligible tasks × 100`

For a milestone with no eligible tasks, show `Not started` until the user explicitly marks it Completed; then show 100%. A `Not started` milestone counts as 0% in project progress once the project has any measurable work. Do not offer arbitrary manual percentage entry in the initial release.

### Project progress

- If a project has milestones, calculate each milestone's progress using the rule above. Treat all milestones as equally weighted by default. Also treat all project-level tasks (tasks not assigned to a milestone) as one additional work group with the same weight as one milestone, if that group contains eligible tasks.
- A project has measurable work when it has at least one eligible task or completed milestone. Project progress is then the arithmetic mean of all milestone percentages (empty, incomplete milestones count as 0%) and the project-level task group, if it has eligible tasks. Explicitly completed empty milestones count as 100%.
- If a project has no milestones, calculate progress from all eligible project tasks using completed / total.
- If a project has no eligible tasks and no completed milestones, show `Not started` or `Not yet measurable`, not a numeric percentage.
- A Completed project displays 100% as its lifecycle state, while the last calculated pre-completion progress remains available in history.
- Do not allow milestone weights or manual progress overrides in the first release. If weighting is introduced later, it must be explicit, visible, validated, and documented.

### Examples

A project has three milestones at 100%, 40%, and 0%: project progress is 46.7% (rounded for display). If it has two milestones at 50% and 100%, plus a project-level task group at 0%, progress is 50%. If it has five milestones and only one has tasks, all completed, progress is 20%, not 100%. Cancelled tasks are excluded from task counts.

### Display rules

Always make it possible to inspect the contributing milestones/tasks and understand the displayed number. Store progress history snapshots or sufficient activity events to reconstruct changes over time. Never manufacture progress for an empty project.

## 10. Functional Requirements

### Project management

| ID | Requirement |
|---|---|
| PR-01 | A user can manually select zero or one Main project. |
| PR-02 | No more than one Main project can exist per user. |
| PR-03 | Changing the Main project requires explicit user action and a defined outcome for the previous Main project. |
| PR-04 | Up to two Active projects may be assigned Secondary attention roles. |
| PR-05 | The portfolio may contain unlimited projects with attention role None. |
| PR-06 | Status, attention role, and priority are separate fields. |
| PR-07 | Only Active projects may have Main or Secondary roles. |
| PR-08 | Planned projects require explicit activation before receiving an attention role. |
| PR-09 | Role changes never delete project data and are committed atomically. |
| PR-10 | The app may recommend changes but never applies them without user confirmation. |
| PR-11 | Project completion and reopening follow the explicit lifecycle workflow in Section 5. |

### Tasks and next action

- Each task belongs to one project and may optionally belong to one milestone in that project.
- `scheduled_at` and `due_at` are independent optional timestamps.
- The project next action is a nullable reference to an existing incomplete task in that project; the user selects it.
- Invalid next-action references are cleared when the referenced task is completed, cancelled, deleted, or moved; the app asks the user to select another.
- Task status changes update progress and activity history transactionally.

### Progress tracking

- Progress uses the formulas in Section 9 consistently on every platform.
- Cancelled tasks are excluded; reopened tasks recalculate progress.
- A project with no measurable work shows no percentage. Otherwise, empty incomplete milestones count as 0% (Section 9).
- A Completed project displays 100% while retaining historical calculated progress.

### Planning

- A Weekly Plan is identified by its start date and contains up to three Weekly Objectives.
- Objectives describe outcomes; tasks describe actions.
- A task can support multiple objectives through a many-to-many relationship.
- `scheduled_at` means intended work time; `due_at` means deadline.
- Unfinished tasks remain in their projects after a week ends and are not automatically rescheduled.
- Weekly objectives are explicitly reviewed, completed, carried forward, or closed by the user.
- Planning never silently changes project priority or attention roles.

### Inbox and reminders

- Inbox items support Idea, Task, Project Proposal, and Reminder types.
- Items can exist independently of projects.
- Conversion preserves original content and stores a source/conversion relationship to prevent duplicate conversion.
- Creating a project from an Inbox item does not automatically activate it or assign an attention role.
- MVP 1 delivers local notifications for reminders. Future reminders are rescheduled after device restart or backup restore; overdue ones show in the Inbox instead of firing all at once.
- Reminders may have an optional reminder timestamp and notification setting; notification permission and failure states must be handled honestly.

### Focus sessions

- Sessions store actual start, pause, resume, and end timestamps (or equivalent session segments).
- Paused time is excluded from elapsed focus duration.
- App termination does not invent an end timestamp.
- Interrupted sessions are recoverable and the user chooses to resume or end them.
- Task completion does not silently discard or fabricate a session outcome.

### Reliability, offline, and synchronization

- Local changes are persisted transactionally and remain available without internet.
- Core project, task, milestone, capture, planning, and review operations work offline.
- A save state is shown only after durable local persistence succeeds.
- When synchronization is introduced, local data remains authoritative for immediate interaction; pending changes are queued and visible.
- Conflicts must preserve both user versions or provide a clear resolution workflow. Naive last-write-wins must not silently discard meaningful offline edits.
- Failed sync never makes local data inaccessible.

## 11. Data Architecture

The data model is independent of UI components and supports offline-first operation. Use stable IDs (UUIDs or equivalent), UTC timestamps with local-time presentation, explicit relationships, and database transactions for multi-record changes.

### Core entities

**User / Local Profile**
- `id`, preferences, locale/time-zone preference, created/updated timestamps.
- Account and remote identity fields are optional and only needed when cloud sync is implemented.

**Project**
- `id`, `name`, `description`, `desired_outcome`, `priority`, `status`, `attention_role`, `start_date`, `deadline`, `next_action_task_id`, `created_at`, `updated_at`, `completed_at`, `archived_at`, `notes`. Projects cannot be deleted, only archived.
- Enforce one Main and at most two Secondary roles per user; role constraints must be enforced in the domain layer and transaction/database layer where supported.

**Milestone**
- `id`, `project_id`, `name`, `description`, `completion_criteria`, `target_date`, `sort_order`, `status`, timestamps, optional `completed_at`, nullable `deleted_at`.
- Initial release uses equal milestone weights; no user-configurable weight field is required.

**Task**
- `id`, `project_id`, nullable `milestone_id`, `title`, `description`, `priority`, `status`, `scheduled_at`, `due_at`, `notes`, timestamps, `completed_at`, nullable `deleted_at`.
- Validate that a milestone belongs to the same project as its task.

**Inbox Item**
- `id`, `type` (Idea, Task, Project Proposal, Reminder), `content`, optional `remind_at`, notification preference/state, `processing_status`, nullable `converted_entity_type` and `converted_entity_id`, timestamps, nullable `deleted_at`.
- Preserve original content after conversion and prevent accidental duplicate conversion.

**Weekly Plan**
- `id`, `week_start_date`, timestamps, status (Open/Reviewed/Closed).

**Weekly Objective**
- `id`, `weekly_plan_id`, `title`, optional description, `status`, `sort_order`, timestamps.

**Task–Objective Link**
- Join entity with `task_id`, `weekly_objective_id`, created timestamp. Supports many-to-many association without moving tasks between projects.

**Focus Session**
- `id`, optional `task_id`, optional `project_id`, status, `started_at`, `ended_at`, timestamps, outcome/notes. Store pause/resume segments or equivalent event records so duration excludes paused time and survives process death.

**Activity Record**
- `id`, entity type/id, event type, timestamp, and structured before/after values for meaningful changes. Avoid storing unnecessary sensitive free text.

**Project notes**
- A single `notes` text field on Project. There is no separate note entity.

### Relationships and integrity

- A user owns many projects and weekly plans.
- A project owns many milestones and tasks.
- A task belongs to exactly one project and optionally one milestone in that same project.
- A weekly plan owns up to three objectives.
- Tasks and objectives have a many-to-many relationship.
- Inbox items may reference converted entities while retaining source content.
- Focus sessions reference a task or project.
- Activity records reference the entity whose history they describe.
- Stable IDs are never reused.
- Archive and deletion use recoverable soft-delete/tombstone semantics where appropriate; permanent deletion must be an explicit user action with clear consequences.
- Multi-record operations (main-project switch, project completion, task move, Inbox conversion) must be atomic.
- Local changes must survive process death, crashes, and restarts. Database migrations must preserve user data.

### Synchronization metadata (introduced with cloud sync)

Add `sync_state`, `last_synced_at`, `server_version` or equivalent revision metadata, and tombstones. Track changes at entity/field level where practical. Do not treat device clocks as a reliable global ordering mechanism. Conflict handling must preserve offline edits and expose a resolution path; do not use blind last-write-wins for conflicting user-authored content.

## Database schema (proposed)

All tables: `id` TEXT UUID primary key, `created_at`, `updated_at` as UTC epoch milliseconds. Nullable fields are marked `?`.

| Table | Columns |
|---|---|
| project | name, description?, desired_outcome, priority, status, attention_role, start_date?, deadline?, next_action_task_id?, completed_at?, archived_at?, notes? |
| milestone | project_id FK, name, description?, completion_criteria?, target_date?, sort_order, status, completed_at?, deleted_at? |
| task | project_id FK, milestone_id? FK, title, description?, priority, status, sort_order, scheduled_at?, due_at?, notes?, completed_at?, deleted_at? |
| inbox_item | type, content, remind_at?, notification_state?, processing_status, converted_entity_type?, converted_entity_id?, deleted_at? |
| activity_record | entity_type, entity_id, event_type, before_json?, after_json? |
| preference | key, value |
| weekly_plan (MVP 2) | week_start_date, status |
| weekly_objective (MVP 2) | weekly_plan_id FK, title, description?, status, sort_order |
| task_objective (MVP 2) | task_id FK, weekly_objective_id FK |
| focus_session, focus_segment (MVP 2) | task_id?, project_id?, status, started_at, ended_at?, outcome?; segments hold session_id, start, end? |

**Constraints:** `attention_role = NONE` unless `status = ACTIVE`. At most one MAIN and two SECONDARY, checked inside the same transaction as the change. A task's milestone belongs to the task's project. A next action is an incomplete task of that project.

**Weekly target:** `preference` key `weekly_task_target`, integer 1 to 50, default 6. Weekly count = tasks now Completed, not deleted, with `completed_at` on or after Monday 00:00 local time. It is a personal target with no streaks or scores.

## APIs, authentication and security

MVP 1 has no remote API, account or sync. Keep data in app-private storage, request notification permission only when needed, and never log user content. Exported files contain personal data, so say so before export. 

API and authentication design is required before MVP 3.

**Backups (decided):** manual export to one JSON file holding `format_version`, `schema_version`, `exported_at`, a checksum and every table, including archived and soft-deleted records. It is unencrypted in MVP 1, so warn the user before export. Restore replaces all data in one transaction after validation and confirmation. Reject files from a newer schema version.

**Project notes (decided):** one optional plain-text field on the project, saved like any other edit.

**Deletion (decided):** projects are archived, never deleted. No delete action or endpoint exists for projects.

## 14. Non-Functional Requirements

### Reliability

-   No silent data loss.
-   Crash-safe persistence.
-   Consistent progress calculations.
-   Safe application upgrades.
-   Recoverable archived data.

### Performance

-   Fast homepage loading.
-   Smooth navigation.
-   Efficient handling of large project collections.
-   Background synchronization that does not block interaction.

### Accessibility

-   Readable text contrast.
-   Scalable text.
-   Accessible labels.
-   Adequate touch targets.
-   Keyboard navigation on web.

### Privacy

-   Private by default.
-   No public project feeds.
-   No unnecessary data collection.
-   User-controlled exports and account deletion.

### Offline capability

The following must work offline: - Creating projects. - Editing
projects. - Creating and editing tasks. - Completing work. - Viewing
existing data. - Capturing inbox items. - Viewing locally available
planning and review data.

Synchronization resumes when connectivity returns.
