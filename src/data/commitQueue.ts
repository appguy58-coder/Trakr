import type { TrakrSnapshot } from '../domain/types';
import { isRevisionConflictError } from './storage';

export interface CommitOutcome<T> {
  ok: boolean;
  value?: T;
  snapshot?: TrakrSnapshot;
  revision?: number;
  conflict?: boolean;
  actualRevision?: number;
  storedSnapshot?: TrakrSnapshot | null;
  error?: Error;
}

export interface ConflictInfo {
  expectedRevision: number;
  actualRevision?: number;
  storedSnapshot?: TrakrSnapshot | null;
  error: Error;
}

export interface CommitQueueOptions {
  initialSnapshot: TrakrSnapshot;
  initialRevision?: number;
  save: (snapshot: TrakrSnapshot, revision: number, expectedRevision: number) => Promise<void>;
  onCommitted?: (snapshot: TrakrSnapshot, revision: number, meta: { silent: boolean }) => void;
  onExternalApplied?: (snapshot: TrakrSnapshot, revision: number) => void;
  onConflict?: (info: ConflictInfo) => void;
}

/**
 * Serialized FIFO mutation & persistence queue.
 * - Eliminates stale React closure races during rapid taps (e.g., completing two tasks quickly).
 * - Passes `expectedRevision` to `save` for compare-and-swap cross-tab overwrite protection.
 * - Buffers incoming external updates while a local write is in flight so mid-commit state is never corrupted.
 * - Updates the committed snapshot and revision ONLY after durable persistence succeeds.
 * - Safe retry: a failed mutation can be re-run against the latest committed snapshot rather than
 *   overwriting newer committed changes with an older snapshot.
 */
export class CommitQueue {
  private current: TrakrSnapshot;
  private revision: number;
  private inFlight = false;
  private pendingExternal: { snapshot: TrakrSnapshot; revision: number } | null = null;
  private tail: Promise<void> = Promise.resolve();
  private readonly save: (
    snapshot: TrakrSnapshot,
    revision: number,
    expectedRevision: number
  ) => Promise<void>;
  private readonly onCommitted?: (
    snapshot: TrakrSnapshot,
    revision: number,
    meta: { silent: boolean }
  ) => void;
  private readonly onExternalApplied?: (snapshot: TrakrSnapshot, revision: number) => void;
  private readonly onConflict?: (info: ConflictInfo) => void;

  constructor(options: CommitQueueOptions) {
    this.current = options.initialSnapshot;
    this.revision = options.initialRevision ?? 0;
    this.save = options.save;
    this.onCommitted = options.onCommitted;
    this.onExternalApplied = options.onExternalApplied;
    this.onConflict = options.onConflict;
  }

  getSnapshot(): TrakrSnapshot {
    return this.current;
  }

  getRevision(): number {
    return this.revision;
  }

  isBusy(): boolean {
    return this.inFlight;
  }

  replaceExternal(snapshot: TrakrSnapshot, revision: number): void {
    if (this.inFlight) {
      if (!this.pendingExternal || revision >= this.pendingExternal.revision) {
        this.pendingExternal = { snapshot, revision };
      }
      return;
    }
    this.current = snapshot;
    this.revision = revision;
    this.onExternalApplied?.(snapshot, revision);
  }

  private flushPendingExternal(localCommitSucceeded: boolean): void {
    const pending = this.pendingExternal;
    this.pendingExternal = null;
    if (!pending) return;

    const shouldApply = localCommitSucceeded
      ? pending.revision > this.revision
      : pending.revision >= this.revision;

    if (shouldApply) {
      this.current = pending.snapshot;
      this.revision = pending.revision;
      this.onExternalApplied?.(pending.snapshot, pending.revision);
    }
  }

  enqueue<T = void>(
    mutate: (latest: TrakrSnapshot) => { snapshot: TrakrSnapshot; value?: T },
    options?: { silent?: boolean }
  ): Promise<CommitOutcome<T>> {
    const silent = Boolean(options?.silent);
    let resolveOutcome!: (outcome: CommitOutcome<T>) => void;
    const resultPromise = new Promise<CommitOutcome<T>>((resolve) => {
      resolveOutcome = resolve;
    });

    const run = async () => {
      let computed: { snapshot: TrakrSnapshot; value?: T };
      try {
        computed = mutate(this.current);
      } catch (err) {
        const error = err instanceof Error ? err : new Error('Change could not be applied.');
        resolveOutcome({ ok: false, error });
        return;
      }

      const expectedRevision = this.revision;
      const nextRevision = expectedRevision + 1;
      this.inFlight = true;
      let succeeded = false;

      try {
        await this.save(computed.snapshot, nextRevision, expectedRevision);
        succeeded = true;
        this.current = computed.snapshot;
        this.revision = nextRevision;
        this.onCommitted?.(computed.snapshot, nextRevision, { silent });
        resolveOutcome({
          ok: true,
          value: computed.value,
          snapshot: computed.snapshot,
          revision: nextRevision,
        });
      } catch (err) {
        const error = err instanceof Error ? err : new Error('Changes could not be saved locally.');
        if (isRevisionConflictError(err)) {
          const info: ConflictInfo = {
            expectedRevision: err.expectedRevision,
            actualRevision: err.actualRevision,
            storedSnapshot: err.storedSnapshot,
            error,
          };
          this.onConflict?.(info);
          resolveOutcome({
            ok: false,
            conflict: true,
            actualRevision: err.actualRevision,
            storedSnapshot: err.storedSnapshot,
            error,
          });
        } else {
          resolveOutcome({ ok: false, error });
        }
      } finally {
        this.inFlight = false;
        this.flushPendingExternal(succeeded);
      }
    };

    // Keep queue alive even after rejections
    this.tail = this.tail.then(run, run);
    return resultPromise;
  }
}
