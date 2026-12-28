# Trakr Cloud Sync Security Specification

## Data Invariants
1. **Strict Tenant Isolation:** Every document lives under `/users/{userId}/...`. Only the authenticated owner (`request.auth.uid == userId`) with a verified email (`request.auth.token.email_verified == true` for writes) may read or write.
2. **PII Isolation:** `email`, `displayName`, and `photoURL` live strictly inside `/users/{userId}/private/profile`. No other collection contains PII.
3. **Immutable Ownership & Timestamps:** `ownerId`, `id`/`key`, and `createdAt` cannot change after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
4. **Relational Integrity (Anti-Orphan):** Milestones and tasks must reference an existing project owned by the same user (`existsAfter(...)` supports atomic batch uploads).
5. **Strict Key Allowlists & Size Bounds:** Every create enforces `hasAll` + `hasOnly`; every update enforces `affectedKeys().hasOnly(...)` and wraps the entire block in `isValid[Entity](incoming())`. Every string has an explicit `.size()` bound.
6. **Immutable History:** `activityRecords` are append-only (no `update` allowed by clients; only owner create/read/delete for cloud reset).
7. **ID Hardening:** Single-document operations validate path IDs via `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars).

## Dirty Dozen Adversarial Payloads
1. **Cross-user project read:** User B requests `GET /users/{userA}/projects/proj-1` -> DENIED.
2. **Cross-user PII read:** User B requests `GET /users/{userA}/private/profile` -> DENIED.
3. **Shadow field injection on create:** User A creates a project with extra key `{ isAdmin: true }` -> DENIED.
4. **Shadow field injection on update:** User A updates a task with `{ role: "admin" }` -> DENIED.
5. **Owner spoofing:** User A creates a project under `/users/{userA}/projects/p1` with `ownerId: userB` -> DENIED.
6. **Immutable owner mutation:** User A updates a project changing `ownerId` to `userB` -> DENIED.
7. **Forged timestamp:** User A creates a task with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> DENIED.
8. **Unverified email write:** User A with `email_verified: false` attempts to create a project -> DENIED.
9. **Orphaned task creation:** User A creates a task referencing `project_id: "nonexistent-proj"` -> DENIED.
10. **ID poisoning:** User A creates a task with document ID `"bad id with spaces / $"` or 200 chars -> DENIED.
11. **Value poisoning / DoW:** User A updates a project with a 50KB `name` string or invalid `status: "hacked"` -> DENIED.
12. **Activity history tampering:** User A attempts `UPDATE /users/{userA}/activityRecords/act-1` to rewrite history -> DENIED.
