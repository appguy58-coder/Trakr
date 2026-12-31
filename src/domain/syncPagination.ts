/**
 * Pure, checkpoint-safe pagination helpers shared conceptually with Android `SyncPagination.kt`.
 * Guarantees no collection is silently truncated, supports bounded transient retries, and
 * deduplicates overlapping/retried pages when `getKey` is provided.
 */

export interface PaginatedResult<T> {
  items: T[];
  complete: boolean;
  hitLimit: boolean;
  pagesFetched: number;
  lastCursor: T | null;
  duplicatesSkipped: number;
}

export interface PaginateOptions<T> {
  pageSize: number;
  maxPages?: number;
  /** Initial cursor to resume from after a previous incomplete pull. */
  initialCursor?: T | null;
  /** Optional unique key extractor to drop duplicates across retried/overlapping pages. */
  getKey?: (item: T) => string;
  /** Number of extra retry attempts per page on transient failures. */
  maxRetries?: number;
  fetchPage: (cursor: T | null, limit: number) => Promise<T[]>;
}

async function fetchPageWithRetry<T>(
  fetchPage: (cursor: T | null, limit: number) => Promise<T[]>,
  cursor: T | null,
  limit: number,
  maxRetries: number
): Promise<T[]> {
  let attempt = 0;
  while (true) {
    try {
      return await fetchPage(cursor, limit);
    } catch (err) {
      if (attempt >= maxRetries) {
        throw err;
      }
      attempt += 1;
    }
  }
}

/**
 * Fetches pages sequentially using cursor-based `startAfter` semantics.
 * When `maxPages` is reached on a full page, executes a 1-item probe so exact
 * multiples of `pageSize` are correctly reported as `complete: true` while
 * genuine remaining data is explicitly returned as `complete: false, hitLimit: true`.
 */
export async function paginateCollection<T>({
  pageSize,
  maxPages = 40,
  initialCursor = null,
  getKey,
  maxRetries = 1,
  fetchPage,
}: PaginateOptions<T>): Promise<PaginatedResult<T>> {
  const items: T[] = [];
  const seenKeys = getKey ? new Set<string>() : null;
  let cursor: T | null = initialCursor;
  let pagesFetched = 0;
  let duplicatesSkipped = 0;

  if (pageSize <= 0 || maxPages <= 0) {
    return {
      items,
      complete: false,
      hitLimit: true,
      pagesFetched: 0,
      lastCursor: cursor,
      duplicatesSkipped: 0,
    };
  }

  for (let page = 0; page < maxPages; page++) {
    const pageDocs = await fetchPageWithRetry(fetchPage, cursor, pageSize, maxRetries);
    pagesFetched += 1;

    if (pageDocs.length === 0) {
      return {
        items,
        complete: true,
        hitLimit: false,
        pagesFetched,
        lastCursor: cursor,
        duplicatesSkipped,
      };
    }

    for (const doc of pageDocs) {
      if (seenKeys && getKey) {
        const key = getKey(doc);
        if (seenKeys.has(key)) {
          duplicatesSkipped += 1;
          continue;
        }
        seenKeys.add(key);
      }
      items.push(doc);
    }

    cursor = pageDocs[pageDocs.length - 1];

    if (pageDocs.length < pageSize) {
      return {
        items,
        complete: true,
        hitLimit: false,
        pagesFetched,
        lastCursor: cursor,
        duplicatesSkipped,
      };
    }
  }

  // Defensive limit reached after a full page: probe 1 extra item to avoid false positives.
  const probe = await fetchPageWithRetry(fetchPage, cursor, 1, maxRetries);
  if (probe.length === 0) {
    return {
      items,
      complete: true,
      hitLimit: false,
      pagesFetched,
      lastCursor: cursor,
      duplicatesSkipped,
    };
  }

  return {
    items,
    complete: false,
    hitLimit: true,
    pagesFetched,
    lastCursor: cursor,
    duplicatesSkipped,
  };
}

/**
 * Computes the next safe sync checkpoint.
 * Checkpoint advances ONLY when every collection completed AND the local commit succeeded.
 */
export function computeNextSyncCheckpoint(params: {
  previousCheckpoint: number;
  candidateCheckpoint: number;
  pullComplete: boolean;
  localCommitOk: boolean;
}): number {
  if (!params.pullComplete || !params.localCommitOk) {
    return params.previousCheckpoint;
  }
  return Math.max(params.previousCheckpoint, params.candidateCheckpoint);
}
