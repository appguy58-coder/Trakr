# Trakr Android — Final Release-Readiness Execution Task

You are finalizing **Trakr Android** (`trakr-android-kotlin.zip`, native Kotlin + Jetpack Compose + Room) so it is verified, signed, and release-ready alongside **Trakr Web** (React 19 + TypeScript + Vite + IndexedDB, already passing **86/86** unit/interop tests, `tsc --noEmit`, Vite build, `firestore.rules` ESLint, and Playwright smoke checks).

## Fixed Context & Constraints
- **Download archive:** `https://ais-dev-qqvvi6rwbigo3mr46hzwgz-568247105527.europe-west1.run.app/trakr-android-kotlin.zip`
- **Included specs inside archive (`docs/`):**
  - `docs/BACKUP_SPEC.md` (`canonical-trakr-v1` + legacy FNV-1a + legacy SHA-256 contract)
  - `docs/CURRENT_ARCHITECTURE.md` (Web + Android architecture source of truth)
  - `docs/FEATURE_PARITY_MATRIX.md` (current parity and gap matrix)
- **Package / SDK / Toolchain:** `com.trakr.app` | `minSdk 26` | `targetSdk 35` | `compileSdk 35` | JDK 17 | AGP `8.7.3` | Kotlin `2.1.0` | KSP `2.1.0-1.0.29` | Room `2.6.1`
- **Firebase Project ID:** `yielding-ellipse-r3t6m`
- **Named Firestore Database ID:** `ai-studio-aab25829-4ecb-495c-b8af-ce0a17a34f4d`
- **Design system:** Keep the **Neon** dark design system (`#111114` bg, `#1B1B20` surface, `#FF4B1F` orange, `#42C5EB` cyan, `#C1F000` lime, `#8957F5` purple). Do not redesign UI or add unrelated features. Leave out optional "Load older history" UI.
- **Secrets rule:** Never commit `keystore.properties`, `*.jks`, `*.keystore`, or private signing credentials.
- **Scope rule:** Fix only real compile, lint, runtime, R8, migration, sync, backup, or reminder issues discovered during verification. Preserve backward compatibility and existing user data.
- **Honesty rule:** Do not claim any build, test, or verification check passed unless you actually executed it.

## Already Completed (Do Not Redo Unless Verification Fails)
- **Backup interoperability (Web + Android):** `canonical-trakr-v1` export, legacy Web v1 (FNV-1a) restore, and verified legacy Android 64-hex SHA-256 restore (explicit `"sha-256"`/`"sha256"` or omitted/`null`, checked strictly against UTF-8 canonical sorted-key JSON or raw compact JSON). All **14/14** backup fixtures match byte-for-byte between Web `docs/fixtures/backup/` and Android `app/src/test/resources/fixtures/`.
- **Sync pagination & checkpoints (Web + Android):** Full pagination across all 6 Firestore collections including `activityRecords` (defensive 40-page ceiling = `10,000` docs / `4,000` prefs), transient retry (`maxRetries = 1`), `getKey` deduplication, explicit `truncatedCollections` / `incompleteSync` handling, pull-only `lastPullAt`/`lastSyncedAt` checkpointing, and Android `knownIds` persisted only after Room commit.
- **Auto Backup & device transfer:** `app/src/main/res/xml/backup_rules.xml` and `data_extraction_rules.xml` include only the local Room database and exclude all `shared_prefs` so `trakr_sync_meta`, `trakr_reminder_registry`, and Firebase prefs never transfer across devices.
- **Native reminders hardening:** Monochrome white `app/src/main/res/drawable/ic_stat_trakr.xml` status-bar icon wired into `ReminderReceiver.kt` with Trakr orange accent, direct-boot `try/catch` in `BootReceiver.kt`, `ReminderScheduler.cancelAll()`, and optional `SCHEDULE_EXACT_ALARM` in `AndroidManifest.xml` matching `ReminderScheduler.canUseExactAlarms()`.
- **Release build hardening:** Expanded `app/proguard-rules.pro` (`kotlinx.serialization`, `CloudKnownIds`, Room, readable stack-trace line numbers), optional `keystore.properties` / `TRAKR_*` env-var signing and `-PtrakrMinify=true` R8 toggle in `app/build.gradle.kts`, and signing credentials ignored in `.gitignore`.
- **Drafted test & CI scaffolding:** `app/src/test/java/com/trakr/app/DomainLogicTest.kt`, `app/src/androidTest/java/com/trakr/app/data/db/TrakrDatabaseMigrationTest.kt`, `app/src/androidTest/java/com/trakr/app/data/TrakrRepositoryInstrumentedTest.kt`, `app/src/androidTest/java/com/trakr/app/reminders/ReminderDeliveryTest.kt`, and `.github/workflows/android-ci.yml`.
- **Verified Web baseline:** `npm test` **86/86** passed (including `routes.test.ts` and `reliability.test.ts`), `tsc --noEmit` 0 errors, Vite production build succeeded, `firestore.rules` ESLint OK and deployed, Playwright malformed-hash fallback (`#/projects/%E0%A4%A` -> `#/`) passed with 0 console errors/warnings.

---

## Step 1 — Bootstrap Gradle Wrapper, Room Schema & First Build
1. Extract `trakr-android/` and confirm `java -version` is JDK 17 and `ANDROID_HOME` points to Android SDK 35.
2. Generate the Gradle wrapper once:
   ```bash
   gradle wrapper --gradle-version 8.9
   chmod +x ./gradlew
   ```
3. Run:
   ```bash
   ./gradlew clean testDebugUnitTest assembleDebug lintDebug
   ```
4. Fix any compilation errors, KSP errors, missing imports, genuine lint errors, or failing tests in `DomainLogicTest.kt` (all 14 backup fixture tests + pagination, reminder policy, and project history tests).
5. Confirm KSP generated `app/schemas/com.trakr.app.data.local.TrakrDatabase/1.json`. Keep and commit:
   - `gradlew`
   - `gradlew.bat`
   - `gradle/wrapper/gradle-wrapper.jar`
   - `gradle/wrapper/gradle-wrapper.properties`
   - `app/schemas/com.trakr.app.data.local.TrakrDatabase/1.json`

## Step 2 — Run Instrumentation & Migration Tests (Emulator / Device)
1. Boot an API 34/35 emulator (or connect a physical Android device) and run:
   ```bash
   ./gradlew connectedDebugAndroidTest
   ```
2. Verify:
   - `TrakrDatabaseMigrationTest` passes against exported `1.json`.
   - `TrakrRepositoryInstrumentedTest` passes transaction, rollback, cascade, and soft-delete/restore checks.
   - `ReminderDeliveryTest` passes scheduling/policy checks.
3. Fix any failures and re-run until green.

## Step 3 — Verify Cross-Platform Backup Round-Trips (Real Binaries)
1. Export a real backup JSON from the **compiled Android app** -> import/restore it into **Trakr Web** (confirm `validateBackupJson` passes and counts, IDs, roles, dates, and activity records match).
2. Export a real backup JSON from **Trakr Web** -> import/restore it into the **compiled Android app**.
3. If an actual pre-Dec-30 legacy Android SHA-256 backup file is available, restore it on both **current Android** and **Trakr Web**.
4. Confirm corrupted, tampered SHA-256, unknown-algorithm, future-schema, duplicate-ID, missing-table, and broken-FK files fail safely with clear user-facing errors without modifying existing data.

## Step 4 — Firebase Config & Live Two-Device Sync E2E
1. In Firebase Console (`yielding-ellipse-r3t6m`), register Android app `com.trakr.app` with your debug and release SHA-1 fingerprints and download `google-services.json` into `trakr-android/app/google-services.json` (the Google Services plugin applies automatically when present).
2. Review `firestore.rules` before broad public distribution.
3. Sign in with the same Google account on both **Trakr Web** and **Trakr Android** and verify:
   - Initial full sync (including `activityRecords` pagination if >500 records exist).
   - Offline edits on both devices followed by reconnect (LWW merge, max 1 Main, max 2 Secondary with unique slots `1`/`2`, no duplicate `activity_records`).
   - Inbox -> Task and Inbox -> Project conversions syncing cleanly with preserved links.
   - Soft-delete and restore of milestones, tasks, and Inbox items across both clients.
   - Local push does not advance `lastSyncedAt`/`lastPullAt`, and failed/incomplete pulls do not advance checkpoints.
   - Confirm fresh install / device transfer does not restore stale `trakr_sync_meta` or `trakr_reminder_registry` prefs.

## Step 5 — Physical-Device Reminder Verification
On a physical Android 13/14/15 device (plus emulator if helpful), test and record pass/fail for every case:
1. Create reminder -> confirm monochrome `ic_stat_trakr` status-bar icon (not a solid square) with orange accent, and notification fires (including under Doze if feasible).
2. Edit/reschedule reminder -> old alarm does not fire; new time fires.
3. Delete/cancel reminder or process/archive Inbox item -> alarm does not fire.
4. Restore soft-deleted reminder (future time) -> reschedules and fires; past-due backlog is suppressed.
5. Reboot device, change system clock, and change timezone -> `BootReceiver` reschedules active reminders without crashing.
6. Deny `POST_NOTIFICATIONS` on Android 13+ -> no crash, clear UI state.
7. Revoke "Alarms & reminders" (`SCHEDULE_EXACT_ALARM`) -> verify inexact `setAndAllowWhileIdle` fallback works without crash.
8. Tap notification from cold start -> opens Trakr and highlights the matching Inbox item.

## Step 6 — Signed Release Build & R8/ProGuard Verification
1. Configure release signing via gitignored root `keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`) OR environment variables (`TRAKR_KEYSTORE_PATH`, `TRAKR_KEYSTORE_PASSWORD`, `TRAKR_KEY_ALIAS`, `TRAKR_KEY_PASSWORD`).
2. Build with R8 minification and resource shrinking enabled:
   ```bash
   ./gradlew clean assembleRelease -PtrakrMinify=true
   ```
   (Run `./gradlew clean bundleRelease -PtrakrMinify=true` as well if preparing a Play Store upload.)
3. Install the **minified release build** on a device and smoke-test:
   - App launch, onboarding, navigation, Neon theme.
   - Backup export & restore (`kotlinx.serialization` keep rules).
   - Google Sign-In & Firestore sync (`CloudKnownIds` keep rules).
   - Room reads/writes and reminder scheduling/delivery.
4. If R8 strips anything required at runtime, add minimal targeted keep rules to `app/proguard-rules.pro` and re-test.

## Step 7 — Verify GitHub Actions CI
1. Push the committed wrapper, `app/schemas/com.trakr.app.data.local.TrakrDatabase/1.json`, and any fixes, then run `.github/workflows/android-ci.yml`.
2. Confirm CI passes end-to-end and uploads `trakr-debug-apk`, `trakr-lint-report`, and `trakr-room-schemas`.

## Step 8 — Final Release Report
Return a concise report containing:
1. Fixes made and files changed.
2. Exact commands run and actual results (`testDebugUnitTest`, `lintDebug`, `assembleDebug`, `connectedDebugAndroidTest`, `assembleRelease -PtrakrMinify=true`, CI run URL/status).
3. Cross-platform backup round-trip results (Android -> Web, Web -> Android, legacy SHA-256 if tested, invalid cases).
4. Live Firebase two-device sync results.
5. Physical-device reminder matrix results (pass/fail per case, Android version & device model).
6. Remaining blockers, if any, and final go/no-go release recommendation.
