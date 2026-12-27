# Trakr: UX/UI and Functional Specification

Owns: screens, components, states, user stories, acceptance criteria. Domain rules live in 04.

## 4. Homepage Specification

### Design priority

The Home screen is the most important screen in the product. It should
feel calm, spacious, and immediately understandable.

**The homepage must contain exactly three cards.**

### Card 1: Overview

Purpose: show this week's momentum at a glance. It is one card made of two side-by-side modules.

1. **Weekly clock:** a dial split into one segment per target task, filled for each task completed since Monday 00:00 local time, with "N of T tasks" and "R left this week". R is never below 0. Beyond the target the ring stays full and the text shows the real count (for example "7 of 6"). Above 12, draw a continuous ring instead of segments.
2. **Milestones readout:** the number of Completed milestones in non-archived projects, stacked over "milestones" and "reached" at equal width, above a decorative dotted route.

The card shows no project count and does not open another screen.

### Card 2: Main Project

Purpose: visually identify the single project receiving the greatest
attention.

Display: - Project name. - Short description. - Overall progress. - Next
action. - Primary-focus indicator.

This card receives the greatest visual emphasis.

Rules: - The user manually selects the main project. - The application
may recommend changing the main project. - The application must never
silently change the main project. - Only one main project may exist at a
time.

Interaction: - Tapping the card opens the project details screen.

### Card 3: Secondary Projects

Purpose: show the two other projects currently receiving controlled
attention.

Display exactly two secondary project summaries, each showing: - Project
name. - Short description. - Progress. - Access to project details.

Rules: - The secondary-project card must never become an endless project
list. - If fewer than two secondary projects exist, show an intentional
empty state in the available space. - Access to all projects belongs in
the Projects section.

### Homepage interactions

-   Main project card → Main project details.
-   Secondary project item → Corresponding project details.
-   Add/quick-capture action → Quick capture.
-   Settings icon → Settings.

### Explicit homepage exclusions

Do not add: - Task lists. - Activity feeds. - Calendars. - Additional
project cards. - Large analytics charts. - Unrelated widgets.

## 6. Screen-by-Screen Design Brief

### Screen 01 — Home

**Purpose:** Give the user an immediate understanding of the portfolio and what deserves attention.

Structure: compact header (Trakr, an Inbox button with its unprocessed count, Settings), exactly three cards (Overview, Main Project, Secondary Projects), primary navigation, and a global quick-capture action. No task list, activity feed, calendar, chart, or extra project card. If no Main project exists, the Main Project card becomes a clear selection prompt; it must not choose one automatically. The Secondary Projects card shows up to two designated projects and intentional empty states for unused slots.

### Screen 02 — Projects

Provide access to the complete project library, grouped or filterable by lifecycle status: Active, Planned, Paused, Completed, Archived. Each item shows name, status, priority, attention role where applicable, and progress. Support search, filters, sorting, creation, and role/status actions. Do not restrict the library to the three projects shown on Home.

### Screen 03 — Create Project

Required: name and desired outcome. Optional: description, priority (defaults to Medium), start date, deadline, and initial milestones. Creation sets a status (Active or Planned) and attention role (None by default). If the user chooses Main or Secondary during creation, the project must be Active and all portfolio constraints and confirmation rules apply. Do not present “Planned” as an attention role.

### Screen 04 — Project Details

Prioritize execution. Suggested order: project header/status/priority, desired outcome, progress with an explanation of its calculation, designated next-action task, milestones, project tasks, notes, and history. Provide actions to edit, change priority, assign/remove attention role, pause/resume, complete, archive, and reopen where applicable. Clearly distinguish the next-action reference from the full task list.

### Screen 05 — Milestones

Each milestone supports name, description, completion criteria, optional target date, associated tasks, status, and ordering. Milestones can be reordered and edited. Milestone statuses are Not started, In progress, and Completed. It is In progress once any of its tasks is In progress or Completed. The user marks it Completed explicitly, and only when no task in it is To do or In progress; open tasks must first be completed, cancelled, or moved. Adding, moving in, or reopening an open task returns a Completed milestone to In progress and records this in history. When all its eligible tasks are completed, prompt "Ready to complete?" and wait for the user. Completing a milestone does not complete its project. A milestone with tasks derives progress from eligible tasks; a milestone without tasks is either Not started or explicitly Completed, not an invented partial percentage.

### Screen 06 — Tasks

Each task supports title, description, project association, optional milestone association, priority, `scheduled_at`, `due_at`, status, notes, and timestamps. Task statuses: To do, In progress, Completed, Cancelled. Scheduling and due dates are separate: `scheduled_at` is when the user intends to work; `due_at` is the deadline. Either may exist without the other. Support quick creation, reorder, one-tap completion, moving between projects, overdue views, and manual next-action selection. Moving a task must update its project/milestone relationships and clear any invalid next-action reference.

### Screen 07 — Planning

Planning is organized around a week, not a heavyweight calendar. A Weekly Plan contains up to three Weekly Objectives (outcomes the user wants to achieve) and a schedule of tasks (actions). Objectives are not tasks. A task may support more than one objective, and an objective may be supported by multiple tasks. Tasks can be scheduled for a day independently of due dates. Show workload by day and highlight overloaded days without automatically filling free time. At week end, let the user review, complete, carry forward, or close objectives. Unfinished tasks remain in the project and retain their dates until the user changes them; they do not disappear or get automatically rescheduled.

### Screen 08 — Quick Capture and Inbox

Capture must take seconds. Support direct capture into a project and a central Inbox. Inbox item types: Idea, Task, Project Proposal, Reminder. An Inbox item can exist without a project. A Reminder may have an optional `remind_at` timestamp and notification preference; ask for notification permission only when needed and explain if notifications are unavailable. Actions: convert to task, attach to an existing project, create a project from a proposal, schedule, archive, or delete. Conversion preserves the original captured text and links the resulting record to the source Inbox item; it must not create duplicate content or activate a project without explicit confirmation.

### Screen 09 — Review

Show tasks completed in the selected period, milestones completed, project progress changes, projects with no recent meaningful progress, completed projects, and a weekly reflection. Meaningful progress means a task or milestone state change that advances work, or a project completion/reopening event; editing a description or changing a cosmetic field does not reset inactivity indicators. Avoid arbitrary productivity scores and streaks.

### Screen 10 — Focus Mode

Show project, task, why the task matters, optional timer, completion, pause, and exit. Focus Mode remains useful without a timer. A session records actual start, pause, resume, and end events; elapsed time is calculated from those timestamps, excluding paused intervals. Closing or backgrounding the app must not fabricate an end time. On return, offer to resume or end an interrupted session. Completing the task ends the session only after confirmation or a clearly stated user preference. On exit, offer a simple opportunity to record progress.

### Screen 11 — Settings

Include appearance/theme, accent preferences, notifications, weekly task target (default 6, range 1 to 50), weekly planning preferences, data export/backup, synchronization (when available), account (when available), and About. Keep attention-role limits fixed at one Main and up to two Secondary; do not offer a setting that undermines the three-card Home model. Include privacy, notification, and sync status information where relevant.

### First-run and recovery states

- First launch: explain the product briefly and guide the user to create a project; do not populate fake sample data.
- No Main project: show a selection prompt and allow the user to continue using the app without one.
- No Secondary projects: preserve the two-slot card with intentional empty states.
- Failed local save: retain unsaved input where possible, show a persistent and honest error, and provide retry/recovery; never display Saved before durable persistence succeeds.
- Offline: all local core features remain available; clearly label sync as pending when sync exists.

## 12. Visual Design System

### Visual direction

Bold and modular on near-black. Home is expressive (neon glow, clock, dot shapes). Every other screen is calmer, with flat rounded cards and no glow.

### Color tokens

| Token | Color | Purpose |
|---|---|---|
| Background | `#121214` | Main background |
| Card | `#1D1D21` | Flat cards |
| Control | `#2A2A30` | Unselected pills and buttons |
| Field border | `#6A6A74` | Inputs |
| Primary text | `#F2F1EE` | Text, selected pills |
| Secondary text | `#9A9AA2` | Metadata |
| Accent orange | `#FA4A21` | Main project and primary action (Home gradient adds `#FF8A3D`) |
| On accent | `#111111` | All text on orange |
| Cyan | `#53C9F0` | Weekly clock, progress |
| Violet | `#8B6BFF` | First Secondary project |
| Lime | `#C6F21A` | Second Secondary project, milestones |
| Warning | `#D5A76C` | Attention states |
| Error | `#CE7772` | Errors |

Verify text contrast of at least 4.5:1 during implementation.

### Typography

Archivo Black for headings and large numbers, Archivo for everything else. Bundle both with the app so they work offline.

### Components

- **Home:** corner radius about 36. The Main card is an orange gradient with circles and a dot grid. Overview and Secondary modules are dark with a neon inner glow.
- **Other screens:** flat cards (radius about 28), one solid orange block for the most important content where useful, pill buttons, rounded inputs, thick progress bars.
- Touch targets of at least 48 dp. Restrained motion.

### Responsive design

**Android** - Native-feeling mobile layout. - Bottom navigation. -
Touch-friendly interactions. - System back navigation.

**Web** - Responsive desktop layout. - Persistent side navigation. -
Wider content area. - Keyboard-friendly interactions.

Both platforms must share the same visual identity and underlying
product rules. The Android core release comes first; web is a later release and cross-device consistency is not claimed until synchronization is implemented and tested.

## 13. Empty, Loading, and Error States

These states must be designed alongside the primary screens.

  -----------------------------------------------------------------------
  Situation                           Expected behavior
  ----------------------------------- -----------------------------------
  No projects                         Explain how to create the first
                                      project.

  No main project                     Prompt the user to select one.

  No secondary projects               Show an unobtrusive empty state.

  Empty inbox                         Encourage quick capture.

  No scheduled tasks                  Show a clean weekly planning state.

  Offline                             Keep core features available.

  Sync conflict                       Explain the conflict and preserve
                                      both versions where possible.

  Failed save                         Clearly communicate that changes
                                      were not safely saved.

  No review history                   Explain when meaningful insights
                                      become available.
  -----------------------------------------------------------------------

Never use fake statistics or sample projects in the actual user's
workspace.

## User stories (MVP 1)

| ID | Story | Verified in Section 17 by |
|---|---|---|
| US-01 | As a user, I create a project with a desired outcome so I know what success means. | project lifecycle, default priority |
| US-02 | As a user, I choose my Main and Secondary projects so my attention is deliberate. | manual Main, two Secondary, role change |
| US-03 | As a user, I see my focus at a glance. | three-card Home, weekly clock, contrast |
| US-04 | As a user, I break work into milestones and tasks and pick the next action. | tasks, next action, milestone rules |
| US-05 | As a user, I see progress I can inspect and trust. | progress formulas |
| US-06 | As a user, I capture ideas and reminders quickly and convert them later. | Inbox, notifications |
| US-07 | As a user, I work offline without losing data. | offline, durable save, restart |
| US-08 | As a user, I export and restore my data so a lost phone does not lose my work. | export and restore |

## Success feedback

Show Saved only after the database confirms the write. Keep success messages brief and non-blocking. Never celebrate with badges or streaks.

## Design references

Screen designs: https://claude.ai/artifact/FcZB3g27qGSy2RbYP5VU1t (the coding agent may not be able to open this link, so add exported images to the repo).

Tokens are in Section 12. No mockup files are part of this documentation set; add links here when they exist.

## 17. Acceptance Criteria

### MVP 1 — Android core release

- [ ] The user can create, edit, pause, resume, complete, reopen, archive, and restore projects.
- [ ] Status, priority, and attention role are separate concepts in the data model and UI.
- [ ] The user can manually select zero or one Main project; the app never silently selects one.
- [ ] No more than two Active projects can have Secondary roles; unlimited other projects remain in the library.
- [ ] Changing the Main project requires an explicit outcome for the previous Main project.
- [ ] The Home screen always contains exactly three cards: Overview, Main Project, Secondary Projects.
- [ ] The Main card prompts for manual selection when no Main project exists.
- [ ] The Secondary card displays no more than two designated projects and handles unused slots intentionally.
- [ ] New projects default to Medium priority.
- [ ] Restoring an archived project returns it to Completed if it was completed before archiving, otherwise to Active, with no attention role.
- [ ] Reminder notifications fire in MVP 1, survive device restart and backup restore, and overdue reminders show in the Inbox without a burst of notifications.
- [ ] The weekly clock matches completed tasks against the target, and reopening a task lowers the count.
- [ ] The weekly target defaults to 6 and can be changed in Settings.
- [ ] The Home header shows Trakr and an Inbox button with the unprocessed count.
- [ ] "This week" counts run from Monday 00:00 local time.
- [ ] A milestone whose eligible tasks are all completed prompts "Ready to complete?" and waits for confirmation.
- [ ] A milestone with open tasks cannot be marked Completed, and gaining an open task returns it to In progress.
- [ ] MVP 1 navigation shows no Planning or Review tabs.
- [ ] Small text on the Main project surface meets 4.5:1 contrast.
- [ ] Tasks belong to projects and optionally to milestones in the same project.
- [ ] Project next action references an existing incomplete task and is user-selected.
- [ ] `scheduled_at` and `due_at` work independently.
- [ ] Progress follows the formulas and empty-state rules in Section 9.
- [ ] Inbox supports Idea, Task, Project Proposal, and Reminder; conversion preserves source content and prevents accidental duplicates.
- [ ] All core features work offline.
- [ ] Saved is displayed only after durable local persistence succeeds.
- [ ] Data survives force-stop, process death, crashes, and application restarts.
- [ ] The user can export all local data to a file in a location they choose.
- [ ] Restoring that file on a clean install recovers all records and relationships.
- [ ] Restore validates the file first, requires confirmation before replacing existing data, and leaves current data unchanged if it fails.
- [ ] Project completion never silently deletes or cancels unfinished tasks.
- [ ] The Android app meets accessibility requirements for contrast, scalable text, labels, and touch targets.

### Later release acceptance

- [ ] Weekly Objectives are distinct from tasks and support many-to-many task links.
- [ ] Focus sessions recover after interruption and calculate paused time correctly.
- [ ] Project-health indicators use meaningful progress and never change project status automatically.
- [ ] Web and Android maintain consistent project data after sync is implemented.
- [ ] Offline edits, retries, duplicate delivery, and conflicts preserve user-authored data.
- [ ] Export and restore are tested across supported clients.

Do not mark web/sync acceptance criteria as satisfied by the Android-only MVP 1.
