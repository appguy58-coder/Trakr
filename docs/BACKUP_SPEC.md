# Trakr Shared Backup Specification (`canonical-trakr-v1`)

This document is the single source of truth for JSON backup export and restore across **Trakr Web** (`src/domain/backup.ts`) and **Trakr Android** (`app/src/main/java/com/trakr/app/domain/Backup.kt`).

## 1. Envelope Schema
```json
{
  "format_version": 1,
  "schema_version": 2,
  "exported_at": 1735560000000,
  "checksum_algorithm": "canonical-trakr-v1",
  "checksum": "<16-char lowercase hex>",
  "tables": {
    "projects": [],
    "milestones": [],
    "tasks": [],
    "inbox_items": [],
    "activity_records": [],
    "preferences": []
  }
}
```

## 2. Version Rules
- `format_version` and `schema_version` must be positive integers.
- Backups with `schema_version > CURRENT_SCHEMA_VERSION` (`2`) **must be rejected**.
- `exported_at` must be a non-negative finite integer timestamp (milliseconds since Unix epoch).

## 3. Canonical Serialization (`canonicalJsonStringify`)
To guarantee identical checksums regardless of field order or pretty-printing:
1. Recursively sort every JSON object's keys in standard UTF-16 lexicographic order.
2. Omit object keys whose value is `undefined`.
3. Format with **no extra whitespace** (`{"a":1,"b":[2,3]}`).
4. Preserve array element order.
5. Escape strings with standard JSON escaping (`JSON.stringify` / `kotlinx.serialization.json`).

## 4. Checksum Algorithm (`canonical-trakr-v1`)
A deterministic synchronous 64-bit mixing hash (identical in TypeScript and Kotlin with zero external libraries):
```text
h1 = 0xdeadbeef ^ input.length   (32-bit signed int)
h2 = 0x41c6ce57 ^ input.length   (32-bit signed int)
for each UTF-16 code unit ch in canonicalTables:
  h1 = imul(h1 ^ ch, 2654435761)
  h2 = imul(h2 ^ ch, 1597334677)
h1 = imul(h1 ^ (h1 >>> 16), 2246822507) ^ imul(h2 ^ (h2 >>> 13), 3266489909)
h2 = imul(h2 ^ (h2 >>> 16), 2246822507) ^ imul(h1 ^ (h1 >>> 13), 3266489909)
checksum = hex8(h2 >>> 0) + hex8(h1 >>> 0)
```

### Legacy Compatibility
- When `checksum_algorithm` is `"canonical-trakr-v1"`, the checksum must match `computeChecksum(canonicalJsonStringify(tables))`.
- When `checksum_algorithm` is `"sha-256"` or `"sha256"` (case-insensitive), the checksum must be a 64-char hex SHA-256 digest (UTF-8) matching **either** `canonicalJsonStringify(tables)` or raw compact `JSON.stringify(tables)`. Mismatches or non-64-hex values are rejected with `"Legacy SHA-256 backup checksum mismatch. The file may be corrupted or modified."`
- When `checksum_algorithm` is absent or `null`:
  - **Legacy Web v1:** accepts if the checksum matches `computeChecksum(canonicalJsonStringify(tables))` or `computeChecksum(JSON.stringify(tables))`.
  - **Legacy Android SHA-256:** if `checksum` is a 64-char hex string, verifies it strictly against `sha256Hex(canonicalJsonStringify(tables))` or `sha256Hex(JSON.stringify(tables))`. Corrupted 64-hex hashes fail with the SHA-256 mismatch message above.
- Any other `checksum_algorithm` value is rejected with `"Unsupported backup checksum algorithm \"...\"."`
- **Verification note:** Cross-platform fixtures (`docs/fixtures/backup/` and mirrored Android `app/src/test/resources/fixtures/`) cover `canonical-trakr-v1`, legacy Web v1, and both canonical and raw compact legacy Android SHA-256 formats, plus invalid/corrupted cases. Because no JDK/Gradle/Android SDK is available in the build container, live binary round-trip export from a compiled Android build and historical pre-Dec-30 Android backup files have not yet been executed end-to-end.

## 5. Required Integrity Validation (Both Platforms)
1. All 6 tables must exist as arrays.
2. No duplicate primary keys (`id` or `preferences.key`).
3. Valid enums for `priority`, `status`, `attention_role`, `type`, `processing_status`, `converted_entity_type`, and `activity_records.entity_type` (`project | milestone | task | inbox_item | preference`).
4. Optional date-only fields (`start_date`, `deadline`, `target_date`, `scheduled_at`, `due_at`) must be valid real calendar `YYYY-MM-DD` strings.
5. Portfolio limits: max 1 `main`, max 2 `secondary` with unique slots `1`/`2`; non-active projects must have `attention_role = "none"` and `attention_slot = null`.
6. Referential integrity:
   - `milestone.project_id` exists in `projects`.
   - `task.project_id` exists in `projects`; optional `task.milestone_id` exists and belongs to the same project.
   - `project.next_action_task_id` (when set) points to an open, non-deleted task in the same project.
   - `inbox_item.project_id` (when set) exists in `projects`; converted items reference an existing `task` or `project`.
