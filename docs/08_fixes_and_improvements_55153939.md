# Trakr: Fixes and Improvements

> **Historical archive note (superseded):** This was an earlier pre-fix review note written before `firebase.json`, the expanded test suite, cross-tab revision checks, legacy recovery, Trash restore, and optional Google sign-in / Firestore cloud sync were implemented. Do not use the item counts or "no firebase.json" statements below as current status; see `README.md` for current architecture and commands.

## Verdict

Keep the codebase. The domain rules are cleanly separated, project lifecycle follows the specification, and all 17 tests pass. The main risks are in how data is saved. This is a React, TypeScript, Vite and Tailwind PWA with data in IndexedDB.

**Checked:** storage, domain rules, progress, backup, data mutations, app shell and build config; screens partly, by targeted reading. **Not checked:** type check, production build and the running app (dependencies were not installed).

Do one ID at a time. Add a failing test first where possible.

## Priority 1: data loss (before using it for real)

**F01. Quick actions can overwrite each other.** Handlers in `src/App.tsx` build the next snapshot from the `snapshot` in their closure, and `commit` updates state only after the save finishes. Two fast taps can drop the first change.
Fix: queue commits and apply each mutation to the latest snapshot, kept in a ref or reducer.
Done when: two task toggles fired together both persist.

**F02. The localStorage fallback can lose changes.** In `src/data/storage.ts`, a failed IndexedDB save writes to localStorage and reports success, but the next load reads IndexedDB first and gets the old data.
Fix: remove the fallback and show the existing "Not saved" banner.
Done when: a forced write failure never shows "Saved".

**F03. A failed read can look like an empty app.** If IndexedDB fails and localStorage has nothing, `loadSnapshot` returns an empty snapshot. A later save could replace real data.
Fix: throw, so the Retry screen appears.

**F04. Two tabs overwrite each other.** Every save writes the whole snapshot.
Fix: until Firestore replaces storage, use `BroadcastChannel` to reload other tabs, or block a second tab.

**F05. Restore has no safety net.** Download a backup of current data automatically before replacing it. Also reject tasks and milestones that point to missing projects.

**F06. Browser storage can be cleared.** Call `navigator.storage.persist()` and show the last export date in Settings.

## Priority 2: behaviour

**F07. Secondary projects can swap places and colours.** `getSecondaryProjects` sorts by `updated_at`, so editing one can reorder them. Store a slot number (1 violet, 2 lime) or sort by when the role was assigned.

**F08. Browser Back leaves the app.** Routes live only in React state. Sync them with the History API so Back, refresh and links work.

**F09. Unsaved edits can be lost.** Only the project form warns. Add the same check to the task and milestone editors, and for browser Back.

**F10. Remove web reminders.** Drop the notification timer in `App.tsx` and the permission controls. Keep `remind_at` editable and overdue items visible, labelled for the future Android app.

## Priority 3: before deploying

**F11. Internal files would be public.** `public/assets/aistudio/` holds your specifications and design images, and everything in `public/` is deployed. Move them to `docs/`.

**F12. Remove unused parts.** `@google/genai`, `express` and `dotenv` are not imported in `src`. Remove them, the Gemini capability in `metadata.json` and the Gemini key instructions. Never put an API key in browser code.

**F13. Tidy the project.** Add `dev-dist/` to `.gitignore`, rename the package from `react-example`, add `"test": "tsx --test src/**/*.test.ts"`, and rewrite the README. Then run `npm run lint` and `npm run build`.

## Found on second pass

**F14. Quick Capture closes when the save fails.** The save handlers in `App.tsx` ignore the result of `commit`, so the form closes and your text exists only in the retry banner. A later failed save would replace it. Keep the form open unless the save succeeds. (With F01.)

**F15. History loses deleted items.** Project History only matches tasks and milestones that are not deleted, so their past entries, including the deletion, disappear. Include soft-deleted records in the history filter.

**F16. Open tasks can be added to Completed projects.** Quick Capture and Inbox conversion offer every project that is not archived. Offer only Active, Planned and Paused, or ask to reopen.

**F17. Dialogs are weak with a keyboard.** `Modal.tsx` handles Escape but does not move focus in, keep it there or return it. This matters on a PC.

**F18. Saving and screens are untested.** The tests cover rules and mutations. Add tests for storage failures, restore and the F01 case.

**F19. No deploy setup.** The project has no `firebase.json`. Add hosting with a single-page rewrite, and do not cache `sw.js` or `index.html` for long, so updates arrive.

## Sync: moving to Firestore

Do this after F01 to F03.

- **Keep** `src/domain` and `src/data/mutations.ts`.
- **Replace** `src/data/storage.ts` with a repository that compares the previous and next snapshot by ID and batch-writes only changed records.
- **Listen** to Firestore so changes from other devices update the snapshot.
- **Keep the existing names.** The code uses `snake_case` fields, lowercase enum values and `inbox_items`. This overrides `07` Section 4, so nothing needs renaming.
- **Import once:** export a backup, sign in, upload, then compare record counts.
- Add sign-in, security rules and emulator tests as in `07`.

## Improvements (later)

1. Test the service worker offline and after an update, so a new version does not reload during editing.
2. Check the desktop layout in a browser; large-screen styles already exist.
3. Split `App.tsx` (over 900 lines) into routing and action hooks.
4. Refresh weekly counts when the week changes while the app stays open.

## Order

F01 to F03 with F14, then F11, F12, F04 to F06, F07 to F10, F15 to F18, F13, sync, and F19 to deploy.
