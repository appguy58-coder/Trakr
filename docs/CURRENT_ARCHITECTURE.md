# Trakr — Current Architecture (Source of Truth)

This document reflects the actual implemented architecture across **Trakr Web** and **Trakr Android**. Earlier planning documents (`01`–`06`), React Native / Expo references, and the December 27 improvement report (`Trakr_Codebase_Improvement_Report_3e5bfe77.md`) are preserved for historical context only.

## Design System
- **Visual identity:** Neon Dark (`#111114` background, `#1B1B20` surface, `#24242B` elevated surface, `#F5F4F1` primary text, `#A5A3AA` secondary text).
- **Semantic accents:** Orange `#FF4B1F` (primary/main project & key actions), Cyan `#42C5EB` (tasks & weekly rhythm), Lime `#C1F000` (milestones & achievements), Purple `#8957F5` (secondary project identity).

## Platforms

### 1. Trakr Web (PWA)
- **Stack:** React 19, TypeScript, Vite, Tailwind CSS.
- **App shell & modules:** Thin `src/App.tsx` orchestration shell backed by dedicated modules: `src/navigation/routes.ts` (safe hash parsing), `src/hooks/useHashNavigation.ts`, `src/hooks/useTrakrStore.ts`, `src/hooks/useTrakrActions.ts`, `src/hooks/useToast.ts`, and `src/components/layout/DesktopSidebar.tsx`.
- **Local persistence:** IndexedDB primary store (`src/data/storage.ts`) with revision checks, serialized `CommitQueue` (`src/data/commitQueue.ts`), legacy `localStorage` recovery, and versioned schema migrations (`CURRENT_SCHEMA_VERSION = 2`).
- **Domain & integrity:** Pure domain rules (`src/domain/`), automatic date-based Next Action selection, soft-delete Trash recovery, and strict backup validation (`src/domain/backup.ts`).
- **Cloud sync:** Firebase Auth + Cloud Firestore (`src/firebase/syncService.ts`, `src/firebase/useCloudSync.ts`), using `users/{uid}/sync/meta` sentinel listening, cursor-paginated full and delta pulls across **all 6 collections** including `activityRecords` (`>=` on `clientUpdatedAt`, `getKey` dedup, `maxRetries = 1`, defensive 40-page ceiling), pull-only `lastPullAt` checkpoints, LWW merge with role/slot invariants, and `projects`-first batched writes.

### 2. Trakr Android (Native Kotlin)
- **Archive location:** `public/trakr-android-kotlin.zip` (89 files, kept separate from the web source tree).
- **Stack:** Kotlin, Jetpack Compose (Material 3 + Neon theme), Navigation Compose, Room SQLite, KSP, kotlinx.serialization, Credential Manager, Firebase Auth + Cloud Firestore.
- **Database safety:** `exportSchema = true` with `room.schemaLocation` configured in `app/build.gradle.kts`, explicit `MIGRATIONS` array, and no destructive migration fallback.
- **Auto Backup & device transfer:** `backup_rules.xml` and `data_extraction_rules.xml` include only the local Room database and exclude all `shared_prefs` so `trakr_sync_meta`, `trakr_reminder_registry`, and Firebase prefs never transfer across devices.
- **Native reminders:** `AlarmManager` + `ReminderReceiver` + `BootReceiver` (direct-boot `try/catch` safety, `cancelAll()`, monochrome `ic_stat_trakr.xml` status-bar icon, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, optional `SCHEDULE_EXACT_ALARM` with `setAndAllowWhileIdle` fallback).
- **Cloud sync:** `CloudSyncManager.kt` matches the web app's Firestore schema, security rules, `sync/meta` sentinel, inclusive `>=` `clientUpdatedAt` delta filter, full `activityRecords` pagination, pull-only `lastSyncedAt`, and commits `knownIds` only after Room persistence succeeds.
- **Release build hardening:** `proguard-rules.pro` covers `kotlinx.serialization`, `CloudKnownIds`, Room, and line numbers; `app/build.gradle.kts` supports optional `keystore.properties` / `TRAKR_*` env-var signing and `-PtrakrMinify=true` R8 shrinking.
- **Gradle wrapper note:** The distributed source zip does not include a binary `gradle-wrapper.jar` or exported Room `1.json`; open `trakr-android/` in Android Studio or run `gradle wrapper --gradle-version 8.9` once on a JDK 17 host.

## Shared Cloud Configuration
- **Firebase Project:** `yielding-ellipse-r3t6m`
- **Named Firestore Database:** `ai-studio-aab25829-4ecb-495c-b8af-ce0a17a34f4d`
- **Web config:** `firebase-applet-config.json`
- **Android config:** Place `google-services.json` (package `com.trakr.app` with SHA-1 fingerprint) inside `trakr-android/app/`.
- **Security rules:** `firestore.rules` (audited, ESLint-clean, and deployed; review again before broad public launch).

## Cross-Platform Backup Format
- Specified in [`docs/BACKUP_SPEC.md`](./BACKUP_SPEC.md).
- Exports use `checksum_algorithm: "canonical-trakr-v1"` with recursively sorted compact JSON and a deterministic 64-bit mixing checksum (golden vector checksum: `dbba0a77933d728a`).
- Restores support `canonical-trakr-v1`, legacy Web v1 (FNV-1a), and verified legacy Android 64-hex SHA-256 backups (canonical or compact UTF-8 JSON); corrupted hashes fail safely.
