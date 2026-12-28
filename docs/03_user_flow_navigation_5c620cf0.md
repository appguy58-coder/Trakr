# Trakr: User Flow and Navigation

Owns: navigation, transitions, journeys. Rules behind each condition are in 04.

## 3. Information Architecture

The application has four primary navigation destinations.

  -----------------------------------------------------------------------
  Destination                         Responsibility
  ----------------------------------- -----------------------------------
  Home                                Three-card portfolio overview and
                                      primary focus

  Projects                            Browse and manage all projects

  Planning                            Weekly priorities, scheduled tasks
                                      and upcoming commitments

  Review                              Progress, project health and
                                      reflection
  -----------------------------------------------------------------------

In MVP 1, navigation shows only Home and Projects. Planning and Review appear when they ship in MVP 2; do not show placeholder tabs.

### Global actions

-   Quick capture should be accessible from the main navigation and
    relevant screens.
-   Settings should be accessible from the Home header.
-   Focus Mode should be accessible from relevant project and task
    screens rather than requiring a permanent navigation destination.
-   The Inbox is accessible through the capture experience and does not
    require a permanent bottom-navigation tab.

## Navigation map (MVP 1)

```mermaid
flowchart TD
  Launch --> Home
  Home --> Detail[Project Details]
  Home --> Capture[Quick Capture and Inbox]
  Home --> Settings
  Home <--> Projects
  Projects --> Create[Create or Edit Project]
  Projects --> Detail
  Create --> Detail
  Detail --> Milestones
  Detail --> Tasks
  Milestones --> Tasks
  Capture --> Detail
```

## Journeys and conditions

**First launch:** brief explanation, then Create Project. The user may skip to an empty Home. No sample data.

**Create project:** name and desired outcome, choose Active or Planned, optionally a role. Success opens Project Details. Cancel with unsaved input asks before discarding.

**Set Main:** from Project Details or the empty Main card. If Planned, confirm activation. If Paused, resume first. If Completed or Archived, reopen or restore first. If a Main exists, ask its outcome: Secondary, no role, or Paused. If both Secondary slots are full, ask which to remove, or cancel. Commit once, atomically.

**Set Secondary:** if both slots are full, ask which to replace, or cancel.

**Complete project:** review open tasks, choose an outcome for each, confirm. Cancel changes nothing.

**Capture to conversion:** capture, open Inbox, choose conversion, confirm. An already converted item opens its result instead of converting again.

**Restore backup:** Settings, pick file, validate, confirm replacement, restore. Any failure keeps current data.

**Notification tap:** opens the reminder in the Inbox. If it no longer exists, open the Inbox with a short message.

## Entry and exit

Entry: app launch or a reminder notification. Exit: system back returns to the previous screen; back from Home leaves the app. Completed writes are already saved.

## Later releases

Planning and Review tabs and Focus Mode arrive in MVP 2. Web side navigation arrives in MVP 3.
