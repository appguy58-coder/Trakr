import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AttentionRole,
  CURRENT_SCHEMA_VERSION,
  Priority,
  ProjectStatus,
  TaskStatus,
  type TrakrSnapshot,
} from '../domain/types';
import { CommitQueue } from './commitQueue';
import {
  StoredDataCorruptError,
  createEmptySnapshot,
  unwrapAndMigrateStoredData,
  wrapSnapshotEnvelope,
} from './migrations';
import {
  RevisionConflictError,
  compareLegacyWithPrimary,
  formatRawCorruptExport,
  importLegacyFallbackToIndexedDb,
  readLegacyFallback,
} from './storage';
import { createProjectMut, createTaskMut, updateProjectMut } from './mutations';

function makeMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem(key: string): string | null {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
  };
}

function makeProjectSnapshot(name: string, notes: string | null = null, createdAt = 100): TrakrSnapshot {
  const base = createEmptySnapshot();
  const created = createProjectMut(
    base,
    {
      name,
      desired_outcome: `Complete ${name}`,
      priority: Priority.Medium,
      status: ProjectStatus.Active,
      attention_role: AttentionRole.Main,
    },
    createdAt
  );
  if (notes !== null) {
    return updateProjectMut(created.snapshot, created.project.id, { notes }, createdAt);
  }
  return created.snapshot;
}

test('two competing CommitQueue tabs sharing a CAS store prevent silent cross-tab overwrite', async () => {
  const initial = makeProjectSnapshot('Shared Project', 'v1 note', 100);
  const projectId = initial.projects[0].id;

  let persistedSnapshot = initial;
  let persistedRevision = 1;

  const casSave = async (
    snap: TrakrSnapshot,
    nextRev: number,
    expectedRev: number
  ): Promise<void> => {
    await new Promise((r) => setTimeout(r, 10));
    if (persistedRevision !== expectedRev) {
      throw new RevisionConflictError(expectedRev, persistedRevision, persistedSnapshot, {
        revision: persistedRevision,
        snapshot: persistedSnapshot,
      });
    }
    persistedSnapshot = snap;
    persistedRevision = nextRev;
  };

  let tabBConflictFired = false;
  const tabA = new CommitQueue({
    initialSnapshot: initial,
    initialRevision: 1,
    save: casSave,
  });
  const tabB = new CommitQueue({
    initialSnapshot: initial,
    initialRevision: 1,
    save: casSave,
    onConflict: () => {
      tabBConflictFired = true;
    },
  });

  const [resA, resB] = await Promise.all([
    tabA.enqueue((latest) => ({
      snapshot: updateProjectMut(latest, projectId, { notes: 'Tab A edit' }),
    })),
    tabB.enqueue((latest) => ({
      snapshot: updateProjectMut(latest, projectId, { notes: 'Tab B stale edit' }),
    })),
  ]);

  assert.equal(resA.ok, true);
  assert.equal(resB.ok, false);
  assert.equal(resB.conflict, true);
  assert.equal(resB.actualRevision, 2);
  assert.equal(tabBConflictFired, true);
  assert.equal(persistedRevision, 2);
  assert.equal(persistedSnapshot.projects[0].notes, 'Tab A edit');
  assert.equal(tabB.getRevision(), 1);
});

test('CommitQueue buffers replaceExternal during in-flight commits and reconciles safely', async () => {
  const initial = makeProjectSnapshot('Race Test', 'start', 100);
  const projectId = initial.projects[0].id;
  const externalNewer = updateProjectMut(initial, projectId, { notes: 'External rev 3' }, 300);
  const externalStale = updateProjectMut(initial, projectId, { notes: 'External rev 2' }, 200);

  let releaseSave!: () => void;
  let commitSilentFlag: boolean | null = null;
  const appliedExternalRevs: number[] = [];
  let failNext = false;

  const queue = new CommitQueue({
    initialSnapshot: initial,
    initialRevision: 1,
    save: async () => {
      await new Promise<void>((resolve) => {
        releaseSave = resolve;
      });
      if (failNext) {
        failNext = false;
        throw new RevisionConflictError(1, 2, externalStale, null);
      }
    },
    onCommitted: (_snap, _rev, meta) => {
      commitSilentFlag = meta.silent;
    },
    onExternalApplied: (_snap, rev) => {
      appliedExternalRevs.push(rev);
    },
  });

  // Case 1: external rev 3 arrives during successful local save to rev 2 -> rev 3 wins after commit
  const p1 = queue.enqueue(
    (latest) => ({ snapshot: updateProjectMut(latest, projectId, { notes: 'Local rev 2' }, 200) }),
    { silent: true }
  );
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(queue.isBusy(), true);
  queue.replaceExternal(externalNewer, 3);
  assert.equal(queue.getRevision(), 1, 'must not clobber revision while in flight');
  releaseSave();
  const r1 = await p1;
  assert.equal(r1.ok, true);
  assert.equal(commitSilentFlag, true, 'silent flag must be preserved for cloud sync');
  assert.equal(queue.getRevision(), 3);
  assert.equal(queue.getSnapshot().projects[0].notes, 'External rev 3');
  assert.deepEqual(appliedExternalRevs, [3]);

  // Case 2: external rev 3 (equal) arrives during successful local save to rev 4 -> keep local rev 4
  const p2 = queue.enqueue((latest) => ({
    snapshot: updateProjectMut(latest, projectId, { notes: 'Local rev 4' }, 400),
  }));
  await new Promise((r) => setTimeout(r, 5));
  queue.replaceExternal(externalStale, 2);
  releaseSave();
  const r2 = await p2;
  assert.equal(r2.ok, true);
  assert.equal(queue.getRevision(), 4);
  assert.equal(queue.getSnapshot().projects[0].notes, 'Local rev 4');

  // Case 3: external rev 5 arrives during failed local save -> external rev 5 is applied
  failNext = true;
  const externalRev5 = updateProjectMut(initial, projectId, { notes: 'External rev 5' }, 500);
  const p3 = queue.enqueue((latest) => ({
    snapshot: updateProjectMut(latest, projectId, { notes: 'Failed local' }, 500),
  }));
  await new Promise((r) => setTimeout(r, 5));
  queue.replaceExternal(externalRev5, 5);
  releaseSave();
  const r3 = await p3;
  assert.equal(r3.ok, false);
  assert.equal(r3.conflict, true);
  assert.equal(queue.getRevision(), 5);
  assert.equal(queue.getSnapshot().projects[0].notes, 'External rev 5');
});

test('readLegacyFallback and compareLegacyWithPrimary preserve keys and classify recovery cases', () => {
  const legacySnap = makeProjectSnapshot('Legacy Project', 'old note', 100);
  const newerLegacyEnv = wrapSnapshotEnvelope(legacySnap, 5000, 4);
  const olderLegacyEnv = wrapSnapshotEnvelope(legacySnap, 1000, 1);

  // Valid legacy key is read without deleting it
  const validStore = makeMemoryStorage({
    trakr_snapshot_v1: JSON.stringify(newerLegacyEnv),
  });
  const entry = readLegacyFallback(validStore);
  assert.equal(entry.status, 'valid');
  assert.equal(validStore.getItem('trakr_snapshot_v1') !== null, true);

  // Empty primary + valid legacy -> offer recovery
  assert.equal(
    compareLegacyWithPrimary(
      { hasRecord: false, snapshot: createEmptySnapshot(), updated_at: 0, revision: 0 },
      entry
    ),
    'offer_recovery_empty_primary'
  );

  // Non-empty primary older than legacy -> offer recovery
  const primarySnap = makeProjectSnapshot('Primary Project', null, 200);
  assert.equal(
    compareLegacyWithPrimary(
      { hasRecord: true, snapshot: primarySnap, updated_at: 2000, revision: 2 },
      entry
    ),
    'offer_recovery_newer_fallback'
  );

  // Same timestamp, higher legacy revision -> offer recovery
  const sameTsPrimary = { hasRecord: true, snapshot: primarySnap, updated_at: 5000, revision: 3 };
  assert.equal(compareLegacyWithPrimary(sameTsPrimary, entry), 'offer_recovery_newer_fallback');

  // Newer primary + older legacy -> use primary
  const olderEntry = readLegacyFallback(
    makeMemoryStorage({ trakr_snapshot_v1: JSON.stringify(olderLegacyEnv) })
  );
  assert.equal(
    compareLegacyWithPrimary(
      { hasRecord: true, snapshot: primarySnap, updated_at: 9000, revision: 5 },
      olderEntry
    ),
    'use_primary'
  );

  // Corrupt JSON fallback preserved and reported
  const corruptStore = makeMemoryStorage({ trakr_fallback_v1: '{broken-json' });
  const corruptEntry = readLegacyFallback(corruptStore);
  assert.equal(corruptEntry.status, 'corrupt');
  assert.equal(
    compareLegacyWithPrimary(
      { hasRecord: true, snapshot: primarySnap, updated_at: 9000, revision: 5 },
      corruptEntry
    ),
    'report_corrupt_fallback'
  );
  assert.equal(corruptStore.getItem('trakr_fallback_v1'), '{broken-json');

  // Future schema fallback preserved and reported as corrupt/unsupported
  const futureStore = makeMemoryStorage({
    trakr_snapshot_v1: JSON.stringify({
      schema_version: CURRENT_SCHEMA_VERSION + 5,
      updated_at: 99999,
      snapshot: legacySnap,
    }),
  });
  const futureEntry = readLegacyFallback(futureStore);
  assert.equal(futureEntry.status, 'corrupt');
  assert.equal(futureStore.getItem('trakr_snapshot_v1') !== null, true);
});

test('importLegacyFallbackToIndexedDb deletes legacy key ONLY after verified durable write', async () => {
  const legacySnap = makeProjectSnapshot('Recovered', 'safe', 100);
  const env = wrapSnapshotEnvelope(legacySnap, 5000, 2);
  const storage = makeMemoryStorage({ trakr_snapshot_v1: JSON.stringify(env) });
  const entry = readLegacyFallback(storage);
  assert.equal(entry.status, 'valid');

  // 1. Save failure -> legacy key remains untouched
  await assert.rejects(
    () =>
      importLegacyFallbackToIndexedDb(entry, 0, {
        save: async () => {
          throw new Error('Quota exceeded');
        },
        load: async () => ({
          snapshot: createEmptySnapshot(),
          revision: 0,
          updated_at: 0,
          hasRecord: false,
          migrated: false,
        }),
        storage,
      }),
    /Quota exceeded/
  );
  assert.ok(storage.getItem('trakr_snapshot_v1'));

  // 2. Read-back mismatch -> legacy key remains untouched
  await assert.rejects(
    () =>
      importLegacyFallbackToIndexedDb(entry, 0, {
        save: async () => {},
        load: async () => ({
          snapshot: createEmptySnapshot(),
          revision: 1,
          updated_at: 5000,
          hasRecord: true,
          migrated: false,
        }),
        storage,
      }),
    /could not be verified/i
  );
  assert.ok(storage.getItem('trakr_snapshot_v1'));

  // 3. Verified save + read-back -> legacy key removed after verification
  let dbSnap: TrakrSnapshot | null = null;
  let dbRev = 0;
  const verified = await importLegacyFallbackToIndexedDb(entry, 0, {
    save: async (snap, nextRev) => {
      dbSnap = snap;
      dbRev = nextRev;
    },
    load: async () => ({
      snapshot: dbSnap!,
      revision: dbRev,
      updated_at: 6000,
      hasRecord: dbSnap !== null,
      migrated: false,
    }),
    storage,
  });
  assert.equal(verified.revision, 1);
  assert.equal(verified.snapshot.projects[0].name, 'Recovered');
  assert.equal(storage.getItem('trakr_snapshot_v1'), null);
});

test('unwrapAndMigrateStoredData enforces full v2 validation, strict revision checks, and preserves rawData', () => {
  const valid = makeProjectSnapshot('Valid', null, 100);
  const projectId = valid.projects[0].id;
  const withTask = createTaskMut(valid, { project_id: projectId, title: 'Task A' }, 110).snapshot;

  // Invalid revision metadata values must throw StoredDataCorruptError (never silently coerce to 0)
  for (const badRevision of ['abc', -1, 1.5, null, Number.NaN]) {
    const rawEnv = {
      schema_version: CURRENT_SCHEMA_VERSION,
      updated_at: 1000,
      revision: badRevision,
      snapshot: withTask,
    };
    assert.throws(
      () => unwrapAndMigrateStoredData(rawEnv),
      (err: unknown) => {
        assert.ok(err instanceof StoredDataCorruptError);
        assert.equal(err.rawData, rawEnv);
        return true;
      }
    );
  }

  // Invalid updated_at metadata throws StoredDataCorruptError
  const badTsEnv = {
    schema_version: CURRENT_SCHEMA_VERSION,
    updated_at: -5,
    revision: 1,
    snapshot: withTask,
  };
  assert.throws(
    () => unwrapAndMigrateStoredData(badTsEnv),
    (err: unknown) => err instanceof StoredDataCorruptError && err.rawData === badTsEnv
  );

  // Current-schema v2 record with unknown enum throws StoredDataCorruptError preserving full envelope
  const badEnumEnv = wrapSnapshotEnvelope(
    {
      ...withTask,
      projects: [{ ...withTask.projects[0], status: 'mystery' as ProjectStatus }],
    },
    1000,
    3
  );
  assert.throws(
    () => unwrapAndMigrateStoredData(badEnumEnv),
    (err: unknown) => err instanceof StoredDataCorruptError && err.rawData === badEnumEnv
  );

  // Current-schema v2 record with duplicate ID throws
  const dupIdEnv = wrapSnapshotEnvelope(
    {
      ...withTask,
      tasks: [withTask.tasks[0], { ...withTask.tasks[0] }],
    },
    1000,
    3
  );
  assert.throws(
    () => unwrapAndMigrateStoredData(dupIdEnv),
    (err: unknown) => err instanceof StoredDataCorruptError && err.rawData === dupIdEnv
  );

  // Current-schema v2 record with broken FK throws
  const brokenFkEnv = wrapSnapshotEnvelope(
    {
      ...withTask,
      tasks: [{ ...withTask.tasks[0], project_id: 'does-not-exist' }],
    },
    1000,
    3
  );
  assert.throws(
    () => unwrapAndMigrateStoredData(brokenFkEnv),
    (err: unknown) => err instanceof StoredDataCorruptError && err.rawData === brokenFkEnv
  );

  // Current-schema v2 record with invalid calendar date throws
  const badDateEnv = wrapSnapshotEnvelope(
    {
      ...withTask,
      projects: [{ ...withTask.projects[0], deadline: '2026-02-30' }],
    },
    1000,
    3
  );
  assert.throws(
    () => unwrapAndMigrateStoredData(badDateEnv),
    (err: unknown) => err instanceof StoredDataCorruptError && err.rawData === badDateEnv
  );

  // Current-schema v2 record with next_action pointing to completed task throws
  const badNextActionEnv = wrapSnapshotEnvelope(
    {
      ...withTask,
      projects: [{ ...withTask.projects[0], next_action_task_id: withTask.tasks[0].id }],
      tasks: [{ ...withTask.tasks[0], status: TaskStatus.Completed, completed_at: 120 }],
    },
    1000,
    3
  );
  assert.throws(
    () => unwrapAndMigrateStoredData(badNextActionEnv),
    (err: unknown) => err instanceof StoredDataCorruptError && err.rawData === badNextActionEnv
  );

  // Valid v2 envelope with integer revision passes
  const okRes = unwrapAndMigrateStoredData(wrapSnapshotEnvelope(withTask, 1234, 7));
  assert.equal(okRes.revision, 7);
  assert.equal(okRes.updated_at, 1234);
  assert.equal(okRes.migrated, false);

  // formatRawCorruptExport safely handles circular references and BigInt
  const circular: Record<string, unknown> = { big: 42n };
  circular.self = circular;
  const exported = formatRawCorruptExport(circular);
  assert.match(exported, /"42"/);
  assert.match(exported, /\[Circular\]/);
});
