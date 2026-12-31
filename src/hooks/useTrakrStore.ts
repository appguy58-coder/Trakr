import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { BackupPayload, TrakrSnapshot } from '../domain/types';
import { DomainError } from '../domain/rules';
import { createBackupPayload } from '../domain/backup';
import { migrateSnapshot } from '../data/migrations';
import { CommitQueue } from '../data/commitQueue';
import { setPreferenceMut, getHasCompletedOnboarding } from '../data/mutations';
import {
  type LegacyComparisonResult,
  type LegacyFallbackEntry,
  SYNC_CHANNEL_NAME,
  StoredDataCorruptError,
  type SyncMessage,
  compareLegacyWithPrimary,
  countSubstantiveRecords,
  createEmptySnapshot,
  downloadJsonFile,
  generateId,
  importLegacyFallbackToIndexedDb,
  loadSnapshotWithMeta,
  readLegacyFallback,
  requestPersistentStorage,
  saveSnapshotAtomic,
} from '../data/storage';
import { parseHashToRoute, type Route } from '../navigation/routes';

export interface PendingSaveFailure {
  message: string;
  retry: () => Promise<boolean>;
}

export interface LegacyRecoveryState {
  entry: Exclude<LegacyFallbackEntry, { status: 'none' }>;
  comparison: LegacyComparisonResult;
  primaryUpdatedAt: number;
  busy: boolean;
  error: string | null;
}

interface UseTrakrStoreOptions {
  isFormDirtyRef: MutableRefObject<boolean>;
  notifyLocalCommitRef: MutableRefObject<((next: TrakrSnapshot) => void) | null>;
  showToast: (msg: string) => void;
  onInitialRoute: (stack: Route[], reminderParam: string | null) => void;
  onResetToHome: () => void;
}

export function useTrakrStore({
  isFormDirtyRef,
  notifyLocalCommitRef,
  showToast,
  onInitialRoute,
  onResetToHome,
}: UseTrakrStoreOptions) {
  const [snapshot, setSnapshot] = useState<TrakrSnapshot>(() => createEmptySnapshot());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadErrorRaw, setLoadErrorRaw] = useState<{ hasRaw: boolean; raw: unknown } | null>(null);
  const [legacyRecovery, setLegacyRecovery] = useState<LegacyRecoveryState | null>(null);
  const [saveError, setSaveError] = useState<PendingSaveFailure | null>(null);
  const [externalSyncNotice, setExternalSyncNotice] = useState<string | null>(null);
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);

  const tabIdRef = useRef<string>(generateId());
  const syncChannelRef = useRef<BroadcastChannel | null>(null);
  const commitQueueRef = useRef<CommitQueue | null>(null);
  const saveErrorRef = useRef<PendingSaveFailure | null>(null);
  saveErrorRef.current = saveError;

  const onInitialRouteRef = useRef(onInitialRoute);
  onInitialRouteRef.current = onInitialRoute;

  const reloadFromIndexedDb = useCallback(async () => {
    try {
      const meta = await loadSnapshotWithMeta();
      commitQueueRef.current?.replaceExternal(meta.snapshot, meta.revision);
      setSnapshot(meta.snapshot);
      setExternalSyncNotice(null);
      setSaveError(null);
      showToast('Synced latest changes');
    } catch (err) {
      setExternalSyncNotice(
        err instanceof Error ? err.message : 'Unable to reload latest changes from IndexedDB.'
      );
    }
  }, [showToast]);

  useEffect(() => {
    let mounted = true;
    const params = new URLSearchParams(window.location.search);
    const autoStart = params.get('autostart') === '1';
    const reminderParam = params.get('reminder');
    const hashRoute = parseHashToRoute(window.location.hash);

    loadSnapshotWithMeta()
      .then((meta) => {
        if (!mounted) return;
        const queue = new CommitQueue({
          initialSnapshot: meta.snapshot,
          initialRevision: meta.revision,
          save: (snap, nextRev, expectedRev) => saveSnapshotAtomic(snap, nextRev, expectedRev),
          onCommitted: (nextSnap, nextRev, commitMeta) => {
            setSnapshot(nextSnap);
            if (!commitMeta.silent) {
              notifyLocalCommitRef.current?.(nextSnap);
            }
            if (syncChannelRef.current) {
              const msg: SyncMessage = {
                type: 'snapshot_updated',
                revision: nextRev,
                updated_at: Date.now(),
                tabId: tabIdRef.current,
              };
              try {
                syncChannelRef.current.postMessage(msg);
              } catch {
                // Channel closed or unavailable
              }
            }
          },
          onExternalApplied: (nextSnap) => {
            if (!mounted) return;
            setSnapshot(nextSnap);
            setExternalSyncNotice(null);
          },
          onConflict: (info) => {
            if (!mounted) return;
            setSaveError(null);
            setExternalSyncNotice(info.error.message);
          },
        });
        commitQueueRef.current = queue;
        setSnapshot(meta.snapshot);
        setLoadErrorRaw(null);

        const legacy = readLegacyFallback();
        const comparison = compareLegacyWithPrimary(meta, legacy);
        if (legacy.status !== 'none' && comparison !== 'use_primary') {
          setLegacyRecovery({
            entry: legacy,
            comparison,
            primaryUpdatedAt: meta.updated_at,
            busy: false,
            error: null,
          });
        }

        const hasSeen = getHasCompletedOnboarding(meta.snapshot);
        const hasProjects = meta.snapshot.projects.length > 0;
        let initialStack: Route[];

        if (reminderParam) {
          initialStack = [{ name: 'home' }, { name: 'inbox' }];
        } else if (hashRoute && hashRoute.name !== 'welcome') {
          if (
            'projectId' in hashRoute &&
            !meta.snapshot.projects.some((p) => p.id === hashRoute.projectId)
          ) {
            initialStack = [{ name: 'home' }];
          } else {
            initialStack =
              hashRoute.name === 'home' ? [{ name: 'home' }] : [{ name: 'home' }, hashRoute];
          }
        } else if (!hasSeen && !hasProjects && !autoStart) {
          initialStack = [{ name: 'welcome' }];
        } else {
          initialStack = [{ name: 'home' }];
        }

        onInitialRouteRef.current(initialStack, reminderParam);
        setLoading(false);

        void requestPersistentStorage().then((persisted) => {
          if (mounted) setStoragePersisted(persisted);
        });
      })
      .catch((err) => {
        if (!mounted) return;
        if (err instanceof StoredDataCorruptError) {
          setLoadErrorRaw({ hasRaw: true, raw: err.rawData });
        } else {
          setLoadErrorRaw(null);
        }
        setLoadError(err instanceof Error ? err.message : 'Unable to open local storage.');
        setLoading(false);
      });

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
        syncChannelRef.current = channel;
        channel.onmessage = (event: MessageEvent<SyncMessage>) => {
          const data = event.data;
          if (!data || data.type !== 'snapshot_updated' || data.tabId === tabIdRef.current) {
            return;
          }

          if (isFormDirtyRef.current || saveErrorRef.current) {
            setExternalSyncNotice(
              'Trakr was updated in another tab. Reload to see the latest saved data.'
            );
            return;
          }

          void loadSnapshotWithMeta()
            .then((meta) => {
              if (!mounted) return;
              const queue = commitQueueRef.current;
              if (!queue) return;
              if (meta.revision >= queue.getRevision()) {
                queue.replaceExternal(meta.snapshot, meta.revision);
                if (!queue.isBusy()) {
                  setSnapshot(meta.snapshot);
                  setExternalSyncNotice(null);
                }
              }
            })
            .catch(() => {
              if (mounted) {
                setExternalSyncNotice('Trakr was updated in another tab. Reload to sync.');
              }
            });
        };
      } catch {
        // BroadcastChannel unsupported or blocked
      }
    }

    return () => {
      mounted = false;
      syncChannelRef.current?.close();
      syncChannelRef.current = null;
    };
  }, [isFormDirtyRef, notifyLocalCommitRef]);

  const commitMutWithResult = useCallback(
    async <T,>(
      mutate: (latest: TrakrSnapshot) => { snapshot: TrakrSnapshot; value: T; message?: string },
      defaultMessage: string = 'Saved'
    ): Promise<{ ok: boolean; value?: T; error?: Error }> => {
      const queue = commitQueueRef.current;
      if (!queue) {
        return { ok: false, error: new Error('Local storage is not ready yet.') };
      }

      let toastMsg = defaultMessage;
      const outcome = await queue.enqueue<T>((latest) => {
        const res = mutate(latest);
        if (res.message !== undefined) toastMsg = res.message;
        return { snapshot: res.snapshot, value: res.value };
      });

      if (outcome.ok) {
        setSaveError(null);
        if (toastMsg) showToast(toastMsg);
        return { ok: true, value: outcome.value };
      }

      const err = outcome.error ?? new Error('Changes could not be saved locally.');
      if (err instanceof DomainError) {
        throw err;
      }

      if (outcome.conflict) {
        setSaveError(null);
        setExternalSyncNotice(err.message);
        return { ok: false, error: err };
      }

      setSaveError({
        message: err.message,
        retry: async () => {
          const retried = await commitMutWithResult(mutate, defaultMessage);
          return retried.ok;
        },
      });
      return { ok: false, error: err };
    },
    [showToast]
  );

  const commitMut = useCallback(
    async (
      mutate: (
        latest: TrakrSnapshot
      ) => TrakrSnapshot | { snapshot: TrakrSnapshot; message?: string },
      defaultMessage: string = 'Saved'
    ): Promise<boolean> => {
      const outcome = await commitMutWithResult(
        (latest) => {
          const res = mutate(latest);
          if ('snapshot' in res) {
            return { snapshot: res.snapshot, value: undefined, message: res.message };
          }
          return { snapshot: res, value: undefined };
        },
        defaultMessage
      );
      return outcome.ok;
    },
    [commitMutWithResult]
  );

  const downloadSafetyBackup = useCallback((snap: TrakrSnapshot, prefix: string) => {
    const safetyPayload = createBackupPayload(snap, Date.now());
    const dateStamp = new Date(safetyPayload.exported_at).toISOString().slice(0, 10);
    downloadJsonFile(`${prefix}-${dateStamp}.json`, JSON.stringify(safetyPayload, null, 2));
  }, []);

  const applyRemoteSnapshot = useCallback(async (remoteSnap: TrakrSnapshot): Promise<boolean> => {
    const queue = commitQueueRef.current;
    if (!queue) return false;
    const outcome = await queue.enqueue(() => ({ snapshot: remoteSnap }), { silent: true });
    return outcome.ok;
  }, []);

  const handleClearLocalData = useCallback(async () => {
    const queue = commitQueueRef.current;
    if (!queue) return;
    const empty = setPreferenceMut(createEmptySnapshot(), 'onboarding_seen', 'true');
    await queue.enqueue(() => ({ snapshot: empty }), { silent: true });
    onResetToHome();
  }, [onResetToHome]);

  const getLatestSnapshot = useCallback(
    () => commitQueueRef.current?.getSnapshot() ?? snapshot,
    [snapshot]
  );

  const handleExportBackup = useCallback(async () => {
    const current = commitQueueRef.current?.getSnapshot() ?? snapshot;
    const nowMs = Date.now();
    const payload = createBackupPayload(current, nowMs);
    const dateStamp = new Date(payload.exported_at).toISOString().slice(0, 10);
    downloadJsonFile(`trakr-backup-${dateStamp}.json`, JSON.stringify(payload, null, 2));
    await commitMut(
      (latest) => setPreferenceMut(latest, 'last_backup_exported_at', String(nowMs), nowMs),
      'Backup exported'
    );
  }, [commitMut, snapshot]);

  const handleRestoreBackup = useCallback(
    async (payload: BackupPayload): Promise<boolean> => {
      const current = commitQueueRef.current?.getSnapshot() ?? snapshot;
      downloadSafetyBackup(current, 'trakr-pre-restore-backup');
      const migrated = migrateSnapshot(payload.tables, payload.schema_version).snapshot;
      const ok = await commitMut(() => migrated, 'Backup restored');
      if (ok) {
        onResetToHome();
      }
      return ok;
    },
    [commitMut, downloadSafetyBackup, onResetToHome, snapshot]
  );

  const handleDownloadLegacyRaw = useCallback(() => {
    if (!legacyRecovery) return;
    const dateStamp = new Date().toISOString().slice(0, 10);
    const safeKey = legacyRecovery.entry.key.replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadJsonFile(
      `trakr-legacy-${safeKey}-${dateStamp}.json`,
      legacyRecovery.entry.rawString
    );
  }, [legacyRecovery]);

  const handleRecoverLegacy = useCallback(async () => {
    if (!legacyRecovery || legacyRecovery.entry.status !== 'valid') return;
    const queue = commitQueueRef.current;
    if (!queue) return;

    setLegacyRecovery((prev) => (prev ? { ...prev, busy: true, error: null } : null));
    try {
      const current = queue.getSnapshot();
      if (countSubstantiveRecords(current) > 0) {
        downloadSafetyBackup(current, 'trakr-pre-legacy-recovery');
      }
      const verified = await importLegacyFallbackToIndexedDb(
        legacyRecovery.entry,
        queue.getRevision()
      );
      queue.replaceExternal(verified.snapshot, verified.revision);
      setSnapshot(verified.snapshot);
      setLegacyRecovery(null);
      onResetToHome();
      showToast('Legacy data recovered');
    } catch (err) {
      setLegacyRecovery((prev) =>
        prev
          ? {
              ...prev,
              busy: false,
              error:
                err instanceof Error
                  ? err.message
                  : 'Legacy data could not be recovered. Your fallback entry was left untouched.',
            }
          : null
      );
    }
  }, [downloadSafetyBackup, legacyRecovery, onResetToHome, showToast]);

  return {
    snapshot,
    loading,
    loadError,
    loadErrorRaw,
    legacyRecovery,
    dismissLegacyRecovery: useCallback(() => setLegacyRecovery(null), []),
    saveError,
    externalSyncNotice,
    storagePersisted,
    reloadFromIndexedDb,
    commitMut,
    commitMutWithResult,
    downloadSafetyBackup,
    applyRemoteSnapshot,
    handleClearLocalData,
    getLatestSnapshot,
    handleExportBackup,
    handleRestoreBackup,
    handleDownloadLegacyRaw,
    handleRecoverLegacy,
  };
}
