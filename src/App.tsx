import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderKanban, Home, Inbox, Plus, Settings } from 'lucide-react';
import {
  AttentionRole,
  type BackupPayload,
  InboxProcessingStatus,
  type OpenTaskResolution,
  type PreviousMainOutcome,
  type TrakrSnapshot,
} from './domain/types';
import { DomainError } from './domain/rules';
import { pickNextActionByTime } from './domain/nextAction';
import { getDeletedItemsSummary } from './domain/history';
import { createBackupPayload } from './domain/backup';
import { migrateSnapshot } from './data/migrations';
import { CommitQueue } from './data/commitQueue';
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
  formatRawCorruptExport,
  generateId,
  importLegacyFallbackToIndexedDb,
  loadSnapshotWithMeta,
  readLegacyFallback,
  requestPersistentStorage,
  saveSnapshotAtomic,
} from './data/storage';
import {
  activatePlannedProjectMut,
  archiveInboxItemMut,
  archiveProjectMut,
  clearRoleMut,
  completeMilestoneMut,
  completeProjectMut,
  convertInboxToProjectMut,
  convertInboxToTaskMut,
  createInboxItemMut,
  createMilestoneMut,
  createProjectMut,
  createTaskMut,
  deleteInboxItemMut,
  deleteMilestoneMut,
  deleteTaskMut,
  getHasCompletedOnboarding,
  getLastBackupExportedAt,
  getWeeklyTarget,
  importProjectFromMarkdownMut,
  pauseProjectMut,
  reopenMilestoneMut,
  reopenProjectMut,
  reorderMilestoneMut,
  reorderTaskMut,
  restoreInboxItemMut,
  restoreMilestoneMut,
  restoreProjectMut,
  restoreTaskMut,
  resumeProjectMut,
  setMainProjectMut,
  setPreferenceMut,
  setProjectNextActionMut,
  setSecondaryProjectMut,
  updateInboxReminderMut,
  updateMilestoneMut,
  updateProjectMut,
  updateTaskMut,
} from './data/mutations';
import { useOnlineStatus, usePWAInstall } from './utils/pwa';
import { WelcomeScreen } from './components/screens/WelcomeScreen';
import { HomeScreen } from './components/screens/HomeScreen';
import { ProjectsScreen } from './components/screens/ProjectsScreen';
import { ProjectFormScreen } from './components/screens/ProjectFormScreen';
import { ImportMarkdownScreen } from './components/screens/ImportMarkdownScreen';
import { ProjectDetailsScreen } from './components/screens/ProjectDetailsScreen';
import { MilestonesScreen } from './components/screens/MilestonesScreen';
import { MilestoneEditorScreen } from './components/screens/MilestoneEditorScreen';
import { TasksScreen } from './components/screens/TasksScreen';
import { TaskEditorScreen } from './components/screens/TaskEditorScreen';
import { QuickCaptureScreen } from './components/screens/QuickCaptureScreen';
import { InboxScreen } from './components/screens/InboxScreen';
import { SettingsScreen } from './components/screens/SettingsScreen';
import { RoleSwitchModal, type RoleSwitchRequest } from './components/ui/RoleSwitchModal';
import { CompleteProjectModal } from './components/ui/CompleteProjectModal';
import { MobileNavPill } from './components/ui/MobileNavPill';
import { ConfirmModal } from './components/ui/ConfirmModal';
import { LegacyRecoveryModal } from './components/ui/LegacyRecoveryModal';
import { TrashModal } from './components/ui/TrashModal';
import { SyncStatusButton } from './components/ui/SyncStatusButton';
import { FirstSignInSyncModal } from './components/ui/CloudSyncModal';
import { useAuth } from './firebase/AuthContext';
import { useCloudSync } from './firebase/useCloudSync';

type Route =
  | { name: 'welcome' }
  | { name: 'home' }
  | { name: 'projects' }
  | { name: 'create_project'; presetRole?: AttentionRole }
  | { name: 'import_project' }
  | { name: 'edit_project'; projectId: string }
  | { name: 'project_details'; projectId: string }
  | { name: 'milestones'; projectId: string }
  | { name: 'create_milestone'; projectId: string }
  | { name: 'edit_milestone'; projectId: string; milestoneId: string }
  | { name: 'tasks'; projectId: string }
  | { name: 'create_task'; projectId: string; milestoneId?: string | null }
  | { name: 'edit_task'; projectId: string; taskId: string }
  | { name: 'capture' }
  | { name: 'inbox' }
  | { name: 'settings' };

function routeToHash(route: Route): string {
  switch (route.name) {
    case 'welcome':
      return '#/welcome';
    case 'home':
      return '#/';
    case 'projects':
      return '#/projects';
    case 'create_project':
      return route.presetRole
        ? `#/projects/new?role=${encodeURIComponent(route.presetRole)}`
        : '#/projects/new';
    case 'import_project':
      return '#/projects/import';
    case 'edit_project':
      return `#/projects/${encodeURIComponent(route.projectId)}/edit`;
    case 'project_details':
      return `#/projects/${encodeURIComponent(route.projectId)}`;
    case 'milestones':
      return `#/projects/${encodeURIComponent(route.projectId)}/milestones`;
    case 'create_milestone':
      return `#/projects/${encodeURIComponent(route.projectId)}/milestones/new`;
    case 'edit_milestone':
      return `#/projects/${encodeURIComponent(route.projectId)}/milestones/${encodeURIComponent(route.milestoneId)}`;
    case 'tasks':
      return `#/projects/${encodeURIComponent(route.projectId)}/tasks`;
    case 'create_task':
      return route.milestoneId
        ? `#/projects/${encodeURIComponent(route.projectId)}/tasks/new?milestone=${encodeURIComponent(route.milestoneId)}`
        : `#/projects/${encodeURIComponent(route.projectId)}/tasks/new`;
    case 'edit_task':
      return `#/projects/${encodeURIComponent(route.projectId)}/tasks/${encodeURIComponent(route.taskId)}`;
    case 'capture':
      return '#/capture';
    case 'inbox':
      return '#/inbox';
    case 'settings':
      return '#/settings';
  }
}

function parseHashToRoute(hash: string): Route | null {
  if (!hash || !hash.startsWith('#/')) return null;
  const raw = hash.slice(1); // starts with '/'
  const [pathPart, queryPart] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean).map(decodeURIComponent);
  const query = new URLSearchParams(queryPart ?? '');

  if (segments.length === 0) return { name: 'home' };
  if (segments[0] === 'welcome') return { name: 'welcome' };
  if (segments[0] === 'inbox') return { name: 'inbox' };
  if (segments[0] === 'capture') return { name: 'capture' };
  if (segments[0] === 'settings') return { name: 'settings' };
  if (segments[0] === 'projects') {
    if (segments.length === 1) return { name: 'projects' };
    if (segments[1] === 'new') {
      const role = query.get('role');
      const presetRole =
        role === AttentionRole.Main || role === AttentionRole.Secondary ? role : undefined;
      return { name: 'create_project', presetRole };
    }
    if (segments[1] === 'import') {
      return { name: 'import_project' };
    }
    const projectId = segments[1];
    if (segments.length === 2) return { name: 'project_details', projectId };
    if (segments[2] === 'edit') return { name: 'edit_project', projectId };
    if (segments[2] === 'milestones') {
      if (segments.length === 3) return { name: 'milestones', projectId };
      if (segments[3] === 'new') return { name: 'create_milestone', projectId };
      return { name: 'edit_milestone', projectId, milestoneId: segments[3] };
    }
    if (segments[2] === 'tasks') {
      if (segments.length === 3) return { name: 'tasks', projectId };
      if (segments[3] === 'new') {
        const milestoneId = query.get('milestone');
        return { name: 'create_task', projectId, milestoneId: milestoneId || null };
      }
      return { name: 'edit_task', projectId, taskId: segments[3] };
    }
  }
  return null;
}

function getRouteKey(route: Route): string {
  switch (route.name) {
    case 'project_details':
    case 'edit_project':
    case 'milestones':
    case 'create_milestone':
    case 'tasks':
    case 'create_task':
      return `${route.name}:${route.projectId}`;
    case 'edit_milestone':
      return `${route.name}:${route.projectId}:${route.milestoneId}`;
    case 'edit_task':
      return `${route.name}:${route.projectId}:${route.taskId}`;
    default:
      return route.name;
  }
}

interface PendingSaveFailure {
  message: string;
  retry: () => Promise<boolean>;
}

export default function App() {
  const [snapshot, setSnapshot] = useState<TrakrSnapshot>(() => createEmptySnapshot());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadErrorRaw, setLoadErrorRaw] = useState<{ hasRaw: boolean; raw: unknown } | null>(null);
  const [legacyRecovery, setLegacyRecovery] = useState<{
    entry: Exclude<LegacyFallbackEntry, { status: 'none' }>;
    comparison: LegacyComparisonResult;
    primaryUpdatedAt: number;
    busy: boolean;
    error: string | null;
  } | null>(null);
  const [saveError, setSaveError] = useState<PendingSaveFailure | null>(null);
  const [externalSyncNotice, setExternalSyncNotice] = useState<string | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastClosing, setToastClosing] = useState(false);

  const [routeStack, setRouteStack] = useState<Route[]>([{ name: 'home' }]);
  const routeStackRef = useRef<Route[]>([{ name: 'home' }]);
  routeStackRef.current = routeStack;

  const [routeTransition, setRouteTransition] = useState<
    'tab' | 'push' | 'pop' | 'sheet' | 'replace'
  >('tab');

  const [roleSwitchRequest, setRoleSwitchRequest] = useState<RoleSwitchRequest | null>(null);
  const [completeProjectId, setCompleteProjectId] = useState<string | null>(null);
  const lastCompleteProjectIdRef = useRef<string | null>(null);
  if (completeProjectId) lastCompleteProjectIdRef.current = completeProjectId;
  const [highlightedReminderId, setHighlightedReminderId] = useState<string | null>(null);

  const [isFormDirty, setIsFormDirty] = useState(false);
  const isFormDirtyRef = useRef(false);
  isFormDirtyRef.current = isFormDirty;
  const [pendingNavDiscard, setPendingNavDiscard] = useState<Route | null>(null);

  const { user, authReady, authBusy, authError, signInWithGoogle, signOutAccount } = useAuth();
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();

  const tabIdRef = useRef<string>(generateId());
  const syncChannelRef = useRef<BroadcastChannel | null>(null);
  const commitQueueRef = useRef<CommitQueue | null>(null);
  const saveErrorRef = useRef<PendingSaveFailure | null>(null);
  saveErrorRef.current = saveError;
  const notifyLocalCommitRef = useRef<((next: TrakrSnapshot) => void) | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const toastCloseTimerRef = useRef<number | null>(null);

  const route = routeStack[routeStack.length - 1] ?? { name: 'home' };
  const routeKey = useMemo(() => getRouteKey(route), [route]);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    if (toastCloseTimerRef.current !== null) window.clearTimeout(toastCloseTimerRef.current);
    setToastClosing(false);
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToastClosing(true);
      toastCloseTimerRef.current = window.setTimeout(() => {
        setToast(null);
        setToastClosing(false);
      }, 190);
    }, 2400);
  }, []);

  const syncBrowserHash = useCallback((target: Route, mode: 'push' | 'replace') => {
    const hash = routeToHash(target);
    if (window.location.hash === hash) return;
    const state = { trakrRoute: true, hash };
    if (mode === 'push') {
      window.history.pushState(state, '', hash);
    } else {
      window.history.replaceState(state, '', hash);
    }
  }, []);

  const navigate = useCallback(
    (next: Route) => {
      const currentTop = routeStackRef.current[routeStackRef.current.length - 1];
      if (isFormDirtyRef.current && currentTop && getRouteKey(currentTop) !== getRouteKey(next)) {
        setPendingNavDiscard(next);
        return;
      }
      setRouteTransition(next.name === 'capture' ? 'sheet' : 'push');
      setRouteStack((prev) => [...prev, next]);
      syncBrowserHash(next, 'push');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    [syncBrowserHash]
  );

  const replaceTop = useCallback(
    (next: Route) => {
      setRouteTransition('replace');
      setRouteStack((prev) => [...prev.slice(0, -1), next]);
      syncBrowserHash(next, 'replace');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    [syncBrowserHash]
  );

  const setRootRoute = useCallback(
    (next: Route) => {
      const currentTop = routeStackRef.current[routeStackRef.current.length - 1];
      if (isFormDirtyRef.current && currentTop && getRouteKey(currentTop) !== getRouteKey(next)) {
        setPendingNavDiscard(next);
        return;
      }
      setRouteTransition('tab');
      setRouteStack([next]);
      syncBrowserHash(next, 'push');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    [syncBrowserHash]
  );

  const goBack = useCallback(() => {
    setRouteTransition('pop');
    setRouteStack((prev) => {
      const nextStack = prev.length > 1 ? prev.slice(0, -1) : [{ name: 'home' } as Route];
      const top = nextStack[nextStack.length - 1];
      syncBrowserHash(top, 'replace');
      return nextStack;
    });
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [syncBrowserHash]);

  // Warn on tab close/refresh when a form has unsaved edits
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!isFormDirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Browser Back / Forward sync via History API + unsaved edits guard
  useEffect(() => {
    const onPopState = () => {
      const target = parseHashToRoute(window.location.hash) ?? { name: 'home' };
      const currentTop = routeStackRef.current[routeStackRef.current.length - 1];
      if (currentTop && getRouteKey(currentTop) === getRouteKey(target)) return;

      if (isFormDirtyRef.current) {
        // Restore current URL until user confirms discard
        window.history.pushState(
          { trakrRoute: true, hash: routeToHash(currentTop) },
          '',
          routeToHash(currentTop)
        );
        setPendingNavDiscard(target);
        return;
      }

      setRouteTransition('pop');
      setRouteStack((prev) => {
        const idx = prev.findIndex((r) => getRouteKey(r) === getRouteKey(target));
        if (idx >= 0) return prev.slice(0, idx + 1);
        return [target];
      });
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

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

  // Initial durable load from IndexedDB + BroadcastChannel setup + persistent storage request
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
          setHighlightedReminderId(reminderParam);
          initialStack = [{ name: 'home' }, { name: 'inbox' }];
        } else if (hashRoute && hashRoute.name !== 'welcome') {
          if ('projectId' in hashRoute && !meta.snapshot.projects.some((p) => p.id === hashRoute.projectId)) {
            initialStack = [{ name: 'home' }];
          } else {
            initialStack = hashRoute.name === 'home' ? [{ name: 'home' }] : [{ name: 'home' }, hashRoute];
          }
        } else if (!hasSeen && !hasProjects && !autoStart) {
          initialStack = [{ name: 'welcome' }];
        } else {
          initialStack = [{ name: 'home' }];
        }

        setRouteStack(initialStack);
        syncBrowserHash(initialStack[initialStack.length - 1], 'replace');
        setLoading(false);

        // Request durable browser storage silently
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

    // Multi-tab BroadcastChannel listener: react to any other tab update (even same revision)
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
  }, [syncBrowserHash]);

  /**
   * Serialized FIFO commit pipeline against the latest committed snapshot.
   * Domain validation errors throw to the caller (form); storage write errors
   * surface an honest retry banner without silently dropping or overwriting data.
   */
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
        // Conflict notice is surfaced by onConflict with Reload action; never offer stale retry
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
      mutate: (latest: TrakrSnapshot) => TrakrSnapshot | { snapshot: TrakrSnapshot; message?: string },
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
    setRootRoute({ name: 'home' });
  }, [setRootRoute]);

  const getLatestSnapshot = useCallback(
    () => commitQueueRef.current?.getSnapshot() ?? snapshot,
    [snapshot]
  );

  const cloudSync = useCloudSync({
    user,
    authReady,
    localReady: !loading && !loadError,
    isOnline,
    getLatestSnapshot,
    applyRemoteSnapshot,
    onDownloadSafetyBackup: downloadSafetyBackup,
    onClearLocalData: handleClearLocalData,
    onSignOutAuth: signOutAccount,
    showToast,
  });

  notifyLocalCommitRef.current = cloudSync.notifyLocalCommit;

  const weeklyTarget = useMemo(() => getWeeklyTarget(snapshot), [snapshot]);
  const lastBackupExportedAt = useMemo(() => getLastBackupExportedAt(snapshot), [snapshot]);
  const deletedItemsCount = useMemo(
    () => getDeletedItemsSummary(snapshot).totalCount,
    [snapshot]
  );

  const unprocessedInboxCount = useMemo(
    () =>
      snapshot.inbox_items.filter(
        (i) => i.deleted_at === null && i.processing_status === InboxProcessingStatus.Unprocessed
      ).length,
    [snapshot.inbox_items]
  );

  const markOnboardingSeen = useCallback(
    async (target: Route) => {
      await commitMut((latest) => setPreferenceMut(latest, 'onboarding_seen', 'true'), '');
      setRootRoute(target);
    },
    [commitMut, setRootRoute]
  );

  const handleToggleTaskDone = useCallback(
    async (task: { id: string; status: string }) => {
      await commitMut((latest) => {
        const current = latest.tasks.find((t) => t.id === task.id && t.deleted_at === null);
        if (!current) return latest;
        const nextStatus = current.status === 'completed' ? 'todo' : 'completed';
        const res = updateTaskMut(latest, current.id, { status: nextStatus as never });
        const autoNext =
          res.nextActionClearedProjectIds.length > 0
            ? pickNextActionByTime(
                res.nextActionClearedProjectIds[0],
                res.snapshot.tasks,
                res.snapshot.milestones
              )
            : null;
        const msg =
          nextStatus === 'completed'
            ? res.nextActionClearedProjectIds.length > 0
              ? autoNext
                ? `Next: ${autoNext.task.title}`
                : 'Saved · pick a new next action'
              : 'Saved'
            : res.returnedMilestoneNames.length > 0
              ? `Saved · ${res.returnedMilestoneNames[0]} is In progress`
              : 'Saved';
        return { snapshot: res.snapshot, message: msg };
      });
    },
    [commitMut]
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
      // Automatically download a safety backup of the current local state before replacing it
      const current = commitQueueRef.current?.getSnapshot() ?? snapshot;
      const safetyPayload = createBackupPayload(current, Date.now());
      const dateStamp = new Date(safetyPayload.exported_at).toISOString().slice(0, 10);
      downloadJsonFile(
        `trakr-pre-restore-backup-${dateStamp}.json`,
        JSON.stringify(safetyPayload, null, 2)
      );

      const migrated = migrateSnapshot(payload.tables, payload.schema_version).snapshot;
      const ok = await commitMut(() => migrated, 'Backup restored');
      if (ok) {
        setRootRoute({ name: 'home' });
      }
      return ok;
    },
    [commitMut, setRootRoute, snapshot]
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
      setRootRoute({ name: 'home' });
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
  }, [downloadSafetyBackup, legacyRecovery, setRootRoute, showToast]);

  const showPrimaryNav =
    route.name === 'home' || route.name === 'projects' || route.name === 'inbox';

  const currentProject =
    'projectId' in route
      ? snapshot.projects.find((p) => p.id === route.projectId) ?? null
      : null;

  const missingRouteEntity =
    'projectId' in route && !currentProject
      ? 'project'
      : route.name === 'edit_milestone' &&
          !snapshot.milestones.some(
            (m) => m.id === route.milestoneId && m.project_id === route.projectId && m.deleted_at === null
          )
        ? 'milestone'
        : route.name === 'edit_task' &&
            !snapshot.tasks.some(
              (t) => t.id === route.taskId && t.project_id === route.projectId && t.deleted_at === null
            )
          ? 'task'
          : null;

  if (loading) {
    return (
      <div
        role="status"
        aria-label="Loading"
        className="neon-app-canvas flex min-h-screen items-center justify-center"
      >
        <img src="/icon.svg" alt="" className="h-24 w-24 select-none" draggable={false} />
      </div>
    );
  }

  if (loadError) {
    return (
      <main className="neon-app-canvas flex min-h-screen flex-col items-center justify-center p-6 text-center text-[#F5F4F1]">
        <div className="neon-glow-orange max-w-md rounded-[28px] p-6 sm:p-7">
          <h1 className="font-display text-2xl">Storage unavailable</h1>
          <p className="mt-2 text-sm text-[#A5A3AA]">{loadError}</p>
          {loadErrorRaw?.hasRaw && (
            <p className="mt-2 text-xs text-[#D5A76C]">
              Your stored data has not been overwritten or deleted. Export the raw record below for recovery before making any changes.
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {loadErrorRaw?.hasRaw && (
              <button
                type="button"
                onClick={() => {
                  const dateStamp = new Date().toISOString().slice(0, 10);
                  downloadJsonFile(
                    `trakr-corrupt-recovery-${dateStamp}.json`,
                    formatRawCorruptExport(loadErrorRaw.raw)
                  );
                }}
                className="min-h-[48px] rounded-full border border-white/[0.08] bg-[#24242B] px-6 font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
              >
                Download raw data
              </button>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[48px] rounded-full bg-[#FF4B1F] px-6 font-bold text-[#111114] shadow-[0_8px_20px_rgba(255,75,31,0.28)]"
            >
              Retry
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (route.name === 'welcome') {
    return (
      <div className="screen-stage screen-enter-tab">
        <WelcomeScreen
          onCreateFirst={() => void markOnboardingSeen({ name: 'create_project' })}
          onSkip={() => void markOnboardingSeen({ name: 'home' })}
        />
        <LegacyRecoveryModal
          open={Boolean(legacyRecovery)}
          entry={legacyRecovery?.entry ?? null}
          comparison={legacyRecovery?.comparison ?? 'use_primary'}
          primarySnapshot={snapshot}
          primaryUpdatedAt={legacyRecovery?.primaryUpdatedAt ?? 0}
          busy={legacyRecovery?.busy ?? false}
          error={legacyRecovery?.error ?? null}
          onRecover={() => void handleRecoverLegacy()}
          onKeepCurrent={() => setLegacyRecovery(null)}
          onDownloadRaw={handleDownloadLegacyRaw}
        />
      </div>
    );
  }

  return (
    <div className="neon-app-canvas min-h-screen text-[#F5F4F1] lg:flex">
      {/* Persistent Desktop Side Navigation */}
      <aside
        aria-label="Primary navigation"
        className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-white/[0.06] lg:bg-[#111114]/92 lg:p-6 lg:backdrop-blur-sm"
      >
        <div className="space-y-8">
          <button
            type="button"
            onClick={() => setRootRoute({ name: 'home' })}
            className="flex items-center gap-3 text-left"
          >
            <span className="flex items-center gap-1" aria-hidden="true">
              <span className="h-3.5 w-3.5 rounded-full bg-[#42C5EB] shadow-[0_0_10px_rgba(66,197,235,0.45)]" />
              <span className="h-4.5 w-4.5 rounded-full bg-[#FF4B1F] shadow-[0_0_12px_rgba(255,75,31,0.5)]" />
              <span className="h-3.5 w-3.5 rounded-full bg-[#C1F000] shadow-[0_0_10px_rgba(193,240,0,0.45)]" />
            </span>
            <span className="font-display text-2xl tracking-tight text-[#F5F4F1]">Trakr</span>
          </button>

          <nav className="space-y-2">
            <button
              type="button"
              onClick={() => setRootRoute({ name: 'home' })}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-full px-5 text-sm font-semibold transition-colors ${
                route.name === 'home'
                  ? 'bg-[#F5F4F1] text-[#111114]'
                  : 'text-[#D8D7DC] hover:bg-[#1B1B20]'
              }`}
            >
              <Home className="h-4.5 w-4.5" />
              <span>Home</span>
            </button>

            <button
              type="button"
              onClick={() => setRootRoute({ name: 'projects' })}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-full px-5 text-sm font-semibold transition-colors ${
                route.name === 'projects' ||
                route.name === 'project_details' ||
                route.name === 'milestones' ||
                route.name === 'tasks'
                  ? 'bg-[#F5F4F1] text-[#111114]'
                  : 'text-[#D8D7DC] hover:bg-[#1B1B20]'
              }`}
            >
              <FolderKanban className="h-4.5 w-4.5" />
              <span>Projects</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ name: 'inbox' })}
              className={`flex min-h-[48px] w-full items-center justify-between rounded-full px-5 text-sm font-semibold transition-colors ${
                route.name === 'inbox'
                  ? 'bg-[#F5F4F1] text-[#111114]'
                  : 'text-[#D8D7DC] hover:bg-[#1B1B20]'
              }`}
            >
              <span className="flex items-center gap-3">
                <Inbox className="h-4.5 w-4.5" />
                <span>Inbox</span>
              </span>
              <span
                className={`tabular-nums font-bold ${
                  route.name === 'inbox'
                    ? 'text-[#111114]'
                    : unprocessedInboxCount > 0
                      ? 'text-[#C1F000]'
                      : 'text-[#A5A3AA]'
                }`}
              >
                {unprocessedInboxCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ name: 'settings' })}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-full px-5 text-sm font-semibold transition-colors ${
                route.name === 'settings'
                  ? 'bg-[#F5F4F1] text-[#111114]'
                  : 'text-[#D8D7DC] hover:bg-[#1B1B20]'
              }`}
            >
              <Settings className="h-4.5 w-4.5" />
              <span>Settings</span>
            </button>
          </nav>
        </div>

        <div className="space-y-3">
          {user && (
            <SyncStatusButton
              status={cloudSync.syncStatus}
              variant="sidebar"
              onClick={() => navigate({ name: 'settings' })}
            />
          )}
          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={() => void install()}
              className="min-h-[44px] w-full rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-xs font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
            >
              Install app
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate({ name: 'capture' })}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#FF4B1F] px-5 text-sm font-bold text-[#111114] shadow-[0_10px_24px_rgba(255,75,31,0.3)] transition-colors hover:bg-[#FF633B]"
          >
            <Plus className="h-5 w-5 stroke-[2.5]" />
            <span>Capture</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="min-w-0 flex-1 overflow-x-clip">
        {/* Honest persistent save-error banner with safe retry */}
        {saveError && (
          <div className="mx-auto mt-4 max-w-2xl px-5 sm:px-8 lg:max-w-4xl lg:px-10">
            <div
              role="alert"
              className="motion-fade-up flex items-center justify-between gap-3 rounded-[18px] border border-[#E07670]/40 bg-[#E07670]/16 px-4 py-3 text-sm text-[#F5F4F1]"
            >
              <span>Not saved yet: {saveError.message}</span>
              <button
                type="button"
                onClick={() => void saveError.retry()}
                className="min-h-[38px] shrink-0 rounded-full bg-[#F5F4F1] px-4 text-xs font-bold text-[#111114]"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Multi-tab sync notice when another tab saved while editing */}
        {externalSyncNotice && (
          <div className="mx-auto mt-4 max-w-2xl px-5 sm:px-8 lg:max-w-4xl lg:px-10">
            <div
              role="status"
              className="neon-glow-cyan motion-fade-up flex items-center justify-between gap-3 rounded-[18px] px-4 py-3 text-sm text-[#F5F4F1]"
            >
              <span>{externalSyncNotice}</span>
              <button
                type="button"
                onClick={() => void reloadFromIndexedDb()}
                className="min-h-[38px] shrink-0 rounded-full bg-[#42C5EB] px-4 text-xs font-bold text-[#111114]"
              >
                Reload
              </button>
            </div>
          </div>
        )}

        {/* Subtle offline banner when offline */}
        {!isOnline && (
          <div className="motion-fade-up mx-auto mt-3 max-w-2xl px-5 sm:px-8 lg:max-w-4xl lg:px-10">
            <p className="neon-surface rounded-[14px] px-4 py-2 text-xs font-medium text-[#D5A76C]">
              Offline — all Trakr features continue saving locally.
            </p>
          </div>
        )}

        <div key={routeKey} className={`screen-stage screen-enter-${routeTransition}`}>
          {missingRouteEntity && (
            <div className="mx-auto max-w-lg px-5 py-20 text-center sm:px-8 lg:px-10">
              <h1 className="font-display text-2xl text-[#F5F4F1]">
                This {missingRouteEntity} is no longer available
              </h1>
              <p className="mt-2 text-sm text-[#A5A3AA]">
                It may have been removed in another tab or restored from an older backup.
              </p>
              <button
                type="button"
                onClick={() => setRootRoute({ name: 'home' })}
                className="mt-6 min-h-[48px] rounded-full bg-[#FF4B1F] px-6 text-sm font-bold text-[#111114] shadow-[0_8px_20px_rgba(255,75,31,0.28)]"
              >
                Back to Home
              </button>
            </div>
          )}

          {!missingRouteEntity && route.name === 'home' && (
            <HomeScreen
              projects={snapshot.projects}
              milestones={snapshot.milestones}
              tasks={snapshot.tasks}
              weeklyTarget={weeklyTarget}
              unprocessedInboxCount={unprocessedInboxCount}
              syncStatus={user ? cloudSync.syncStatus : 'local_only'}
              onOpenProject={(projectId) => navigate({ name: 'project_details', projectId })}
              onOpenProjects={() => setRootRoute({ name: 'projects' })}
              onOpenCreateProject={(presetRole) =>
                navigate({ name: 'create_project', presetRole })
              }
              onOpenInbox={() => navigate({ name: 'inbox' })}
              onOpenSettings={() => navigate({ name: 'settings' })}
            />
          )}

          {!missingRouteEntity && route.name === 'projects' && (
            <ProjectsScreen
              projects={snapshot.projects}
              milestones={snapshot.milestones}
              tasks={snapshot.tasks}
              onOpenProject={(projectId) => navigate({ name: 'project_details', projectId })}
              onCreateProject={() => navigate({ name: 'create_project' })}
              onImportProject={() => navigate({ name: 'import_project' })}
            />
          )}

          {!missingRouteEntity && route.name === 'import_project' && (
            <ImportMarkdownScreen
              existingProjects={snapshot.projects}
              onCancel={goBack}
              onDirtyChange={setIsFormDirty}
              onCreateProject={async (draft) => {
                try {
                  const res = await commitMutWithResult((latest) => {
                    const created = importProjectFromMarkdownMut(latest, draft);
                    return { snapshot: created.snapshot, value: created.project.id };
                  }, 'Project imported');
                  if (res.ok && res.value) {
                    setIsFormDirty(false);
                    replaceTop({ name: 'project_details', projectId: res.value });
                    return { ok: true };
                  }
                  return {
                    ok: false,
                    error: res.error?.message || 'Changes could not be saved locally.',
                  };
                } catch (err) {
                  return {
                    ok: false,
                    error: err instanceof Error ? err.message : 'Unable to import project.',
                  };
                }
              }}
            />
          )}

          {!missingRouteEntity && route.name === 'create_project' && (
            <ProjectFormScreen
              mode="create"
              presetRole={route.presetRole}
              allProjects={snapshot.projects}
              onCancel={goBack}
              onDirtyChange={setIsFormDirty}
              onSubmitCreate={async (data) => {
                const res = await commitMutWithResult((latest) => {
                  const created = createProjectMut(latest, data);
                  return { snapshot: created.snapshot, value: created.project.id };
                }, 'Saved');
                if (res.ok && res.value) {
                  setIsFormDirty(false);
                  replaceTop({ name: 'project_details', projectId: res.value });
                }
                return res.ok;
              }}
              onSubmitEdit={async () => false}
            />
          )}

          {!missingRouteEntity && route.name === 'edit_project' && currentProject && (
            <ProjectFormScreen
              mode="edit"
              initialProject={currentProject}
              allProjects={snapshot.projects}
              onCancel={goBack}
              onDirtyChange={setIsFormDirty}
              onSubmitCreate={async () => false}
              onSubmitEdit={async (data) => {
                const ok = await commitMut(
                  (latest) => updateProjectMut(latest, currentProject.id, data),
                  'Saved'
                );
                if (ok) {
                  setIsFormDirty(false);
                  goBack();
                }
                return ok;
              }}
            />
          )}

          {!missingRouteEntity && route.name === 'project_details' && currentProject && (
            <ProjectDetailsScreen
              project={currentProject}
              allProjects={snapshot.projects}
              milestones={snapshot.milestones}
              tasks={snapshot.tasks}
              activities={snapshot.activity_records}
              onBack={goBack}
              onEdit={() => navigate({ name: 'edit_project', projectId: currentProject.id })}
              onOpenMilestones={() =>
                navigate({ name: 'milestones', projectId: currentProject.id })
              }
              onOpenMilestone={(milestoneId) =>
                navigate({ name: 'edit_milestone', projectId: currentProject.id, milestoneId })
              }
              onOpenTasks={() => navigate({ name: 'tasks', projectId: currentProject.id })}
              onAddTask={() =>
                navigate({ name: 'create_task', projectId: currentProject.id, milestoneId: null })
              }
              onEditTask={(taskId) =>
                navigate({ name: 'edit_task', projectId: currentProject.id, taskId })
              }
              onToggleTaskDone={handleToggleTaskDone}
              onSelectNextAction={async (taskId) => {
                await commitMut(
                  (latest) => setProjectNextActionMut(latest, currentProject.id, taskId),
                  'Saved'
                );
              }}
              onSaveNotes={async (notes) =>
                commitMut(
                  (latest) => updateProjectMut(latest, currentProject.id, { notes }),
                  'Saved'
                )
              }
              onDirtyChange={setIsFormDirty}
              onCompleteMilestone={async (milestoneId) => {
                await commitMut(
                  (latest) => completeMilestoneMut(latest, milestoneId),
                  'Milestone completed'
                );
              }}
              onRequestRole={(role) =>
                setRoleSwitchRequest({ targetProject: currentProject, desiredRole: role })
              }
              onClearRole={async () => {
                await commitMut((latest) => clearRoleMut(latest, currentProject.id), 'Saved');
              }}
              onActivatePlanned={async () => {
                await commitMut(
                  (latest) => activatePlannedProjectMut(latest, currentProject.id),
                  'Project activated'
                );
              }}
              onPause={async () => {
                await commitMut(
                  (latest) => pauseProjectMut(latest, currentProject.id),
                  'Project paused'
                );
              }}
              onResume={async () => {
                await commitMut(
                  (latest) => resumeProjectMut(latest, currentProject.id),
                  'Project resumed'
                );
              }}
              onOpenCompleteProject={() => setCompleteProjectId(currentProject.id)}
              onReopenProject={async () => {
                await commitMut(
                  (latest) => reopenProjectMut(latest, currentProject.id),
                  'Project reopened'
                );
              }}
              onArchive={async () => {
                await commitMut(
                  (latest) => archiveProjectMut(latest, currentProject.id),
                  'Project archived'
                );
              }}
              onRestore={async () => {
                await commitMut(
                  (latest) => restoreProjectMut(latest, currentProject.id),
                  'Project restored'
                );
              }}
            />
          )}

          {!missingRouteEntity && route.name === 'milestones' && currentProject && (
            <MilestonesScreen
              project={currentProject}
              allProjects={snapshot.projects}
              milestones={snapshot.milestones}
              tasks={snapshot.tasks}
              onBack={goBack}
              onAddMilestone={() =>
                navigate({ name: 'create_milestone', projectId: currentProject.id })
              }
              onEditMilestone={(milestoneId) =>
                navigate({ name: 'edit_milestone', projectId: currentProject.id, milestoneId })
              }
              onCompleteMilestone={async (milestoneId) => {
                await commitMut(
                  (latest) => completeMilestoneMut(latest, milestoneId),
                  'Milestone completed'
                );
              }}
            />
          )}

          {!missingRouteEntity && route.name === 'create_milestone' && currentProject && (
            <MilestoneEditorScreen
              mode="create"
              orderIndex={0}
              totalCount={0}
              tasks={snapshot.tasks}
              onCancel={goBack}
              onDirtyChange={setIsFormDirty}
              onSave={async (data) => {
                const ok = await commitMut(
                  (latest) =>
                    createMilestoneMut(latest, {
                      project_id: currentProject.id,
                      ...data,
                    }).snapshot,
                  'Saved'
                );
                if (ok) {
                  setIsFormDirty(false);
                  goBack();
                }
                return ok;
              }}
            />
          )}

          {!missingRouteEntity && route.name === 'edit_milestone' && currentProject && (() => {
            const siblings = snapshot.milestones
              .filter((m) => m.project_id === currentProject.id && m.deleted_at === null)
              .sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at);
            const idx = siblings.findIndex((m) => m.id === route.milestoneId);
            const target = siblings[idx] ?? null;
            if (!target) return null;
            return (
              <MilestoneEditorScreen
                mode="edit"
                milestone={target}
                orderIndex={idx}
                totalCount={siblings.length}
                tasks={snapshot.tasks}
                onCancel={goBack}
                onDirtyChange={setIsFormDirty}
                onSave={async (data) => {
                  const ok = await commitMut(
                    (latest) => updateMilestoneMut(latest, target.id, data),
                    'Saved'
                  );
                  if (ok) {
                    setIsFormDirty(false);
                    goBack();
                  }
                  return ok;
                }}
                onReorder={async (dir) => {
                  await commitMut(
                    (latest) => reorderMilestoneMut(latest, target.id, dir),
                    'Saved'
                  );
                }}
                onComplete={async () => {
                  await commitMut(
                    (latest) => completeMilestoneMut(latest, target.id),
                    'Milestone completed'
                  );
                }}
                onReopen={async () => {
                  await commitMut(
                    (latest) => reopenMilestoneMut(latest, target.id),
                    'Milestone reopened'
                  );
                }}
                onDelete={async () => {
                  const ok = await commitMut(
                    (latest) => deleteMilestoneMut(latest, target.id),
                    'Milestone removed'
                  );
                  if (ok) {
                    setIsFormDirty(false);
                    goBack();
                  }
                  return ok;
                }}
              />
            );
          })()}

          {!missingRouteEntity && route.name === 'tasks' && currentProject && (
            <TasksScreen
              project={currentProject}
              allProjects={snapshot.projects}
              milestones={snapshot.milestones}
              tasks={snapshot.tasks}
              onBack={goBack}
              onAddTask={(milestoneId) =>
                navigate({ name: 'create_task', projectId: currentProject.id, milestoneId })
              }
              onEditTask={(taskId) =>
                navigate({ name: 'edit_task', projectId: currentProject.id, taskId })
              }
              onToggleTaskDone={handleToggleTaskDone}
            />
          )}

          {!missingRouteEntity && route.name === 'create_task' && currentProject && (
            <TaskEditorScreen
              mode="create"
              initialProjectId={currentProject.id}
              initialMilestoneId={route.milestoneId}
              projects={snapshot.projects}
              milestones={snapshot.milestones}
              isCurrentNextAction={false}
              onCancel={goBack}
              onDirtyChange={setIsFormDirty}
              onSave={async (data) => {
                const ok = await commitMut((latest) => {
                  const res = createTaskMut(latest, data);
                  const msg =
                    res.returnedMilestoneNames.length > 0
                      ? `Saved · ${res.returnedMilestoneNames[0]} returned to In progress`
                      : 'Saved';
                  return { snapshot: res.snapshot, message: msg };
                }, 'Saved');
                if (ok) {
                  setIsFormDirty(false);
                  goBack();
                }
                return ok;
              }}
            />
          )}

          {!missingRouteEntity && route.name === 'edit_task' && currentProject && (() => {
            const target =
              snapshot.tasks.find((t) => t.id === route.taskId && t.deleted_at === null) ?? null;
            if (!target) return null;
            const proj =
              snapshot.projects.find((p) => p.id === target.project_id) ?? currentProject;
            const siblings = snapshot.tasks
              .filter(
                (t) =>
                  t.project_id === target.project_id &&
                  t.milestone_id === target.milestone_id &&
                  t.deleted_at === null
              )
              .sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at);
            const orderIndex = siblings.findIndex((t) => t.id === target.id);
            return (
              <TaskEditorScreen
                mode="edit"
                initialProjectId={target.project_id}
                task={target}
                projects={snapshot.projects}
                milestones={snapshot.milestones}
                isCurrentNextAction={proj.next_action_task_id === target.id}
                orderIndex={orderIndex >= 0 ? orderIndex : 0}
                totalInGroup={siblings.length}
                onCancel={goBack}
                onDirtyChange={setIsFormDirty}
                onSave={async (data) => {
                  const ok = await commitMut((latest) => {
                    const res = updateTaskMut(latest, target.id, data);
                    const autoNext =
                      res.nextActionClearedProjectIds.length > 0
                        ? pickNextActionByTime(
                            res.nextActionClearedProjectIds[0],
                            res.snapshot.tasks,
                            res.snapshot.milestones
                          )
                        : null;
                    const msg =
                      res.returnedMilestoneNames.length > 0
                        ? `Saved · ${res.returnedMilestoneNames[0]} returned to In progress`
                        : res.nextActionClearedProjectIds.length > 0
                          ? autoNext
                            ? `Next: ${autoNext.task.title}`
                            : 'Saved · pick a new next action'
                          : 'Saved';
                    return { snapshot: res.snapshot, message: msg };
                  }, 'Saved');
                  if (ok) {
                    setIsFormDirty(false);
                    goBack();
                  }
                  return ok;
                }}
                onReorder={async (dir) => {
                  await commitMut((latest) => reorderTaskMut(latest, target.id, dir), 'Saved');
                }}
                onDelete={async () => {
                  const ok = await commitMut(
                    (latest) => deleteTaskMut(latest, target.id).snapshot,
                    'Task deleted'
                  );
                  if (ok) {
                    setIsFormDirty(false);
                    goBack();
                  }
                  return ok;
                }}
              />
            );
          })()}

          {!missingRouteEntity && route.name === 'capture' && (
            <QuickCaptureScreen
              projects={snapshot.projects}
              onClose={goBack}
              onDirtyChange={setIsFormDirty}
              onSaveToInbox={async (input) => {
                return commitMut(
                  (latest) => createInboxItemMut(latest, input).snapshot,
                  'Saved to Inbox'
                );
              }}
              onSaveDirectTask={async ({ project_id, title }) => {
                return commitMut(
                  (latest) => createTaskMut(latest, { project_id, title }).snapshot,
                  'Added to project tasks'
                );
              }}
            />
          )}

          {!missingRouteEntity && route.name === 'inbox' && (
            <InboxScreen
              items={snapshot.inbox_items}
              projects={snapshot.projects}
              milestones={snapshot.milestones}
              tasks={snapshot.tasks}
              highlightedReminderId={highlightedReminderId}
              onClearHighlight={() => setHighlightedReminderId(null)}
              onBack={() => {
                setHighlightedReminderId(null);
                goBack();
              }}
              onOpenCapture={() => navigate({ name: 'capture' })}
              onOpenProject={(projectId) => navigate({ name: 'project_details', projectId })}
              onOpenTask={(projectId, taskId) => navigate({ name: 'edit_task', projectId, taskId })}
              onConvertToTask={async (itemId, opts) => {
                return commitMut((latest) => {
                  const res = convertInboxToTaskMut(latest, itemId, opts);
                  return {
                    snapshot: res.snapshot,
                    message: res.alreadyConverted ? 'Already converted' : 'Converted to task',
                  };
                });
              }}
              onConvertToProject={async (itemId, opts) => {
                return commitMut((latest) => {
                  const res = convertInboxToProjectMut(latest, itemId, opts);
                  return {
                    snapshot: res.snapshot,
                    message: res.alreadyConverted ? 'Already converted' : 'Created Planned project',
                  };
                });
              }}
              onUpdateReminder={async (itemId, remindAt) => {
                return commitMut(
                  (latest) => updateInboxReminderMut(latest, itemId, remindAt),
                  'Saved'
                );
              }}
              onArchiveItem={async (itemId) => {
                return commitMut((latest) => archiveInboxItemMut(latest, itemId), 'Archived');
              }}
              onDeleteItem={async (itemId) => {
                return commitMut((latest) => deleteInboxItemMut(latest, itemId), 'Deleted');
              }}
            />
          )}

          {!missingRouteEntity && route.name === 'settings' && (
            <SettingsScreen
              weeklyTarget={weeklyTarget}
              lastBackupExportedAt={lastBackupExportedAt}
              storagePersisted={storagePersisted}
              deletedCount={deletedItemsCount}
              onOpenTrash={() => setTrashOpen(true)}
              user={user}
              authBusy={authBusy}
              authError={authError}
              syncStatus={cloudSync.syncStatus}
              syncError={cloudSync.syncError}
              lastSyncedAt={cloudSync.lastSyncedAt}
              pendingUpload={cloudSync.pendingUpload}
              onSignInGoogle={async () => {
                await signInWithGoogle();
              }}
              onSignOutChoice={cloudSync.handleSignOutWithChoice}
              onSyncNow={cloudSync.syncNow}
              onBack={goBack}
              onChangeWeeklyTarget={async (target) => {
                return commitMut(
                  (latest) => setPreferenceMut(latest, 'weekly_task_target', String(target)),
                  'Saved'
                );
              }}
              onExportBackup={handleExportBackup}
              onRestoreBackup={handleRestoreBackup}
            />
          )}
        </div>
      </main>

      {/* Mobile Floating Liquid-Glass Pill Navigation */}
      {showPrimaryNav && (
        <MobileNavPill
          activeRoute={route.name as 'home' | 'projects' | 'inbox'}
          onGoHome={() => setRootRoute({ name: 'home' })}
          onGoProjects={() => setRootRoute({ name: 'projects' })}
          onOpenCapture={() => navigate({ name: 'capture' })}
        />
      )}

      {/* Brief non-blocking confirmation toast (shown ONLY after durable IDB save) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`pointer-events-none fixed bottom-24 left-1/2 z-50 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full bg-[#F5F4F1] px-5 py-2.5 text-center text-xs font-bold leading-snug text-[#111114] shadow-[0_12px_32px_rgba(0,0,0,0.45)] lg:bottom-7 lg:left-auto lg:right-8 lg:translate-x-0 ${
            toastClosing ? 'toast-out' : 'toast-in'
          }`}
        >
          {toast}
        </div>
      )}

      {/* Atomic Main/Secondary Role Switch Modal */}
      <RoleSwitchModal
        request={roleSwitchRequest}
        allProjects={snapshot.projects}
        onClose={() => setRoleSwitchRequest(null)}
        onConfirm={async (opts: {
          activateIfPlanned?: boolean;
          previousMainOutcome?: PreviousMainOutcome;
          displaceSecondaryId?: string;
        }) => {
          if (!roleSwitchRequest) return false;
          return commitMut(
            (latest) =>
              roleSwitchRequest.desiredRole === AttentionRole.Main
                ? setMainProjectMut(latest, roleSwitchRequest.targetProject.id, opts)
                : setSecondaryProjectMut(latest, roleSwitchRequest.targetProject.id, opts),
            'Saved'
          );
        }}
      />

      {/* Explicit Complete Project Workflow Modal (stays mounted during exit animation) */}
      {(() => {
        const activeId = completeProjectId ?? lastCompleteProjectIdRef.current;
        const proj = activeId ? snapshot.projects.find((p) => p.id === activeId) : null;
        if (!proj) return null;
        return (
          <CompleteProjectModal
            open={Boolean(completeProjectId)}
            project={proj}
            allProjects={snapshot.projects}
            tasks={snapshot.tasks}
            onClose={() => setCompleteProjectId(null)}
            onConfirm={async (resolutions: Record<string, OpenTaskResolution>) => {
              return commitMut(
                (latest) => completeProjectMut(latest, proj.id, resolutions),
                'Project completed'
              );
            }}
          />
        );
      })()}

      {/* Unsaved edits guard for browser Back/Forward */}
      <ConfirmModal
        open={Boolean(pendingNavDiscard)}
        title="Discard unsaved changes?"
        message="You have unsaved edits on this screen. Leave without saving?"
        confirmLabel="Discard"
        destructive
        onCancel={() => setPendingNavDiscard(null)}
        onConfirm={() => {
          const target = pendingNavDiscard;
          setPendingNavDiscard(null);
          setIsFormDirty(false);
          if (!target) return;
          setRouteTransition('pop');
          setRouteStack((prev) => {
            const idx = prev.findIndex((r) => getRouteKey(r) === getRouteKey(target));
            return idx >= 0 ? prev.slice(0, idx + 1) : [target];
          });
          syncBrowserHash(target, 'replace');
          window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
        }}
      />
      {/* First Sign-In Migration / Merge Choice Modal */}
      <FirstSignInSyncModal
        prompt={cloudSync.firstSignInPrompt}
        busy={cloudSync.choiceBusy}
        onChoose={(choice) => void cloudSync.resolveFirstSignInChoice(choice)}
        onCancel={() => void cloudSync.cancelFirstSignInPrompt()}
      />

      {/* Legacy localStorage fallback recovery modal */}
      <LegacyRecoveryModal
        open={Boolean(legacyRecovery)}
        entry={legacyRecovery?.entry ?? null}
        comparison={legacyRecovery?.comparison ?? 'use_primary'}
        primarySnapshot={snapshot}
        primaryUpdatedAt={legacyRecovery?.primaryUpdatedAt ?? 0}
        busy={legacyRecovery?.busy ?? false}
        error={legacyRecovery?.error ?? null}
        onRecover={() => void handleRecoverLegacy()}
        onKeepCurrent={() => setLegacyRecovery(null)}
        onDownloadRaw={handleDownloadLegacyRaw}
      />

      {/* Recently deleted / Trash recovery modal */}
      <TrashModal
        open={trashOpen}
        snapshot={snapshot}
        onClose={() => setTrashOpen(false)}
        onRestoreTask={async (taskId) => {
          try {
            const res = await commitMutWithResult((latest) => {
              const out = restoreTaskMut(latest, taskId);
              const message = out.detachedFromMilestoneName
                ? `Task restored to project tasks (${out.detachedFromMilestoneName} was removed)`
                : out.returnedMilestoneNames.length > 0
                  ? `Task restored · ${out.returnedMilestoneNames[0]} is In progress`
                  : 'Task restored';
              return { snapshot: out.snapshot, value: undefined, message };
            }, 'Task restored');
            return res.ok ? { ok: true } : { ok: false, error: res.error?.message };
          } catch (err) {
            return {
              ok: false,
              error: err instanceof Error ? err.message : 'Task could not be restored.',
            };
          }
        }}
        onRestoreMilestone={async (milestoneId) => {
          try {
            const res = await commitMutWithResult((latest) => {
              const out = restoreMilestoneMut(latest, milestoneId);
              return { snapshot: out.snapshot, value: undefined, message: 'Milestone restored' };
            }, 'Milestone restored');
            return res.ok ? { ok: true } : { ok: false, error: res.error?.message };
          } catch (err) {
            return {
              ok: false,
              error: err instanceof Error ? err.message : 'Milestone could not be restored.',
            };
          }
        }}
        onRestoreInboxItem={async (itemId) => {
          try {
            const res = await commitMutWithResult((latest) => {
              const out = restoreInboxItemMut(latest, itemId);
              return { snapshot: out.snapshot, value: undefined, message: 'Inbox item restored' };
            }, 'Inbox item restored');
            return res.ok ? { ok: true } : { ok: false, error: res.error?.message };
          } catch (err) {
            return {
              ok: false,
              error: err instanceof Error ? err.message : 'Inbox item could not be restored.',
            };
          }
        }}
      />
    </div>
  );
}
