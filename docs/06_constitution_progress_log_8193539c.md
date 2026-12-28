# Trakr: Project Constitution and Progress Log

The AI developer reads this first.

## Read order for the AI developer

1. This file. 2. 05 for the current task. 3. The sections of 02, 03 and 04 that the task touches. 01 settles scope questions.

## Rules

- Work on one task ID at a time and do not add features outside the current MVP.
- If documents conflict, or a rule is missing, stop and ask. Do not invent product behavior.
- Run tests before marking a task done. Report failures honestly.
- Never use destructive migrations or delete user data to fix an error.
- Record each technical decision with its reason and impact.
- Update the progress log at the end of every session.

## Coding standards

- Keep UI, domain and data layers separate. Domain code has no UI or database imports.
- Keep business rules in the domain layer, with tests.
- Use design tokens, not hard-coded colors. Keep user-facing text in string resources.
- Small commits that name the task ID.

## Data protection

Use transactions for multi-record changes. Never log user content. Never commit secrets or real user data.

## 18. Design and Implementation Priorities

### Non-negotiable interaction rules

- Home contains exactly three cards; no dashboard creep.
- The Main project is always user-selected.
- The Secondary card displays at most two projects; the total portfolio is unlimited.
- Status, attention role, and priority must be visually and technically distinct.
- No silent changes to status, priority, role, schedule, next action, or user-authored content.
- Progress must be inspectable and explainable.
- Empty, loading, offline, saving, failed-save, and sync-conflict states are designed—not deferred.
- Every destructive or multi-record action has a clear confirmation and recoverable behavior where appropriate.

### Visual and accessibility checks

Follow the visual design system in 02 Section 12. Validate contrast for all text and interactive states. Provide scalable typography, clear focus states, semantic labels, keyboard support on web, and touch targets of at least 48 dp on Android. Define light-mode behavior before implementing a theme switch; do not show a nonfunctional setting.

### AI-agent implementation handoff

Before implementation, the developer/reviewer pair must treat Sections 5, 9, 10, 11, 15, 16, and 17 as the source of truth for domain and release behavior. If a design mockup conflicts with these rules, flag the conflict instead of silently changing product behavior. Any unresolved technical choice must be recorded with its rationale and impact before code depends on it.

## Progress log

**Completed:** specification v1.2 revisions and this documentation set. No implementation recorded yet.

**Design:** MVP 1 screens are designed; empty states and dialogs are not yet.

**Outstanding:** T01 to T13, then MVP 2 to MVP 4.

**Decisions:** Expo and TypeScript stack; projects are archive-only; project notes are one text field; backups are manual, unencrypted JSON. Details in 04.

**Open questions:** none recorded.

## Handover template

Date / task ID / what changed / tests run and results / known issues / next step.
