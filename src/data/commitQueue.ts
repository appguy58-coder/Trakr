import type { TrakrSnapshot } from '../domain/types';

export interface CommitOutcome<T> {
  ok: boolean;
  value?: T;
  snapshot?: TrakrSnapshot;
  revision?: number;
  error?: Error;
}

export interface CommitQueueOptions {
  initialSnapshot: TrakrSnapshot;
  initialRevision?: number;
  save: (snapshot: TrakrSnapshot, revision: number) => Promise<void>;
  onCommitted?: (snapshot: TrakrSnapshot, revision: number, meta: { silent: boolean }) => void;
}

/**
 * Serialized FIFO mutation & persistence queue.
 * - Eliminates stale React closure races during rapid taps (e.g., completing two tasks quickly).
 * - Updates the committed snapshot and revision ONLY after durable persistence succeeds.
 * - Safe retry: a failed mutation can be re-run against the latest committed snapshot rather than
 *   overwriting newer committed changes with an older snapshot.
 */
export class CommitQueue {
  private current: TrakrSnapshot;
  private revision: number;
  private tail: Promise<void> = Promise.resolve();
  private readonly save: (snapshot: TrakrSnapshot, revision: number) => Promise<void>;
  private readonly onCommitted?: (
    snapshot: TrakrSnapshot,
    revision: number,
    meta: { silent: boolean }
  ) => void;

  constructor(options: CommitQueueOptions) {
    this.current = options.initialSnapshot;
    this.revision = options.initialRevision ?? 0;
    this.save = options.save;
    this.onCommitted = options.onCommitted;
  }

  getSnapshot(): TrakrSnapshot {
    return this.current;
  }

  getRevision(): number {
    return this.revision;
  }

  replaceExternal(snapshot: TrakrSnapshot, revision: number): void {
    this.current = snapshot;
    this.revision = revision;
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

      const nextRevision = this.revision + 1;
      try {
        await this.save(computed.snapshot, nextRevision);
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
        resolveOutcome({ ok: false, error });
      }
    };

    // Keep queue alive even after rejections
    this.tail = this.tail.then(run, run);
    return resultPromise;
  }
}
