import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { CANONICAL_CHECKSUM_ALGORITHM } from '../domain/types';
import { createBackupPayload, sha256Hex, validateBackupJson } from '../domain/backup';

const fixtureDir = path.join('docs', 'fixtures', 'backup');

function readFixture(name: string): string {
  return fs.readFileSync(path.join(fixtureDir, name), 'utf8');
}

test('pure-TS sha256Hex matches Node crypto SHA-256 including UTF-8 emoji and quotes', () => {
  const samples = ['', 'trakr', 'Quoted "note" & unicode 🚀\nline2', '{"a":1,"b":"✓"}'];
  for (const s of samples) {
    const expected = crypto.createHash('sha256').update(s, 'utf8').digest('hex');
    assert.equal(sha256Hex(s), expected, `SHA-256 mismatch for ${JSON.stringify(s)}`);
  }
});

test('validates canonical web export, reordered-key variant, legacy web v1, and legacy Android SHA-256 backups', () => {
  const canonical = validateBackupJson(readFixture('valid_canonical_web.json'));
  assert.equal(canonical.ok, true);
  if (!canonical.ok) return;
  assert.equal(canonical.payload.checksum_algorithm, CANONICAL_CHECKSUM_ALGORITHM);

  const reordered = validateBackupJson(readFixture('valid_reordered_keys.json'));
  assert.equal(reordered.ok, true);
  if (!reordered.ok) return;
  assert.equal(reordered.payload.checksum, canonical.payload.checksum);

  const legacyWeb = validateBackupJson(readFixture('valid_legacy_web.json'));
  assert.equal(legacyWeb.ok, true);

  const legacyAndroidCanon = validateBackupJson(readFixture('valid_legacy_android_sha256.json'));
  assert.equal(legacyAndroidCanon.ok, true);

  const legacyAndroidRaw = validateBackupJson(readFixture('valid_legacy_android_sha256_raw.json'));
  assert.equal(legacyAndroidRaw.ok, true);

  // Round-trip re-export upgrades to canonical format cleanly and preserves all records
  const reExported = createBackupPayload(canonical.payload.tables, 1735550000000);
  assert.equal(reExported.checksum_algorithm, CANONICAL_CHECKSUM_ALGORITHM);
  assert.equal(reExported.checksum, canonical.payload.checksum);
  assert.equal(reExported.tables.projects.length, canonical.payload.tables.projects.length);
  assert.equal(reExported.tables.milestones.length, canonical.payload.tables.milestones.length);
  assert.equal(reExported.tables.tasks.length, canonical.payload.tables.tasks.length);
  assert.equal(reExported.tables.inbox_items.length, canonical.payload.tables.inbox_items.length);
  assert.equal(reExported.tables.activity_records.length, canonical.payload.tables.activity_records.length);
  assert.equal(reExported.tables.preferences.length, canonical.payload.tables.preferences.length);
});

test('rejects every invalid shared fixture with actionable errors', () => {
  const cases: Array<[string, RegExp]> = [
    ['invalid_corrupted_checksum.json', /checksum mismatch/i],
    ['invalid_unknown_algorithm.json', /unsupported backup checksum algorithm/i],
    ['invalid_legacy_android_sha256.json', /legacy SHA-256.*mismatch/i],
    ['invalid_missing_table.json', /missing table/i],
    ['invalid_future_schema.json', /newer than this app supports/i],
    ['invalid_orphan_fk.json', /missing project/i],
    ['invalid_duplicate_id.json', /duplicate project/i],
    ['invalid_two_main_projects.json', /Main.*Secondary/i],
    ['invalid_inbox_conversion.json', /missing task/i],
  ];

  for (const [file, pattern] of cases) {
    const res = validateBackupJson(readFixture(file));
    assert.equal(res.ok, false, `Expected ${file} to be rejected`);
    if (!res.ok) {
      assert.match(res.error, pattern, `Unexpected error for ${file}: ${res.error}`);
    }
  }
});
