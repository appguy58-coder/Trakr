# Trakr — Codebase Improvement Report

**Prepared from:** `untitled-dec-27-2026-1-00-59-pm.zip`  
**Review type:** Static source-code and product-specification review  
**Purpose:** Give the coding agent a concrete, evidence-based list of defects and improvement opportunities in the existing Trakr web application.

---

## Instructions for the coding agent

Use this report as a review and remediation brief, not as permission to redesign or rewrite the application wholesale.

1. Inspect each referenced implementation in the current repository before changing it. Line numbers are starting points and may shift.
2. Preserve existing product behaviour unless a finding explicitly calls for a change.
3. Prefer focused fixes over broad refactors. Keep domain rules separate from UI and persistence.
4. Do not silently discard, reset, or overwrite user data. Storage and backup changes must be backward-compatible and tested against existing data.
5. Add regression tests for corrected behaviour. Do not claim a finding is fixed until the relevant test or manual verification has been performed.
6. If the code and product documents disagree, follow the current platform/product decisions below and flag any remaining ambiguity rather than inventing behaviour.
7. Report the files changed, the reason for each change, tests run, results, and any remaining limitations.

## Current product and platform decisions

These decisions supersede older platform assumptions in the bundled documents where they conflict:

- This codebase is the **desktop/PC-focused web application and PWA**.
- The web application remains React + TypeScript + Vite, with local-first/offline-capable storage.
- A separate future Android application will be built natively with Kotlin.
- **The web application must not implement notifications.** Remove browser notification permission requests, browser notifications, scheduled reminder checks, notification settings, notification-specific service-worker behaviour, and notification-only state. Preserve useful concepts such as task due dates and reminder/capture text only where they have independent product value and are not coupled to browser notifications.
- Do not migrate this web codebase to React Native, Expo, SQLite, or a native Android architecture.
- Do not add a backend, accounts, cloud sync, or other infrastructure speculatively.

The bundled specifications still describe an Android/Expo-first product and browser/native notification behaviour in several places. Those are historical requirements, not instructions for this web codebase where they conflict with the decisions above.

## Review confidence

This report is based on static inspection of the supplied source archive and its bundled product, UX, technical, and development documents. The archive did not include installed dependencies, and no production build or test suite was executed during this review. Therefore:

- **Confirmed from source** means the relevant behaviour is directly visible in the implementation.
- **Likely defect / risk** means the implementation creates a credible failure mode that needs a regression test or runtime reproduction.
- **Improvement opportunity** means the code can be made more robust or the experience better; it is not necessarily a user-facing bug today.

Do not present static findings as runtime-tested failures.

---

# Findings

## 1. IndexedDB and localStorage can diverge, allowing stale data to win

**Priority:** Critical  
**Confidence:** Confirmed recovery gap; stale-data loss is a likely failure mode.  
**Location:** `src/data/storage.ts`, especially `loadSnapshot()` (lines 37–82) and `saveSnapshotAtomic()` (lines 89–108).

**Current behaviour**

- IndexedDB is read first.
- localStorage is used only when opening/reading IndexedDB throws.
- If IndexedDB opens successfully but contains no snapshot, `loadSnapshot()` returns an empty snapshot without checking whether localStorage contains a newer fallback copy (lines 66–71).
- If an IndexedDB write fails, `saveSnapshotAtomic()` writes the snapshot to localStorage and resolves successfully (lines 102–108).
- There is no revision number or deterministic reconciliation rule to establish which copy is newest.

**Why this needs improvement**

A fallback write can succeed while an older IndexedDB copy remains. On a later launch, IndexedDB may become readable again and its stale snapshot will be selected. An empty IndexedDB store can also mask an existing localStorage backup. Either case can make recently saved work appear to disappear.

**Recommended improvement**

- Define an explicit recovery policy for the two stores.
- Add a monotonically increasing snapshot revision (or equivalent reliable version metadata) to persisted envelopes.
- On load, inspect both stores when possible and select/reconcile the newest valid snapshot rather than treating an empty primary store as authoritative.
- Preserve a valid fallback copy until the primary copy is confirmed current.
- Make the selected source and recovery outcome explicit internally so the UI can communicate recovery when appropriate.
- Ensure future-schema errors still surface; do not replace unsupported data with an empty snapshot.
- Close IndexedDB connections on every success and failure path.

**Acceptance criteria**

- A newer localStorage fallback is never replaced by an older IndexedDB snapshot.
- An empty IndexedDB store does not cause an existing valid fallback snapshot to be ignored.
- Corrupt, unavailable, older, and future-version copies have deterministic, non-destructive handling.
- Tests cover primary success, primary unavailable, primary empty + fallback populated, primary stale + fallback newer, malformed fallback, and migration rewrite failure.

## 2. Concurrent commits can overwrite newer user changes

**Priority:** Critical  
**Confidence:** Likely defect based on current state/commit architecture.  
**Location:** `src/App.tsx`, `commit()` (lines 250–269) and mutation call sites throughout the component; `src/data/mutations.ts`.

**Current behaviour**

Most handlers build a complete next snapshot from the React `snapshot` value captured by that render, then call `commit(next)`. `commit()` asynchronously writes the whole snapshot and updates React state only after the write completes.

**Why this needs improvement**

Two actions made close together can both derive snapshots from the same old state. If both writes complete, the later write can erase the other action's change. IndexedDB transaction atomicity does not prevent this because the full snapshots were already constructed from stale application state before either transaction began. The same pattern can affect retrying an old pending snapshot after a newer action has been made.

**Recommended improvement**

- Centralise mutations in a serialized commit pipeline that applies each mutation to the latest committed snapshot, rather than accepting precomputed full snapshots built from potentially stale React state.
- Keep persistence ordering and UI state updates in the same pipeline.
- Define what happens when a save fails while later mutations are requested; do not silently apply a stale retry over newer state.
- Consider multi-tab coordination/revision checks. If multi-tab editing is intentionally unsupported, detect or document the limitation rather than allowing silent last-writer-wins loss.

**Acceptance criteria**

- Two rapid independent mutations both survive regardless of write completion order.
- A failed save followed by another edit cannot be overwritten by retrying the older snapshot.
- Restore, role changes, task completion, and preference changes use the same safe commit mechanism.
- Tests simulate overlapping commits and delayed/rejected persistence.

## 3. Task creation and movement do not validate that the destination project exists

**Priority:** High  
**Confidence:** Confirmed missing validation in the mutation layer.  
**Location:** `src/data/mutations.ts`, `createTaskMut()` (lines 606–624) and `updateTaskMut()` (around lines 697–732).

**Current behaviour**

`createTaskMut()` validates that a supplied milestone belongs to the supplied project, but it does not first verify that the project exists or is in a state that permits task creation. `updateTaskMut()` similarly derives a destination project ID and validates the milestone relationship without independently confirming the destination project exists.

**Why this needs improvement**

The UI may normally pass valid project IDs, but the mutation layer is the domain boundary and can be called by other flows, tests, restored data, or future screens. Invalid references can create orphan tasks or move a task to a nonexistent/ineligible project.

**Recommended improvement**

- Validate that the project exists before creating or moving a task.
- Define and enforce eligible project lifecycle states for task creation/movement (for example, prevent adding work to archived/completed projects unless the product explicitly allows it).
- Validate the destination project before changing the task's `project_id`.
- Keep milestone ownership validation and next-action reconciliation in the same mutation.

**Acceptance criteria**

- Creating or moving a task to a nonexistent project is rejected with a domain error.
- Lifecycle restrictions are explicit and tested.
- Moving a task clears or updates invalid milestone and next-action references without leaving orphan relationships.

## 4. Inbox capture accepts invalid project associations

**Priority:** High  
**Confidence:** Confirmed missing validation.  
**Location:** `src/data/mutations.ts`, `createInboxItemMut()` (lines 940–979).

**Current behaviour**

The optional `project_id` is copied directly into the new Inbox item (line 958). There is no check that the project exists or is eligible for association.

**Why this needs improvement**

An Inbox item can end up pointing to a nonexistent, archived, or otherwise invalid project. That can create broken navigation and inconsistent conversion/association behaviour later.

**Recommended improvement**

- Validate a non-null project association before creating the Inbox item.
- Define what happens when a project is archived or deleted after an Inbox item has been associated with it.
- Apply the same rules consistently in capture, edit/association, conversion, and restore validation.

**Acceptance criteria**

- Invalid project IDs are rejected or deliberately cleared according to a documented rule.
- Valid existing associations continue to work.
- Tests cover nonexistent and ineligible projects.

## 5. Activity history does not consistently describe all state changes

**Priority:** Medium  
**Confidence:** Confirmed omissions/incomplete before-and-after records in inspected mutation paths.  
**Location:** `src/data/mutations.ts`, especially `setMainProjectMut()`, `setSecondaryProjectMut()`, `updateProjectMut()`, Inbox mutations, and task/project lifecycle mutations.

**Current behaviour**

- Main/Secondary assignment can change the roles of multiple projects, but the wrapper records an activity entry only for the target project (for example, `setMainProjectMut()`).
- `updateProjectMut()` records only the priority in its before/after JSON even when other fields such as name, description, deadline, or notes changed.
- `updateInboxReminderMut()`, `archiveInboxItemMut()`, and `deleteInboxItemMut()` update data without corresponding activity records.

**Why this needs improvement**

History can become misleading or incomplete: a displaced Main/Secondary project may change without an event, and a project edit can be described as a change even when the recorded before/after values do not show what changed. This weakens trust in any future review/history feature and makes debugging harder.

**Recommended improvement**

- Have domain mutations identify every entity whose meaningful state changed.
- Record meaningful before/after values for every affected project when roles are reassigned.
- Record the actual changed fields for edits, not a fixed priority-only payload.
- Decide which Inbox actions belong in history and apply that policy consistently.
- Avoid noisy activity for no-op updates.

**Acceptance criteria**

- Activity history accounts for all projects affected by a Main/Secondary switch.
- Before/after payloads represent the fields that actually changed.
- Archive/delete/reminder updates follow one consistent history policy.
- Tests compare final state with generated activity records and verify no duplicate/no-op events.

## 6. Inbox mutation functions silently succeed when the target item does not exist

**Priority:** Medium  
**Confidence:** Confirmed behaviour in mutation functions.  
**Location:** `src/data/mutations.ts`, `updateInboxReminderMut()` (lines 982–1003), `archiveInboxItemMut()` (1005–1018), and `deleteInboxItemMut()` (1020–1031).

**Current behaviour**

These functions map over the Inbox array and return a new snapshot even if no item matches the requested ID. They do not signal whether an item was changed, and they do not add activity history.

**Why this needs improvement**

A stale route, duplicate action, or invalid ID can appear to have succeeded even though nothing changed. This makes UI feedback and error handling unreliable.

**Recommended improvement**

- Standardise mutation outcomes: either throw a domain error for a missing target or return an explicit `{ changed: false }` result.
- Do not show a success toast when no record was changed.
- Ensure already archived/deleted/converted cases have deliberate idempotent behaviour.

**Acceptance criteria**

- Missing IDs are distinguishable from successful updates.
- Repeated actions have defined, tested behaviour.
- UI success feedback matches the actual mutation result.

## 7. Browser notification functionality remains embedded throughout the web app

**Priority:** High  
**Confidence:** Confirmed; product/platform decision requires removal.  
**Location:** `src/App.tsx` (notification imports/effect around lines 30–31 and 210–248); `src/utils/pwa.ts` (notification helpers around lines 78–96); `src/domain/types.ts` (`InboxItem` notification fields around lines 107–110); `src/components/screens/SettingsScreen.tsx`; `src/components/screens/QuickCaptureScreen.tsx`; `src/components/screens/InboxScreen.tsx`; notification-related mutation fields in `src/data/mutations.ts`; bundled PWA/service-worker output if it contains notification-specific handling.

**Current behaviour**

The web app checks browser notification permission, polls reminders every 30 seconds, and constructs browser `Notification` objects. Notification permission/state is exposed through utility functions and settings/capture/Inbox UI. Notification-only fields are stored on Inbox items.

**Why this needs improvement**

This contradicts the current product decision for the web application: browser notifications are not part of the web product. Keeping the feature creates unnecessary permission handling, UI, polling, state, and maintenance burden, and confuses the boundary between the web app and the future native Android app.

**Recommended improvement**

- Remove browser notification permission requests and notification construction from the web app.
- Remove notification settings and controls from Settings, Quick Capture, and Inbox.
- Remove notification polling and notification-specific click-through routing.
- Remove notification-only fields and types from the active web domain model and mutations where safe; add a non-destructive migration for existing stored snapshots so legacy fields are ignored/removed safely without losing Inbox content or dates that retain independent value.
- Inspect the service worker and PWA configuration for notification-specific behaviour and remove only notification-related code; preserve offline caching and installability.
- Update the bundled product/technical documents that are intended to describe the web app, or clearly label old Android notification requirements as historical/future-native requirements.

**Acceptance criteria**

- The web app never asks for notification permission and never creates browser notifications.
- No notification controls or notification settings remain in the web UI.
- No notification polling interval runs.
- Existing user data loads after migration without loss of Inbox content or unrelated dates.
- PWA installation and offline functionality continue to work.

## 8. Backup validation checks only a subset of the data model

**Priority:** High  
**Confidence:** Confirmed limitation in validator.  
**Location:** `src/domain/backup.ts`, `validateBackupJson()` (lines 49–119); `src/App.tsx`, restore flow (lines 327–334); `src/data/migrations.ts`.

**Current behaviour**

The validator checks JSON shape, version fields, required arrays, checksum, duplicate project IDs, and Main/Secondary counts. It does not comprehensively validate milestone, task, Inbox, activity, and preference records or all cross-table references. It also does not validate all project fields/enums/dates or ensure next-action and milestone references point to valid records.

**Why this needs improvement**

A JSON file can have a valid checksum and pass the current checks while containing structurally invalid records or broken relationships. A checksum detects accidental changes relative to the checksum; it does not establish that the data is valid or trustworthy. Restoring such a backup can introduce malformed state that later screens and mutations do not expect.

**Recommended improvement**

- Add a complete schema validator for every record type and enum.
- Validate unique IDs across the relevant entity collections.
- Validate foreign-key-like relationships: milestone → project, task → project/milestone, project next action → open task in that project, Inbox association/conversion references, and lifecycle/role constraints.
- Validate timestamps, date strings, nullable fields, and preference formats.
- Run validation after migration as well as before restore.
- Keep restore atomic: invalid data must not partially replace the current snapshot.
- Keep the checksum's role clear; do not treat it as a security signature.

**Acceptance criteria**

- Malformed and cross-linked-invalid backups are rejected with actionable errors.
- Valid older backups migrate and restore successfully.
- Failed restore leaves the existing snapshot unchanged.
- Tests cover every entity and important relationship, including duplicate IDs and invalid enum values.

## 9. Project and task date validation is not consistently enforced at the domain boundary

**Priority:** Medium  
**Confidence:** Needs targeted verification across all form and mutation paths.  
**Location:** `src/domain/rules.ts`, `src/data/mutations.ts`, and date inputs in `ProjectFormScreen.tsx`, `TaskEditorScreen.tsx`, and `MilestoneEditorScreen.tsx`.

**Current behaviour**

The domain model stores date-only values as strings (`YYYY-MM-DD`) for project dates, task schedule/due dates, and milestone target dates. Mutation functions normalise empty strings to `null`, but the inspected mutation paths do not consistently demonstrate strict calendar-date validation at the domain boundary.

**Why this needs improvement**

HTML date inputs constrain normal UI entry, but imported data, tests, and direct mutation calls can bypass the form. Invalid strings can then affect sorting, overdue calculations, display formatting, and backup integrity.

**Recommended improvement**

- Introduce one shared strict date-only parser/validator for `YYYY-MM-DD` values.
- Apply it to project start/deadline, task scheduled/due, and milestone target dates in mutations and backup validation.
- Decide whether a project deadline earlier than its start date is allowed; enforce only after the product rule is explicit.
- Keep date-only values separate from UTC timestamps to avoid timezone shifts.

**Acceptance criteria**

- Impossible dates and malformed strings are rejected consistently regardless of entry path.
- Valid date-only values round-trip without shifting by timezone.
- Tests include leap days, invalid month/day values, empty/null values, and date boundaries.

## 10. The save-error retry can replay an old full snapshot

**Priority:** High  
**Confidence:** Confirmed design risk in current error handling.  
**Location:** `src/App.tsx`, save error state and retry banner (lines 95–100 and 496–509).

**Current behaviour**

When a commit fails, `saveError` stores the entire pending snapshot. The Retry button later calls `commit(saveError.pending)`, replaying that exact snapshot.

**Why this needs improvement**

If another action is allowed after the failure, retrying the stored snapshot can overwrite newer work. This is a specific manifestation of the stale-snapshot problem described in Finding 2 and should be resolved by the same commit architecture, not patched independently with another snapshot copy.

**Recommended improvement**

- Tie retry to the failed mutation/operation or to a versioned pending commit in the serial commit queue.
- Prevent an older pending snapshot from replacing a newer committed revision.
- Make it clear which changes are pending and whether later actions are blocked, queued, or merged.

**Acceptance criteria**

- Retry cannot roll back a later successful edit.
- The user can reliably recover unsaved changes after storage becomes available again.
- Failure and retry behaviour is covered by tests.

## 11. Accessibility and keyboard interaction need a systematic pass

**Priority:** Medium  
**Confidence:** Improvement opportunity; requires browser/assistive-technology verification.  
**Location:** All screens and shared UI components, especially `src/components/ui/Modal.tsx`, `RoleSwitchModal.tsx`, `CompleteProjectModal.tsx`, `MobileNavPill.tsx`, and form screens.

**Current behaviour**

The source includes useful accessibility attributes in several places, but the current implementation has no visible automated accessibility test setup. Modal code should be checked for focus trapping, initial focus, focus restoration, Escape behaviour, and keyboard-only operation. Tabs, navigation, icon-only controls, form errors, and dynamic feedback should be checked consistently.

**Why this needs improvement**

Individual ARIA attributes do not guarantee a usable keyboard or screen-reader experience. The web product is desktop-focused, so keyboard navigation and focus visibility are especially important.

**Recommended improvement**

- Audit every interactive control for an accessible name, keyboard operation, visible focus, disabled state, and correct semantic element.
- Ensure dialogs trap focus while open, close appropriately, and return focus to the invoking control.
- Ensure tab-like filters implement expected keyboard behaviour or use simpler button semantics if they are not true tabs.
- Associate validation errors with fields and announce relevant save/error feedback.
- Verify colour contrast against the UX specification's 4.5:1 requirement.

**Acceptance criteria**

- Core journeys can be completed using only a keyboard.
- Dialog focus behaviour is correct.
- Screen-reader labels and error announcements are meaningful.
- Automated accessibility checks and a manual keyboard pass are recorded.

## 12. Project library filtering and discovery should be checked against the specified workflow

**Priority:** Medium  
**Confidence:** Potential UX/specification gap; verify against current UI before changing.  
**Location:** `src/components/screens/ProjectsScreen.tsx` and related project selectors.

**Current behaviour**

The UX specification calls for the complete project library to support search, status filters, sorting, and access to all lifecycle groups. The screen contains search, status tabs, and a sort control, but the full set of filter/sort behaviours and empty states should be verified against the specification and the actual interaction flow.

**Why this needs improvement**

The project library is the route to the user's full portfolio beyond the three Home slots. If filters, sorting, archived/completed access, or empty states are incomplete or unclear, the app's central portfolio model becomes harder to use as the project count grows.

**Recommended improvement**

- Verify every lifecycle status is discoverable and that search works across the intended fields.
- Verify sorting is deterministic and visibly communicated.
- Ensure filters can be reset and that zero-result states distinguish “no projects yet” from “no matches”.
- Avoid adding extra dashboard content or changing the three-card Home model.

**Acceptance criteria**

- All project lifecycle states can be reached through the library.
- Search, filters, and sort work together predictably.
- Empty and no-results states are distinct and useful.

## 13. Project activity and progress explanations should remain trustworthy as the data grows

**Priority:** Medium  
**Confidence:** Improvement opportunity; inspect actual presentation and calculations before modifying.  
**Location:** `src/domain/progress.ts`, `src/components/screens/ProjectDetailsScreen.tsx`, `src/components/screens/HomeScreen.tsx`, and activity mutation code.

**Current behaviour**

Progress is calculated from milestone/task contributors and includes explanatory data in the domain result. The UX specification requires progress to be inspectable and explainable, and explicitly rejects arbitrary productivity scores. Activity completeness is separately addressed in Finding 5.

**Why this needs improvement**

A mathematically valid percentage can still be confusing if the UI does not explain which tasks/milestones contribute, how empty milestones are treated, or why a percentage changes after moving/cancelling work. As the app is used over time, opaque progress can undermine trust in a core differentiator.

**Recommended improvement**

- Verify that each displayed progress value has an accessible explanation and uses the same eligibility rules as `src/domain/progress.ts`.
- Make empty/incomplete and completed-without-tasks states explicit rather than implying a false 0%/100% interpretation.
- Check that moving, cancelling, deleting, and completing tasks update all affected progress consistently.
- Do not introduce streaks, productivity scores, or arbitrary percentages.

**Acceptance criteria**

- Users can understand what contributes to a displayed percentage.
- Progress shown on Home, project details, and milestone views agrees with the domain calculation.
- Edge cases have unit tests and representative UI verification.

## 14. Automated verification is not yet sufficiently integrated into the project workflow

**Priority:** High  
**Confidence:** Confirmed from package scripts and test-file inventory.  
**Location:** `package.json`; `src/domain/domain.test.ts`; `src/data/mvp1.test.ts`.

**Current behaviour**

The package scripts include `dev`, `build`, `preview`, `clean`, and `lint`. The `lint` script runs `tsc --noEmit`. The two test files import `node:test` and `node:assert/strict`, and `tsx` is already present as a development dependency, so the project is already using Node's built-in test runner with TypeScript support. What is missing is a documented, convenient `test` script in `package.json`.

**Why this needs improvement**

The project contains important domain and mutation behaviour, but there is no obvious standard command for the coding agent or developer to run the tests. This makes regressions easier to miss and makes “tests passed” difficult to reproduce consistently.

**Recommended improvement**

- Expose a deterministic `test` script using the existing Node test runner and `tsx` setup (for example, a Node command that imports `tsx` and runs both test files).
- Add a watch script only if it is useful; do not introduce a new test framework without a reason.
- Ensure CI or the agent's standard verification workflow runs type-check, tests, and production build.
- Add the missing regression coverage identified in this report, especially storage recovery, commit concurrency, invalid references, backup validation, and Inbox mutation outcomes.

**Acceptance criteria**

- A documented, reproducible command runs the full test suite and exits non-zero on failure.
- Type-check, tests, and production build can be run independently.
- The coding agent reports the exact commands and results for each remediation.

## 15. Project setup and dependency hygiene need a cleanup pass

**Priority:** Low  
**Confidence:** Improvement opportunity based on package manifest.  
**Location:** `package.json`, `README.md`, and build configuration.

**Current behaviour**

The package is named `react-example` and versioned `0.0.0`. The manifest includes packages such as `@google/genai`, `dotenv`, and `express`, while the inspected client source does not show a clear runtime use for them. The README is minimal and does not provide a complete project-specific development/verification guide.

**Why this needs improvement**

Generic project metadata and unused dependencies increase maintenance and supply-chain surface, make the app look unfinished to future contributors, and make it harder to understand the intended commands and architecture.

**Recommended improvement**

- Confirm whether each dependency is used by the actual build/runtime before removing it; do not remove packages based only on a quick text search if Vite config or scripts rely on them.
- Rename the package to a Trakr-specific name and set an intentional versioning approach.
- Document install, development, type-check, test, build, preview, PWA/offline behaviour, and data/backup location at a useful level.
- Keep the lockfile aligned with any dependency changes.

**Acceptance criteria**

- No unused runtime dependencies remain without a documented reason.
- Project metadata identifies Trakr.
- A new developer/agent can install, run, verify, and build the web app using the README.

---

## 16. Milestone creation does not validate its parent project

**Priority:** High  
**Confidence:** Confirmed missing validation in the mutation layer.  
**Location:** `src/data/mutations.ts`, `createMilestoneMut()` (around lines 432–472); compare with `createTaskMut()` and the project lifecycle rules in `src/domain/rules.ts`.

**Current behaviour**

`createMilestoneMut()` checks that the milestone name is non-empty, then creates a milestone using the supplied `project_id`. It does not verify that the project exists or define whether milestones may be added to Planned, Paused, Completed, or Archived projects. Task creation and task movement have a related parent-project validation gap, partly covered by Finding 3.

**Why this needs improvement**

The mutation layer can create orphan milestones, and callers can attach new work to a project whose lifecycle state may make that action inappropriate. UI selectors are not a substitute for domain validation.

**Recommended improvement**

- Validate the parent project exists before creating a milestone.
- Define which project lifecycle states permit adding or editing milestones and tasks, then enforce the same rule in every mutation path.
- Extend Finding 3 so task creation and task movement validate both project existence and lifecycle eligibility; do not rely on milestone validation to imply project validity.

**Acceptance criteria**

- A milestone cannot be created for a nonexistent project.
- Milestone and task mutations consistently enforce the documented lifecycle policy.
- Tests cover missing, archived, completed, paused, and planned parent projects according to the chosen policy.

## 17. Inbox conversion does not fully enforce processing state and conversion integrity

**Priority:** High  
**Confidence:** Confirmed gaps in mutation guards; user-facing impact depends on the route/UI state.  
**Location:** `src/data/mutations.ts`, `convertInboxToTaskMut()` (around lines 1037–1088) and `convertInboxToProjectMut()` (around lines 1090–1140).

**Current behaviour**

- Both conversion functions check that the Inbox item exists and is not soft-deleted.
- They return the existing target when the item is marked Converted and the linked target still exists.
- If an item is Archived, conversion is not explicitly rejected.
- If an item is marked Converted but its linked task/project cannot be found, the function proceeds to create another target, potentially producing duplicate converted records.
- The mutation layer does not itself enforce that only appropriate Inbox item types can be converted to each target type.

**Why this needs improvement**

Conversion is a multi-record operation that must preserve the original capture and avoid duplicate or contradictory states. A stale link, damaged backup, or alternate caller should not turn a previously processed item into a second task/project without an explicit recovery decision.

**Recommended improvement**

- Define valid source types and processing states for each conversion action.
- Reject or explicitly recover Archived items rather than silently converting them.
- Treat a Converted item with a missing target as an integrity problem requiring an explicit recovery path; do not silently create another target.
- Keep source status, converted entity type/ID, created target, and activity history in one atomic mutation.

**Acceptance criteria**

- Each Inbox item can be converted only according to its defined type/state rules.
- Repeated conversion returns the same linked target or a clear integrity error; it never silently creates a duplicate.
- Archived items cannot be converted unless the user explicitly restores/reopens them through a defined flow.
- Tests cover repeated conversion, missing linked targets, archived items, deleted targets, and invalid source types.

## 18. Project completion changes task and milestone state without complete per-entity history

**Priority:** High  
**Confidence:** Confirmed from the completion mutation path.  
**Location:** `src/domain/rules.ts`, `applyCompleteProjectWithResolutions()` (around lines 457–530); `src/data/mutations.ts`, `completeProjectMut()` (around lines 391–430).

**Current behaviour**

Completing a project can complete, cancel, leave open, or move multiple tasks, and it reconciles milestone statuses. The returned snapshot records a `project_completed` activity entry, but the completion path does not create corresponding task activity records for tasks completed/cancelled/moved as part of that operation, nor explicit milestone activity records for milestone status changes caused by the resolutions.

**Why this needs improvement**

The project history can say that the project was completed without showing what happened to its unfinished work. This is particularly important because the product explicitly requires the user to choose the outcome for every open task and preserve meaningful history.

**Recommended improvement**

- Record each task resolution as a meaningful task activity (completed, cancelled, left open if the product considers that event meaningful, or moved with source and destination project IDs).
- Record milestone status transitions caused by those task resolutions.
- Record effects on destination projects when tasks are moved into them, and ensure the activity summary and before/after data match the actual change.
- Keep all resulting records in the same atomic snapshot mutation.

**Acceptance criteria**

- Project completion history explains what happened to each open task.
- Moved tasks are traceable from both source and destination project histories where appropriate.
- Milestone status changes caused by completion resolutions are represented accurately.
- Tests assert final project/task/milestone state against the generated activity records.

## 19. The migration layer can silently normalize malformed or incomplete snapshots into empty tables

**Priority:** Critical  
**Confidence:** Confirmed from the migration implementation; whether a user encounters it depends on the stored payload.  
**Location:** `src/data/migrations.ts`, `migrateSnapshot()` and `unwrapAndMigrateStoredData()`.

**Current behaviour**

- For the v0-to-v1 migration, missing or non-array known tables are replaced with empty arrays.
- The migration then reconstructs the snapshot from only the six known table names, dropping unknown top-level properties.
- `unwrapAndMigrateStoredData()` returns an empty snapshot for a non-object stored value rather than treating it as corrupt and preserving/recovering it.
- The migration comments claim that no table or record is dropped, but malformed table values can be replaced with empty arrays and unknown top-level data is not retained.

**Why this needs improvement**

A malformed, partially written, or unexpected stored snapshot could be interpreted as a valid empty/partial snapshot and then rewritten, masking recoverable data. This conflicts with the product's non-destructive migration and data-protection rules.

**Recommended improvement**

- Distinguish a legitimate legacy snapshot with absent optional tables from a corrupt snapshot with invalid table shapes.
- Preserve the original raw payload before attempting repair or migration.
- Reject or quarantine malformed required tables instead of replacing them with empty arrays without an explicit, documented recovery rule.
- Preserve unknown fields/tables through migrations where feasible, or explicitly version and transform them without silent loss.
- Ensure failed migration/rewrite does not overwrite the only recoverable copy.

**Acceptance criteria**

- Malformed or partially corrupted data never silently becomes an empty workspace.
- Valid legacy snapshots still migrate successfully.
- Unknown data is preserved or handled through an explicit migration decision.
- Tests cover invalid root values, missing tables, wrong table types, unknown fields, and migration rewrite failure.

## 20. Soft-deleted tasks and milestones have no visible recovery path

**Priority:** Medium  
**Confidence:** Confirmed data/UI gap; product policy needs an explicit decision.  
**Location:** `src/data/mutations.ts`, `deleteTaskMut()` and `deleteMilestoneMut()`; `src/components/screens/TasksScreen.tsx`, `MilestonesScreen.tsx`, and project details UI.

**Current behaviour**

Tasks and milestones are soft-deleted by setting `deleted_at`, and they remain in the snapshot/backup. The current screen flows do not expose a Trash/recovery view or restore mutation for these records. Deleting a milestone detaches its tasks and preserves them as project-level tasks, while deleting a task removes it from normal views.

**Why this needs improvement**

The records are retained technically but are not recoverable by the user through the interface. That creates a mismatch between soft deletion and practical recoverability, and makes accidental deletion difficult to undo.

**Recommended improvement**

- Decide explicitly whether task and milestone deletion is intended to be recoverable in the web MVP.
- If recoverable, add restore actions and define relationship restoration rules (especially for tasks whose milestone was deleted or whose project state has changed).
- If not recoverable, consider a clearly confirmed permanent-delete flow and avoid implying that soft-deleted records can be restored by the user.
- Preserve project archive/restore behaviour; this finding concerns task and milestone records only.

**Acceptance criteria**

- The product has a deliberate, documented deletion/recovery policy for tasks and milestones.
- No retained record is presented as user-recoverable unless a working recovery path exists.
- Tests cover delete, restore/permanent deletion, and relationship integrity.

## 21. Export download cleanup may revoke the generated file URL too early

**Priority:** Low  
**Confidence:** Browser-compatibility risk; verify in supported browsers.  
**Location:** `src/data/storage.ts`, `downloadJsonFile()`.

**Current behaviour**

The function creates a Blob URL, clicks a temporary download link, removes the link, and immediately revokes the Blob URL in the same synchronous call.

**Why this needs improvement**

Some browser download implementations may not have finished consuming the URL when it is revoked. This can cause inconsistent backup downloads across browsers, particularly when the file is larger or the browser delays handling the click.

**Recommended improvement**

- Verify the download flow in the supported desktop browsers.
- Revoke the Blob URL after the browser has had a reasonable opportunity to begin the download, using a safe cleanup strategy.
- Keep the current filename/content behaviour and ensure repeated exports do not leak object URLs.

**Acceptance criteria**

- Backup exports download reliably in the supported browsers.
- Blob URLs are eventually revoked without interrupting downloads.


# Product-scope gaps to keep separate from code defects

These items appear in the bundled UX/product documents but are not necessarily defects in the current web MVP. Do not implement them as part of fixing the findings above unless the product owner explicitly brings them into the current scope.

- Weekly planning and weekly objectives.
- Focus Mode and focus-session tracking.
- Review/insights screens.
- Cloud synchronization and accounts.
- Native Android application.

The report intentionally does not label these as bugs simply because they are not present in this codebase. The bundled development plan and specifications describe multiple releases, and the current task is to improve the existing web application rather than expand its feature scope.

# Suggested order for addressing findings

This is a technical ordering, not a separate project checklist:

1. **Protect existing user data:** Findings 1, 2, 8, 10, and 19.
2. **Enforce domain and conversion integrity:** Findings 3, 4, 6, 16, and 17.
3. **Remove functionality outside the web product:** Finding 7, with a safe migration for existing data.
4. **Make history and progress dependable:** Findings 5, 13, and 18.
5. **Clarify deletion/recovery and improve web usability:** Findings 9, 11, 12, 20, and 21.
6. **Improve verification and project hygiene:** Findings 14 and 15.

The coding agent should still work in small, reviewable changes and run the relevant regression tests after each group.

---

## Review limitations

- This is a static review of the supplied archive, not a live-browser usability study.
- No production build, TypeScript check, or automated test suite was run as part of this review because dependencies were not installed in the review environment.
- Findings 11–13 require further interaction-level verification before any broad UI redesign.
- Any source line references are approximate navigation aids; inspect the current file before editing.
