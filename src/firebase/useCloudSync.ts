import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { TrakrSnapshot } from '../domain/types';
import {
  countSnapshotRecords,
  diffSnapshots,
  hasMeaningfulData,
  mergeSnapshotsLWW,
} from '../domain/sync';
import { computeNextSyncCheckpoint } from '../domain/syncPagination';
import { createEmptySnapshot } from '../data/migrations';
import { formatFriendlySyncError, isQuotaExceededError } from './config';
import {
  clearLocalCloudSyncMeta,
  loadLocalCloudSyncMeta,
  saveLocalCloudSyncMeta,
  type LocalCloudSyncMeta,
} from './syncMeta';
import {
  ensureUserProfile,
  pullDeltaCloudSnapshot,
  pullFullCloudSnapshot,
  pushSnapshotDiff,
  replaceCloudWithSnapshot,
  subscribeSyncMeta,
  type PullResult,
} from './syncService';
import type {
  FirstSignInChoice,
  FirstSignInPromptData,
} from '../components/ui/CloudSyncModal';
import type { SyncStatusKind } from '../components/ui/SyncStatusButton';

const PUSH_DEBOUNCE_MS = 1200;

interface UseCloudSyncOptions {
  user: User | null;
  authReady: boolean;
  localReady: boolean;
  isOnline: boolean;
  getLatestSnapshot: () => TrakrSnapshot;
  applyRemoteSnapshot: (snapshot: TrakrSnapshot) => Promise<boolean>;
  onDownloadSafetyBackup: (snapshot: TrakrSnapshot, prefix: string) => void;
  onClearLocalData: () => Promise<void>;
  onSignOutAuth: () => Promise<void>;
  showToast: (msg: string) => void;
}

export function useCloudSync({
  user,
  authReady,
  localReady,
  isOnline,
  getLatestSnapshot,
  applyRemoteSnapshot,
  onDownloadSafetyBackup,
  onClearLocalData,
  onSignOutAuth,
  showToast,
}: UseCloudSyncOptions) {
  const [syncStatus, setSyncStatus] = useState<SyncStatusKind>('local_only');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [pendingUpload, setPendingUpload] = useState(false);
  const [firstSignInPrompt, setFirstSignInPrompt] = useState<FirstSignInPromptData | null>(null);
  const [choiceBusy, setChoiceBusy] = useState(false);

  const metaRef = useRef<LocalCloudSyncMeta | null>(null);
  const lastSyncedSnapshotRef = useRef<TrakrSnapshot | null>(null);
  const pendingCloudPullRef = useRef<PullResult | null>(null);
  const linkedUidRef = useRef<string | null>(null);
  const isFlushingRef = useRef(false);
  const isPullingRef = useRef(false);
  const pushTimerRef = useRef<number | null>(null);
  const unsubMetaRef = useRef<(() => void) | null>(null);
  const wasOnlineRef = useRef(isOnline);

  const clearPushTimer = useCallback(() => {
    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
  }, []);

  const stopListener = useCallback(() => {
    if (unsubMetaRef.current) {
      unsubMetaRef.current();
      unsubMetaRef.current = null;
    }
  }, []);

  const startMetaListener = useCallback(
    (uid: string) => {
      stopListener();
      unsubMetaRef.current = subscribeSyncMeta(
        uid,
        (remoteMeta) => {
          const meta = metaRef.current;
          if (!meta || linkedUidRef.current !== uid) return;
          if (remoteMeta.deviceId && remoteMeta.deviceId === meta.deviceId) return;
          if (remoteMeta.clientUpdatedAt <= meta.lastPullAt) return;
          if (isPullingRef.current || isFlushingRef.current) return;

          // Pull delta from remote device
          isPullingRef.current = true;
          setSyncStatus('syncing');
          void pullDeltaCloudSnapshot(uid, meta.lastPullAt)
            .then(async (delta) => {
              if (linkedUidRef.current !== uid) return;
              const local = getLatestSnapshot();
              const merged = mergeSnapshotsLWW(local, delta.snapshot);
              let commitOk = true;
              if (merged.changedFromLocal) {
                commitOk = await applyRemoteSnapshot(merged.snapshot);
                if (commitOk && merged.conflictsResolved > 0) {
                  showToast('Synced · resolved attention slot conflict');
                }
              }
              if (!commitOk) {
                setSyncError('Failed to save incoming cloud changes locally. Will retry.');
                setSyncStatus('error');
                return;
              }
              const nextKnown = {
                projects: Array.from(new Set([...meta.knownIds.projects, ...delta.knownIds.projects])),
                milestones: Array.from(
                  new Set([...meta.knownIds.milestones, ...delta.knownIds.milestones])
                ),
                tasks: Array.from(new Set([...meta.knownIds.tasks, ...delta.knownIds.tasks])),
                inbox_items: Array.from(
                  new Set([...meta.knownIds.inbox_items, ...delta.knownIds.inbox_items])
                ),
                activity_records: Array.from(
                  new Set([...meta.knownIds.activity_records, ...delta.knownIds.activity_records])
                ),
                preferences: Array.from(
                  new Set([...meta.knownIds.preferences, ...delta.knownIds.preferences])
                ),
                metaExists: true,
                profileExists: meta.knownIds.profileExists,
              };
              const safeCheckpoint = computeNextSyncCheckpoint({
                previousCheckpoint: meta.lastPullAt,
                candidateCheckpoint: Math.max(remoteMeta.clientUpdatedAt, delta.maxUpdatedAt),
                pullComplete: delta.complete,
                localCommitOk: commitOk,
              });
              const updatedMeta: LocalCloudSyncMeta = {
                ...meta,
                lastPullAt: safeCheckpoint,
                lastSyncedAt: delta.complete ? Date.now() : meta.lastSyncedAt,
                incompleteSync: !delta.complete,
                truncatedCollections: delta.truncatedCollections,
                knownIds: nextKnown,
              };
              metaRef.current = updatedMeta;
              lastSyncedSnapshotRef.current = merged.snapshot;
              await saveLocalCloudSyncMeta(updatedMeta);
              if (!delta.complete) {
                setSyncError(
                  `Sync incomplete — more records remain in ${delta.truncatedCollections.join(', ')}. Tap Retry to continue.`
                );
                setSyncStatus('error');
                return;
              }
              setLastSyncedAt(updatedMeta.lastSyncedAt);
              setSyncError(null);
              setSyncStatus('synced');
            })
            .catch((err) => {
              setSyncError(formatFriendlySyncError(err));
              setSyncStatus(isQuotaExceededError(err) ? 'error' : 'error');
            })
            .finally(() => {
              isPullingRef.current = false;
            });
        },
        (err) => {
          setSyncError(formatFriendlySyncError(err));
          setSyncStatus('error');
        }
      );
    },
    [applyRemoteSnapshot, getLatestSnapshot, showToast, stopListener]
  );

  const flushPush = useCallback(
    async (overrideUser?: User): Promise<boolean> => {
      const activeUser = overrideUser ?? user;
      const meta = metaRef.current;
      if (!activeUser || !meta || linkedUidRef.current !== activeUser.uid) return false;
      if (!isOnline) {
        setSyncStatus('offline');
        setPendingUpload(true);
        return false;
      }
      if (isFlushingRef.current) return false;

      const latestLocal = getLatestSnapshot();
      const base = lastSyncedSnapshotRef.current ?? createEmptySnapshot();
      const diff = diffSnapshots(base, latestLocal);

      if (diff.totalCount === 0 && !meta.pendingDirty) {
        setPendingUpload(false);
        setSyncStatus('synced');
        return true;
      }

      isFlushingRef.current = true;
      setSyncStatus('syncing');
      try {
        const nowMs = Date.now();
        let nextKnown = meta.knownIds;
        if (diff.totalCount > 0) {
          nextKnown = await pushSnapshotDiff(activeUser.uid, diff, meta.knownIds, meta.deviceId, nowMs);
        }
        const updatedMeta: LocalCloudSyncMeta = {
          ...meta,
          // Never advance lastPullAt on a push — only a complete remote pull + commit may advance it.
          lastSyncedAt: nowMs,
          pendingDirty: false,
          knownIds: nextKnown,
        };
        metaRef.current = updatedMeta;
        lastSyncedSnapshotRef.current = latestLocal;
        await saveLocalCloudSyncMeta(updatedMeta);
        setLastSyncedAt(nowMs);
        setPendingUpload(false);
        setSyncError(null);
        setSyncStatus('synced');
        return true;
      } catch (err) {
        setSyncError(formatFriendlySyncError(err));
        setPendingUpload(true);
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
        return false;
      } finally {
        isFlushingRef.current = false;
      }
    },
    [getLatestSnapshot, isOnline, user]
  );

  const syncNow = useCallback(async () => {
    if (!user || linkedUidRef.current !== user.uid || !metaRef.current) return;
    if (!isOnline) {
      setSyncStatus('offline');
      return;
    }
    if (isPullingRef.current || isFlushingRef.current) return;
    clearPushTimer();

    const meta = metaRef.current;
    isPullingRef.current = true;
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const pull =
        meta.lastPullAt > 0
          ? await pullDeltaCloudSnapshot(user.uid, meta.lastPullAt)
          : await pullFullCloudSnapshot(user.uid);
      const local = getLatestSnapshot();
      const merged = mergeSnapshotsLWW(local, pull.snapshot);
      let commitOk = true;
      if (merged.changedFromLocal) {
        commitOk = await applyRemoteSnapshot(merged.snapshot);
      }

      const nextKnown = {
        projects: Array.from(new Set([...meta.knownIds.projects, ...pull.knownIds.projects])),
        milestones: Array.from(
          new Set([...meta.knownIds.milestones, ...pull.knownIds.milestones])
        ),
        tasks: Array.from(new Set([...meta.knownIds.tasks, ...pull.knownIds.tasks])),
        inbox_items: Array.from(
          new Set([...meta.knownIds.inbox_items, ...pull.knownIds.inbox_items])
        ),
        activity_records: Array.from(
          new Set([...meta.knownIds.activity_records, ...pull.knownIds.activity_records])
        ),
        preferences: Array.from(
          new Set([...meta.knownIds.preferences, ...pull.knownIds.preferences])
        ),
        metaExists: meta.knownIds.metaExists || pull.knownIds.metaExists,
        profileExists: meta.knownIds.profileExists,
      };

      if (!commitOk) {
        setSyncError('Could not save synced cloud changes locally. Please retry.');
        setSyncStatus('error');
        return;
      }

      if (!pull.complete) {
        const partialMeta: LocalCloudSyncMeta = {
          ...meta,
          incompleteSync: true,
          truncatedCollections: pull.truncatedCollections,
          knownIds: nextKnown,
        };
        metaRef.current = partialMeta;
        await saveLocalCloudSyncMeta(partialMeta);
        setSyncError(
          `Sync incomplete — more records remain in ${pull.truncatedCollections.join(', ')}. Tap Retry to continue.`
        );
        setSyncStatus('error');
        return;
      }

      const nowMs = Date.now();
      const diffToPush = diffSnapshots(pull.snapshot, merged.snapshot);
      let finalKnown = nextKnown;
      if (diffToPush.totalCount > 0 || meta.pendingDirty) {
        const pushDiff =
          meta.lastPullAt > 0
            ? diffSnapshots(lastSyncedSnapshotRef.current ?? createEmptySnapshot(), merged.snapshot)
            : diffToPush;
        if (pushDiff.totalCount > 0) {
          finalKnown = await pushSnapshotDiff(user.uid, pushDiff, nextKnown, meta.deviceId, nowMs);
        }
      }

      const safeCheckpoint = computeNextSyncCheckpoint({
        previousCheckpoint: meta.lastPullAt,
        candidateCheckpoint: Math.max(pull.maxUpdatedAt, nowMs),
        pullComplete: pull.complete,
        localCommitOk: commitOk,
      });
      const updatedMeta: LocalCloudSyncMeta = {
        ...meta,
        lastPullAt: safeCheckpoint,
        lastSyncedAt: nowMs,
        pendingDirty: false,
        incompleteSync: false,
        truncatedCollections: [],
        knownIds: finalKnown,
      };
      metaRef.current = updatedMeta;
      lastSyncedSnapshotRef.current = merged.snapshot;
      await saveLocalCloudSyncMeta(updatedMeta);
      setLastSyncedAt(nowMs);
      setPendingUpload(false);
      setSyncStatus('synced');
      if (merged.conflictsResolved > 0) {
        showToast('Synced · resolved attention slot conflict');
      }
    } catch (err) {
      setSyncError(formatFriendlySyncError(err));
      setSyncStatus(navigator.onLine ? 'error' : 'offline');
    } finally {
      isPullingRef.current = false;
    }
  }, [applyRemoteSnapshot, clearPushTimer, getLatestSnapshot, isOnline, showToast, user]);

  // Initialize sync whenever auth or localReady changes
  useEffect(() => {
    if (!authReady || !localReady) return;
    let cancelled = false;

    if (!user) {
      stopListener();
      clearPushTimer();
      linkedUidRef.current = null;
      lastSyncedSnapshotRef.current = null;
      pendingCloudPullRef.current = null;
      setFirstSignInPrompt(null);
      setSyncStatus('local_only');
      setSyncError(null);
      setPendingUpload(false);
      setLastSyncedAt(null);
      return;
    }

    if (!isOnline) {
      setSyncStatus('offline');
      return;
    }

    if (linkedUidRef.current === user.uid) {
      return;
    }

    setSyncStatus('connecting');
    setSyncError(null);

    void loadLocalCloudSyncMeta()
      .then(async (meta) => {
        if (cancelled) return;
        metaRef.current = meta;
        setLastSyncedAt(meta.lastSyncedAt);
        setPendingUpload(meta.pendingDirty);

        if (meta.lastSyncedUid === user.uid) {
          // Returning linked device: ensure profile, pull delta + push pending, listen
          await ensureUserProfile(user, meta.knownIds.profileExists);
          if (cancelled) return;
          meta.knownIds.profileExists = true;
          linkedUidRef.current = user.uid;

          const pull =
            meta.lastPullAt > 0
              ? await pullDeltaCloudSnapshot(user.uid, meta.lastPullAt)
              : await pullFullCloudSnapshot(user.uid);
          if (cancelled) return;

          const local = getLatestSnapshot();
          const merged = mergeSnapshotsLWW(local, pull.snapshot);
          let commitOk = true;
          if (merged.changedFromLocal) {
            commitOk = await applyRemoteSnapshot(merged.snapshot);
          }

          const nextKnown = {
            projects: Array.from(new Set([...meta.knownIds.projects, ...pull.knownIds.projects])),
            milestones: Array.from(
              new Set([...meta.knownIds.milestones, ...pull.knownIds.milestones])
            ),
            tasks: Array.from(new Set([...meta.knownIds.tasks, ...pull.knownIds.tasks])),
            inbox_items: Array.from(
              new Set([...meta.knownIds.inbox_items, ...pull.knownIds.inbox_items])
            ),
            activity_records: Array.from(
              new Set([...meta.knownIds.activity_records, ...pull.knownIds.activity_records])
            ),
            preferences: Array.from(
              new Set([...meta.knownIds.preferences, ...pull.knownIds.preferences])
            ),
            metaExists: meta.knownIds.metaExists || pull.knownIds.metaExists,
            profileExists: true,
          };

          if (!commitOk) {
            setSyncError('Failed to save incoming cloud changes locally.');
            setSyncStatus('error');
            return;
          }

          if (!pull.complete) {
            const partialMeta: LocalCloudSyncMeta = {
              ...meta,
              incompleteSync: true,
              truncatedCollections: pull.truncatedCollections,
              knownIds: nextKnown,
            };
            metaRef.current = partialMeta;
            await saveLocalCloudSyncMeta(partialMeta);
            setSyncError(
              `Sync incomplete — more records remain in ${pull.truncatedCollections.join(', ')}. Tap Retry to continue.`
            );
            setSyncStatus('error');
            startMetaListener(user.uid);
            return;
          }

          const nowMs = Date.now();
          let finalKnown = nextKnown;
          if (meta.pendingDirty || merged.conflictsResolved > 0) {
            const fullDiff = diffSnapshots(createEmptySnapshot(), merged.snapshot);
            if (fullDiff.totalCount > 0) {
              finalKnown = await pushSnapshotDiff(user.uid, fullDiff, nextKnown, meta.deviceId, nowMs);
            }
          }

          const safeCheckpoint = computeNextSyncCheckpoint({
            previousCheckpoint: meta.lastPullAt,
            candidateCheckpoint: Math.max(pull.maxUpdatedAt, nowMs),
            pullComplete: pull.complete,
            localCommitOk: commitOk,
          });
          const updatedMeta: LocalCloudSyncMeta = {
            ...meta,
            lastPullAt: safeCheckpoint,
            lastSyncedAt: nowMs,
            pendingDirty: false,
            incompleteSync: false,
            truncatedCollections: [],
            knownIds: finalKnown,
          };
          metaRef.current = updatedMeta;
          lastSyncedSnapshotRef.current = merged.snapshot;
          await saveLocalCloudSyncMeta(updatedMeta);
          setLastSyncedAt(nowMs);
          setPendingUpload(false);
          setSyncStatus('synced');
          startMetaListener(user.uid);
          return;
        }

        // First sign-in on this device (or switched account)
        const cloudPull = await pullFullCloudSnapshot(user.uid);
        if (cancelled) return;
        const local = getLatestSnapshot();
        const localHasData = hasMeaningfulData(local);
        const cloudHasData = hasMeaningfulData(cloudPull.snapshot);

        if (!localHasData && cloudHasData) {
          if (!cloudPull.complete) {
            setSyncError(
              `Initial sync incomplete — more records remain in ${cloudPull.truncatedCollections.join(', ')}. Tap Retry to continue.`
            );
            setSyncStatus('error');
            return;
          }
          await ensureUserProfile(user, false);
          const commitOk = await applyRemoteSnapshot(cloudPull.snapshot);
          if (!commitOk) {
            setSyncError('Failed to save cloud projects locally.');
            setSyncStatus('error');
            return;
          }
          const nowMs = Date.now();
          const updatedMeta: LocalCloudSyncMeta = {
            deviceId: meta.deviceId,
            lastSyncedUid: user.uid,
            lastPullAt: Math.max(cloudPull.maxUpdatedAt, nowMs),
            lastSyncedAt: nowMs,
            pendingDirty: false,
            incompleteSync: false,
            truncatedCollections: [],
            knownIds: { ...cloudPull.knownIds, profileExists: true },
          };
          metaRef.current = updatedMeta;
          lastSyncedSnapshotRef.current = cloudPull.snapshot;
          linkedUidRef.current = user.uid;
          await saveLocalCloudSyncMeta(updatedMeta);
          setLastSyncedAt(nowMs);
          setSyncStatus('synced');
          startMetaListener(user.uid);
          showToast('Synced your projects from cloud');
          return;
        }

        if (!localHasData && !cloudHasData) {
          await ensureUserProfile(user, false);
          const nowMs = Date.now();
          const updatedMeta: LocalCloudSyncMeta = {
            deviceId: meta.deviceId,
            lastSyncedUid: user.uid,
            lastPullAt: nowMs,
            lastSyncedAt: nowMs,
            pendingDirty: false,
            knownIds: { ...cloudPull.knownIds, profileExists: true },
          };
          metaRef.current = updatedMeta;
          lastSyncedSnapshotRef.current = local;
          linkedUidRef.current = user.uid;
          await saveLocalCloudSyncMeta(updatedMeta);
          setLastSyncedAt(nowMs);
          setSyncStatus('synced');
          startMetaListener(user.uid);
          return;
        }

        // Local data exists -> ask user how to proceed
        pendingCloudPullRef.current = cloudPull;
        setSyncStatus('needs_choice');
        setFirstSignInPrompt({
          email: user.email ?? 'your Google account',
          localCounts: countSnapshotRecords(local),
          cloudCounts: countSnapshotRecords(cloudPull.snapshot),
          cloudHasData,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setSyncError(formatFriendlySyncError(err));
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
      });

    return () => {
      cancelled = true;
    };
  }, [
    applyRemoteSnapshot,
    authReady,
    clearPushTimer,
    getLatestSnapshot,
    isOnline,
    localReady,
    showToast,
    startMetaListener,
    stopListener,
    user,
  ]);

  // Auto-sync on reconnect
  useEffect(() => {
    const cameOnline = !wasOnlineRef.current && isOnline;
    wasOnlineRef.current = isOnline;
    if (cameOnline && user && linkedUidRef.current === user.uid) {
      void syncNow();
    } else if (!isOnline && user) {
      setSyncStatus('offline');
    }
  }, [isOnline, syncNow, user]);

  useEffect(() => {
    return () => {
      stopListener();
      clearPushTimer();
    };
  }, [clearPushTimer, stopListener]);

  const resolveFirstSignInChoice = useCallback(
    async (choice: FirstSignInChoice) => {
      const cloudPull = pendingCloudPullRef.current;
      const meta = metaRef.current;
      if (!user || !cloudPull || !meta) return;

      setChoiceBusy(true);
      setSyncError(null);
      try {
        await ensureUserProfile(user, false);
        const local = getLatestSnapshot();
        const nowMs = Date.now();
        let nextKnown = { ...cloudPull.knownIds, profileExists: true };
        let finalSnapshot = local;

        if (choice === 'upload_local') {
          nextKnown = await replaceCloudWithSnapshot(
            user.uid,
            local,
            cloudPull.snapshot,
            nextKnown,
            meta.deviceId,
            nowMs
          );
          finalSnapshot = local;
        } else if (choice === 'merge_both') {
          const merged = mergeSnapshotsLWW(local, cloudPull.snapshot, nowMs);
          await applyRemoteSnapshot(merged.snapshot);
          const diffToPush = diffSnapshots(cloudPull.snapshot, merged.snapshot);
          if (diffToPush.totalCount > 0) {
            nextKnown = await pushSnapshotDiff(user.uid, diffToPush, nextKnown, meta.deviceId, nowMs);
          }
          finalSnapshot = merged.snapshot;
        } else if (choice === 'use_cloud') {
          onDownloadSafetyBackup(local, 'trakr-pre-cloud-sync-backup');
          await applyRemoteSnapshot(cloudPull.snapshot);
          finalSnapshot = cloudPull.snapshot;
        }

        const updatedMeta: LocalCloudSyncMeta = {
          deviceId: meta.deviceId,
          lastSyncedUid: user.uid,
          lastPullAt: Math.max(cloudPull.maxUpdatedAt, nowMs),
          lastSyncedAt: nowMs,
          pendingDirty: false,
          knownIds: nextKnown,
        };
        metaRef.current = updatedMeta;
        lastSyncedSnapshotRef.current = finalSnapshot;
        pendingCloudPullRef.current = null;
        linkedUidRef.current = user.uid;
        await saveLocalCloudSyncMeta(updatedMeta);
        setFirstSignInPrompt(null);
        setLastSyncedAt(nowMs);
        setPendingUpload(false);
        setSyncStatus('synced');
        startMetaListener(user.uid);
        showToast(
          choice === 'merge_both'
            ? 'Merged & synced to cloud'
            : choice === 'upload_local'
              ? 'Uploaded to cloud'
              : 'Loaded cloud projects'
        );
      } catch (err) {
        setSyncError(formatFriendlySyncError(err));
        setSyncStatus('error');
      } finally {
        setChoiceBusy(false);
      }
    },
    [applyRemoteSnapshot, getLatestSnapshot, onDownloadSafetyBackup, showToast, startMetaListener, user]
  );

  const cancelFirstSignInPrompt = useCallback(async () => {
    pendingCloudPullRef.current = null;
    setFirstSignInPrompt(null);
    setSyncStatus('local_only');
    await onSignOutAuth();
  }, [onSignOutAuth]);

  const notifyLocalCommit = useCallback(
    (nextSnapshot: TrakrSnapshot) => {
      if (!user || !metaRef.current || linkedUidRef.current !== user.uid) return;
      const base = lastSyncedSnapshotRef.current ?? createEmptySnapshot();
      const diff = diffSnapshots(base, nextSnapshot);
      if (diff.totalCount === 0) return;

      const updatedMeta: LocalCloudSyncMeta = { ...metaRef.current, pendingDirty: true };
      metaRef.current = updatedMeta;
      setPendingUpload(true);
      void saveLocalCloudSyncMeta(updatedMeta);

      if (!isOnline) {
        setSyncStatus('offline');
        return;
      }

      clearPushTimer();
      pushTimerRef.current = window.setTimeout(() => {
        void flushPush();
      }, PUSH_DEBOUNCE_MS);
    },
    [clearPushTimer, flushPush, isOnline, user]
  );

  const handleSignOutWithChoice = useCallback(
    async (mode: 'keep_local' | 'clear_local') => {
      stopListener();
      clearPushTimer();
      const currentDeviceId = metaRef.current?.deviceId;
      linkedUidRef.current = null;
      lastSyncedSnapshotRef.current = null;
      pendingCloudPullRef.current = null;

      if (mode === 'clear_local') {
        const local = getLatestSnapshot();
        if (hasMeaningfulData(local)) {
          onDownloadSafetyBackup(local, 'trakr-pre-signout-backup');
        }
        await onClearLocalData();
        const fresh = await clearLocalCloudSyncMeta(currentDeviceId);
        metaRef.current = fresh;
      } else {
        const fresh = await clearLocalCloudSyncMeta(currentDeviceId);
        metaRef.current = fresh;
      }

      setSyncStatus('local_only');
      setLastSyncedAt(null);
      setPendingUpload(false);
      setSyncError(null);
      await onSignOutAuth();
      showToast(mode === 'clear_local' ? 'Signed out and cleared local data' : 'Signed out');
    },
    [
      clearPushTimer,
      getLatestSnapshot,
      onClearLocalData,
      onDownloadSafetyBackup,
      onSignOutAuth,
      showToast,
      stopListener,
    ]
  );

  return {
    syncStatus,
    lastSyncedAt,
    syncError,
    pendingUpload,
    firstSignInPrompt,
    choiceBusy,
    syncNow,
    notifyLocalCommit,
    resolveFirstSignInChoice,
    cancelFirstSignInPrompt,
    handleSignOutWithChoice,
  };
}
