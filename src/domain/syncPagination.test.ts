import assert from 'node:assert/strict';
import test from 'node:test';
import { computeNextSyncCheckpoint, paginateCollection } from './syncPagination';
import { mergeSnapshotsLWW } from './sync';
import { createEmptySnapshot } from '../data/migrations';
import {
  AttentionRole,
  Priority,
  ProjectStatus,
  type TrakrSnapshot,
} from './types';

function makeDocs(count: number, prefix = 'doc'): Array<{ id: string }> {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${String(i).padStart(5, '0')}`,
  }));
}

function makeCursorFetcher<T extends { id: string }>(dataset: T[]) {
  return async (cursor: T | null, limit: number): Promise<T[]> => {
    const start = cursor ? dataset.findIndex((d) => d.id === cursor.id) + 1 : 0;
    return dataset.slice(start, start + limit);
  };
}

test('empty collection completes in one fetch with zero items', async () => {
  const res = await paginateCollection<{ id: string }>({
    pageSize: 250,
    fetchPage: makeCursorFetcher<{ id: string }>([]),
  });
  assert.equal(res.complete, true);
  assert.equal(res.hitLimit, false);
  assert.equal(res.pagesFetched, 1);
  assert.equal(res.items.length, 0);
  assert.equal(res.lastCursor, null);
});

test('collection smaller than one page completes cleanly', async () => {
  const res = await paginateCollection({
    pageSize: 250,
    fetchPage: makeCursorFetcher(makeDocs(42)),
  });
  assert.equal(res.complete, true);
  assert.equal(res.hitLimit, false);
  assert.equal(res.pagesFetched, 1);
  assert.equal(res.items.length, 42);
});

test('collection of exactly one page completes cleanly without false truncation', async () => {
  const res = await paginateCollection({
    pageSize: 100,
    maxPages: 1,
    fetchPage: makeCursorFetcher(makeDocs(100)),
  });
  assert.equal(res.complete, true);
  assert.equal(res.hitLimit, false);
  assert.equal(res.pagesFetched, 1);
  assert.equal(res.items.length, 100);
});

test('paginateCollection fetches multi-page results completely without skipping (including >500 activity records)', async () => {
  const dataset = makeDocs(1240, 'act');
  const res = await paginateCollection<{ id: string }>({
    pageSize: 250,
    maxPages: 40,
    getKey: (d) => d.id,
    fetchPage: makeCursorFetcher(dataset),
  });

  assert.equal(res.complete, true);
  assert.equal(res.hitLimit, false);
  assert.equal(res.items.length, 1240);
  assert.equal(res.pagesFetched, 5);
  assert.equal(res.duplicatesSkipped, 0);
  assert.equal(res.items[0].id, 'act-00000');
  assert.equal(res.items[1239].id, 'act-01239');
});

test('maximum-page boundary: exact multiple is complete; max + 1 is incomplete', async () => {
  const exact = await paginateCollection({
    pageSize: 10,
    maxPages: 4,
    fetchPage: makeCursorFetcher(makeDocs(40)),
  });
  assert.equal(exact.complete, true);
  assert.equal(exact.hitLimit, false);
  assert.equal(exact.items.length, 40);

  const overflow = await paginateCollection({
    pageSize: 10,
    maxPages: 4,
    fetchPage: makeCursorFetcher(makeDocs(41)),
  });
  assert.equal(overflow.complete, false);
  assert.equal(overflow.hitLimit, true);
  assert.equal(overflow.pagesFetched, 4);
  assert.equal(overflow.items.length, 40);
  assert.equal(overflow.lastCursor?.id, 'doc-00039');
});

test('resumes cleanly from a saved cursor', async () => {
  const dataset = makeDocs(55);
  const fetcher = makeCursorFetcher(dataset);

  const first = await paginateCollection({
    pageSize: 10,
    maxPages: 4,
    fetchPage: fetcher,
  });
  assert.equal(first.complete, false);

  const second = await paginateCollection({
    pageSize: 10,
    maxPages: 4,
    initialCursor: first.lastCursor,
    fetchPage: fetcher,
  });
  assert.equal(second.complete, true);
  assert.equal(first.items.length + second.items.length, 55);
});

test('interrupted pagination rejects instead of silently reporting complete', async () => {
  const dataset = makeDocs(30);
  let calls = 0;
  await assert.rejects(
    () =>
      paginateCollection<{ id: string }>({
        pageSize: 10,
        maxRetries: 0,
        fetchPage: async (cursor, take) => {
          calls += 1;
          if (calls === 2) throw new Error('Network dropped mid-sync');
          return makeCursorFetcher(dataset)(cursor, take);
        },
      }),
    /Network dropped mid-sync/
  );
});

test('retried downloads recover cleanly from transient single-page failure', async () => {
  const dataset = makeDocs(25);
  let failedOnce = false;
  const res = await paginateCollection<{ id: string }>({
    pageSize: 10,
    maxRetries: 1,
    getKey: (d) => d.id,
    fetchPage: async (cursor, take) => {
      if (!failedOnce && cursor?.id === 'doc-00009') {
        failedOnce = true;
        throw new Error('Transient timeout');
      }
      return makeCursorFetcher(dataset)(cursor, take);
    },
  });
  assert.equal(failedOnce, true);
  assert.equal(res.complete, true);
  assert.equal(res.items.length, 25);
});

test('duplicate records across overlapping pages are deduplicated via getKey', async () => {
  const pages = [
    [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    [{ id: 'c' }, { id: 'd' }],
  ];
  let idx = 0;
  const res = await paginateCollection({
    pageSize: 3,
    getKey: (d) => d.id,
    fetchPage: async () => pages[idx++] ?? [],
  });
  assert.equal(res.complete, true);
  assert.equal(res.duplicatesSkipped, 1);
  assert.deepEqual(
    res.items.map((d) => d.id),
    ['a', 'b', 'c', 'd']
  );
});

test('computeNextSyncCheckpoint refuses to advance on incomplete pull or failed local commit', () => {
  assert.equal(
    computeNextSyncCheckpoint({
      previousCheckpoint: 5000,
      candidateCheckpoint: 9000,
      pullComplete: false,
      localCommitOk: true,
    }),
    5000
  );
  assert.equal(
    computeNextSyncCheckpoint({
      previousCheckpoint: 5000,
      candidateCheckpoint: 9000,
      pullComplete: true,
      localCommitOk: false,
    }),
    5000
  );
  assert.equal(
    computeNextSyncCheckpoint({
      previousCheckpoint: 5000,
      candidateCheckpoint: 9000,
      pullComplete: true,
      localCommitOk: true,
    }),
    9000
  );
});

test('repeated inclusive boundary merges are idempotent with no duplicate activity records', () => {
  const base: TrakrSnapshot = {
    ...createEmptySnapshot(),
    projects: [
      {
        id: 'p1',
        name: 'Sync Check',
        description: null,
        desired_outcome: 'No dupes',
        priority: Priority.High,
        status: ProjectStatus.Active,
        attention_role: AttentionRole.Main,
        attention_slot: null,
        start_date: null,
        deadline: null,
        next_action_task_id: null,
        notes: null,
        created_at: 1000,
        updated_at: 2000,
        completed_at: null,
        archived_at: null,
      },
    ],
    activity_records: [
      {
        id: 'a1',
        entity_type: 'project',
        entity_id: 'p1',
        event_type: 'project_created',
        summary: 'Created Sync Check',
        before_json: null,
        after_json: null,
        created_at: 2000,
      },
    ],
  };

  const first = mergeSnapshotsLWW(createEmptySnapshot(), base);
  assert.equal(first.snapshot.activity_records.length, 1);

  const second = mergeSnapshotsLWW(first.snapshot, base);
  assert.equal(second.changedFromLocal, false);
  assert.equal(second.snapshot.activity_records.length, 1);
});
