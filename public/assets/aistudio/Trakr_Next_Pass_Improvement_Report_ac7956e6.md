# Trakr — Next-Pass Codebase Improvement Report

**Review basis:** `untitled-dec-27-2026-10-50-16-pm(1).zip`  
**Review date:** 27 December 2026  
**Review type:** Static comparison of the current source against the previous 21-finding improvement report, bundled specifications, and the current `docs/08_fixes_and_improvements` note.

## Purpose

This document replaces the previous report as the **next work brief**. It records what the current source has already improved and focuses the coding agent on what remains. It is not a request to rewrite the application.

The review did not modify application source code. The dependency installation attempt timed out, and the archive contains no `node_modules`. Therefore `npm test`, `npm run lint`, and `npm run build` were not executed. Findings below are based on source inspection unless explicitly marked as needing runtime verification.

## Product decisions to preserve

- This is the desktop/PC-focused React + TypeScript + Vite web application/PWA.
- Keep it local-first and offline-capable.
- The separate future Android application will be built natively in Kotlin.
- The web app must have **no browser notifications**, notification permissions, web push, scheduled browser reminders, or notification settings.
- Preserve reminder dates only where they have independent value for the future Android implementation.
- Do not introduce Firestore, accounts, cloud sync, React Native, Expo, or a native Android architecture into this web codebase without a separate explicit product decision.
- Firebase Hosting configuration for static deployment is not permission to add Firebase data services.

---

# 1. Work already present in the current source

Do not reimplement these items without first finding a specific remaining defect:

- `src/data/commitQueue.ts` adds a FIFO mutation and persistence queue. App mutation handlers now apply changes to the latest committed snapshot rather than routinely building whole snapshots from stale React closures.
- `src/data/mutations.ts` validates project eligibility for creating milestones/tasks and linking Inbox items. Task moves validate their destination project and milestone ownership.
- Inbox mutations now reject missing items. Inbox conversions reject archived items and broken/already-converted links instead of silently creating duplicates.
- Project completion now records activity entries for project completion and the task/milestone changes made during that operation.
- Date-only validation is used for project, task, and milestone dates, and the backup validator checks substantially more record fields and references.
- Web notification code has been removed. The v1-to-v2 migration strips legacy notification-only fields while retaining `remind_at`.
- Browser Back/Forward support and unsaved-edit handling have been added to the project, task, milestone, and Quick Capture forms.
- The shared `Modal` now implements initial focus, Tab trapping, Escape handling, and focus restoration.
- A `test` script and `src/data/fixes.test.ts` have been added.
- `firebase.json` now contains static hosting rewrites and cache headers. Internal specifications/design references are under `docs/`, outside `public/`.
- The README has been rewritten for the local-first PWA and its backup/storage policy.

Some of these are only partially addressed; see the remaining findings below.

---

# 2. Remaining findings

## P0 — Cross-tab writes can still overwrite each other

**Status:** Not resolved by the new queue.  
**Priority:** Critical — data-loss risk.  
**Confidence:** Confirmed from the current commit and storage design.  
**Locations:** `src/data/commitQueue.ts` (`replaceExternal`, `enqueue`); `src/data/storage.ts` (`saveSnapshotAtomic`); `src/App.tsx` (BroadcastChannel listener and commit setup).

### Current behaviour

The in-memory `CommitQueue` serializes changes within one tab. The app also broadcasts a revision after a successful save and reloads a newer snapshot in other tabs. However, `saveSnapshotAtomic()` writes the full snapshot with the supplied revision without checking the revision currently stored in IndexedDB.

Two tabs opened at revision `r` can both calculate and save revision `r + 1`. The later full-snapshot write can overwrite the earlier tab's change. Because both writes can carry the same revision, the BroadcastChannel listener's `data.revision <= currentRev` check can also cause the other tab to ignore the competing update.

There is a related in-flight race: `replaceExternal()` changes the queue's current snapshot/revision immediately, even if that queue has a local save already in progress. A local save based on the old snapshot can then finish and replace the externally loaded state.

### Required improvement

Add durable cross-tab write coordination. Use an atomic IndexedDB read/check/write transaction or another reliable locking/conflict strategy so a write based on an old revision cannot silently replace a newer revision. BroadcastChannel should remain a notification mechanism, not the correctness mechanism. Do not apply an external snapshot over an in-flight local commit without reconciling the pending operation.

### Acceptance criteria

- Two independently opened tabs starting from the same revision cannot silently overwrite one another.
- A stale revision is detected before a full-snapshot write is accepted.
- The losing tab reloads/rebases the operation or presents a clear conflict state; it never reports a stale write as saved.
- External updates arriving during a local in-flight commit are reconciled safely.
- Add a regression test that simulates two queues sharing one persisted store and committing concurrently, plus a test for an external update arriving during a local save.

## P0 — Previous localStorage fallback data has no import/recovery path

**Status:** The future fallback-write problem was removed, but upgrade compatibility is incomplete.  
**Priority:** Critical when upgrading users who previously relied on the fallback.  
**Confidence:** Strong compatibility risk based on the previous report and the current loader.  
**Locations:** `src/data/storage.ts` (`loadSnapshotWithMeta`); `src/data/migrations.ts`.

### Current behaviour

The current storage layer intentionally uses IndexedDB only and no longer reads or writes `localStorage`. That prevents future fallback writes from diverging from IndexedDB. However, the previous implementation could write a newer snapshot to localStorage when an IndexedDB write failed. The new loader ignores localStorage entirely. If an existing installation has data only in that fallback, or has a newer fallback than its IndexedDB snapshot, that data is now invisible to the application.

### Required improvement

Keep the no-silent-fallback policy for new writes, but add a one-time, non-destructive compatibility/recovery path for data written by the previous release. Detect the old fallback record using the previous key/format, compare it with the IndexedDB record where possible, and import or present a recovery choice before treating an empty/stale IndexedDB snapshot as authoritative. Do not delete the fallback copy until the imported data has been durably saved and verified in IndexedDB.

### Acceptance criteria

- A newer previous-release localStorage snapshot is not silently ignored when upgrading.
- An IndexedDB-empty installation with a valid old fallback offers recovery/import rather than opening as a blank app.
- An invalid or future-version fallback is preserved and reported, not silently deleted.
- Tests cover fallback-only data, stale IndexedDB plus newer fallback, valid IndexedDB plus older fallback, and interrupted import.

## P1 — Project Notes can be lost after a failed save or navigation

**Status:** Not addressed by the general form dirty-state work.  
**Priority:** High — user-entered text can be discarded.  
**Confidence:** Confirmed from current component wiring.  
**Locations:** `src/components/screens/ProjectDetailsScreen.tsx` (Notes editor); `src/App.tsx` (`onSaveNotes`).

### Current behaviour

The Notes editor awaits `onSaveNotes(notesDraft)` and then closes unconditionally. The App callback awaits `commitMut()` but discards its boolean success result. `commitMut()` reports persistence failure by returning `false` and showing the save-error banner; it does not throw for ordinary storage failures. Therefore the Notes editor closes even when the notes were not saved. The Notes editor also does not participate in `onDirtyChange`, so navigation or a cross-tab update can discard the draft without the same protection used by the other editors.

### Required improvement

Make the Notes save callback return a success result. Keep the editor and draft open when persistence fails, and close only after a confirmed successful commit. Include Notes editing in the dirty-state/navigation guard and in the cross-tab unsaved-work check.

### Acceptance criteria

- A simulated storage failure leaves the Notes editor open with all text intact.
- The editor closes only after a successful durable save.
- Navigating away, refreshing, or receiving an external-tab update while Notes are dirty does not silently discard the draft.
- Add tests for failed save and dirty-navigation behaviour.

## P1 — Stored snapshots are not fully validated when loaded

**Status:** Partially addressed. Corrupt roots and malformed table shapes now throw, but current-schema records are not validated fully on load.  
**Priority:** High — malformed local records can enter application state.  
**Confidence:** Confirmed from migration/load flow.  
**Locations:** `src/data/migrations.ts` (`migrateSnapshot`, final table checks); `src/data/storage.ts` (`loadSnapshotWithMeta`); `src/domain/backup.ts` (the more complete backup validator).

### Current behaviour

`migrateSnapshot()` checks that required tables are arrays, and the v0/v1 migration code catches some malformed records. For a current v2 envelope, however, the final checks verify table shapes but do not validate each record's required fields, enum values, duplicate IDs, or foreign-key relationships. The full validation in `validateBackupJson()` is used for imported backup files, not for snapshots loaded directly from IndexedDB.

### Required improvement

Create or reuse a shared snapshot validator for both backup imports and IndexedDB loads. Validate required record fields, enum values, IDs, timestamps/dates, project/milestone/task relationships, attention-role invariants, next-action references, Inbox conversion links, and preferences. On invalid local data, stop normal loading and present a recoverable error/export path; never replace it with an empty snapshot.

Also define how an invalid envelope `revision` is handled. It is currently coerced to `0`, which can undermine revision-based conflict detection.

### Acceptance criteria

- A malformed current-v2 record is rejected before it reaches React state.
- Duplicate IDs and broken project/milestone/task references are detected on local load as well as backup import.
- Invalid revision metadata is handled explicitly.
- Validation failures preserve the raw stored record for recovery.
- Tests cover malformed current-schema records, unknown enums, duplicate IDs, bad references, invalid timestamps, and invalid revision metadata.

## P2 — Project history drops activity for tasks moved out of the project

**Status:** Partially addressed. More activity records are now written, but the history screen does not reliably display all of them.  
**Priority:** Medium — history becomes incomplete after task transfers.  
**Confidence:** Confirmed from the history filter.  
**Locations:** `src/components/screens/ProjectDetailsScreen.tsx` (`projectActivities`); `src/data/mutations.ts` (`updateTaskMut`, `completeProjectMut`).

### Current behaviour

`ProjectDetailsScreen` includes task activity only when the task's *current* `project_id` matches the project being viewed. After a task is moved from Project A to Project B, its activity record remains in the global activity table, but the task ID is no longer included in Project A's `allTaskIds`. The move event therefore disappears from Project A's history. The same issue affects tasks moved during project completion.

There is another edge case in `updateTaskMut`: when a task's project and status are changed in one update, the activity branch records the status change only and omits the move as a separate transition. The status event's before/after payload also omits the project IDs.

### Required improvement

Make project history aware of both sides of task transfers. Either record explicit project-scoped transfer activity for source and destination projects, or filter activity using its stored before/after `project_id` data in addition to current entity ownership. Ensure a combined status-and-project change records both meaningful transitions or one complete event with both changes.

### Acceptance criteria

- Moving a task from A to B remains visible in A's history and is visible in B's history.
- Moving a task during project completion remains visible in the completed project's history.
- A combined status + project update records both parts of the transition.
- Deleted task history continues to remain visible.

## P2 — Secondary project colour assignment still uses `updated_at` in the Projects screen

**Status:** Partially addressed. Stable `attention_slot` exists and is used by the domain rules, but this screen does not use it for colour selection.  
**Priority:** Medium — the visual identity of Secondary slots can still change after edits.  
**Confidence:** Confirmed.  
**Location:** `src/components/screens/ProjectsScreen.tsx`, `secondaryOrder` (around lines 67–74) and the colour selection using `secIdx`.

### Current behaviour

The domain layer now sorts Secondary projects using their stable `attention_slot`. The Projects screen independently sorts them by `updated_at` to derive the violet/lime colour index. Editing a Secondary project can therefore change the order used for colour assignment, even though its stored slot has not changed.

### Required improvement

Use `attention_slot` as the source of truth for Secondary slot colour and ordering throughout the app. Avoid deriving slot identity from edit timestamps.

### Acceptance criteria

- A project assigned to slot 1 remains violet and slot 2 remains lime after any edit.
- Home and Projects screens agree on each Secondary project's slot identity.
- Add a UI/domain regression test for editing a Secondary project without changing its slot.

## P2 — Soft-deleted tasks, milestones, and Inbox items cannot be restored in the UI

**Status:** Still open.  
**Priority:** Medium — accidental deletion is effectively permanent in normal use.  
**Confidence:** Confirmed from mutation and screen inventory.  
**Locations:** `src/data/mutations.ts` (`deleteTaskMut`, `deleteMilestoneMut`, `deleteInboxItemMut`); task, milestone, Inbox screens; `src/App.tsx` routes.

### Current behaviour

Tasks, milestones, and Inbox items are soft-deleted, so records remain in local data and backups. However, there is no visible Trash/recovery screen or restore mutation/action for these entity types. Projects can be restored after archiving, but deleted tasks/milestones/Inbox items have no equivalent user-facing recovery path.

### Required improvement

Add an intentional recovery path, such as a Trash view with restore actions or a reliable Undo action after deletion. Restoring a task must revalidate its project and milestone relationship. Restoring a milestone must not create invalid task links. Restoring an Inbox item must preserve its conversion state safely. Do not silently change the existing soft-delete/history model.

### Acceptance criteria

- A user can find and restore an accidentally deleted task, milestone, or Inbox item.
- Restore actions validate relationships and preserve activity history.
- A deleted task whose previous milestone is also deleted is restored with a safe, explicit relationship outcome.
- Permanent removal, if offered, requires a clear confirmation and must not be the default.

## P2 — Package lock, AI Studio metadata, and fix notes are stale

**Status:** Partially addressed.  
**Priority:** Medium — reproducibility and agent handoff are compromised.  
**Confidence:** Confirmed from bundled files.  
**Locations:** `bun.lock`, `package.json`, `metadata.json`, `docs/08_fixes_and_improvements_55153939.md`.

### Current behaviour

- `package.json` is now named `trakr-pwa` and no longer declares `@google/genai`, `express`, `dotenv`, or `@types/express`.
- `bun.lock` still identifies the workspace as `react-example` and still lists those removed packages in the root dependency declarations.
- `metadata.json` still declares `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`, although the current web app has no Gemini runtime integration or API-key requirement.
- `docs/08_fixes_and_improvements_55153939.md` says `firebase.json` is missing even though it is present; claims 17 tests pass although 26 test declarations are present in the current source; and recommends moving storage to Firestore/sign-in, conflicting with the current local-first/no-backend decision.
- The README documents npm commands, while the repository contains a Bun lockfile and no npm lockfile. The package-manager choice is not consistent.

### Required improvement

Choose one package manager as the source of truth. Regenerate its lockfile from the current `package.json`, remove obsolete root dependency entries, and make the README's installation/verification commands match that package manager. Remove the stale Gemini capability metadata. Update or archive the old fixes note so it cannot be mistaken for current implementation instructions; do not introduce Firestore or cloud sync.

### Acceptance criteria

- The package manifest and committed lockfile agree exactly.
- A clean install from the documented command succeeds.
- No stale Gemini API capability or API-key setup is required for this PWA.
- Current docs no longer recommend Firestore or claim missing files/tests inaccurately.

## P3 — Projects status filters use tab semantics without tab keyboard behaviour

**Status:** Still open.  
**Priority:** Low/Medium — accessibility consistency.  
**Confidence:** Confirmed from component source; manual assistive-technology verification is still needed.  
**Location:** `src/components/screens/ProjectsScreen.tsx`, status filter around lines 144–166.

### Current behaviour

The status filter container uses `role="tablist"`, and its buttons use `role="tab"` and `aria-selected`. The implementation does not provide the expected roving `tabIndex` and arrow-key navigation pattern for tabs.

### Required improvement

Either implement the complete keyboard interaction pattern for tabs, or treat these as a group of filter buttons using `role="group"` and `aria-pressed`. Continue the broader accessibility pass across screens, form errors, icon-only controls, contrast, and focus visibility.

### Acceptance criteria

- Keyboard users can operate the status filter predictably.
- Screen-reader semantics accurately describe the controls.
- Record a manual keyboard-only pass and an automated accessibility check for the core journeys.

---

# 3. Verification and lower-priority follow-ups

These should be checked before release, but they are not evidence of confirmed defects from this static review:

1. **PWA update behaviour:** `vite.config.ts` uses `registerType: 'autoUpdate'`. Verify that a service-worker update cannot unexpectedly reload the desktop app while a user is editing. Consider deferring updates while any unsaved draft exists.
2. **Weekly clock rollover:** `HomeScreen` calculates the weekly completed-task count during render. There is no week-boundary timer in `HomeScreen` or `WeeklyClock`, so a long-open app may show the previous week's count until another render occurs. Refresh the derived count at the local week boundary.
3. **Backup download compatibility:** `downloadJsonFile()` now delays object-URL revocation by one second. This is an improvement over immediate revocation, but verify downloads in current desktop browsers and Safari before deciding the delay is sufficient.
4. **App component size:** `src/App.tsx` is now about 1,400 lines and owns routing, persistence coordination, multi-tab sync, action handlers, and screen composition. Defer extraction until the data-integrity issues are fixed; then split by responsibility without changing product behaviour.
5. **Library and progress UX:** Search/status filters and progress explanations are present in source. Still perform a manual desktop review against the UX specification, including zero-result states, progress contributors, and consistent percentages across Home, Project Details, and Milestones.

## 4. Required verification after fixes

The current archive has a `test` script and 26 test declarations, but the previous note's claim that tests pass is not verified by this review. Dependencies were absent and installation timed out, so no test, type-check, or build result is asserted here.

After correcting the findings, run and report:

```bash
npm test
npm run lint
npm run build
```

Use the equivalent commands if the repository standardises on Bun instead. Add focused tests for each corrected data-loss or state-integrity scenario. Also manually verify:

- Two tabs editing at the same time.
- Upgrade from a previous release that may contain localStorage fallback data.
- Failed Notes save and navigation with a dirty Notes draft.
- Task transfer and project history in both source and destination projects.
- Restoring deleted tasks, milestones, and Inbox items.
- PWA offline launch and service-worker update while a form is open.
- Keyboard-only operation of navigation, filters, forms, and dialogs.

Do not mark a finding fixed solely because code was changed. Record the test or manual verification that demonstrates the expected behaviour.
