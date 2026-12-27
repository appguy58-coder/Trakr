import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderKanban, Home, Inbox, Plus, Settings } from 'lucide-react';
import {
  AttentionRole,
  type BackupPayload,
  InboxItemType,
  InboxProcessingStatus,
  type OpenTaskResolution,
  type PreviousMainOutcome,
  type Priority,
  ProjectStatus,
  type Task,
  TaskStatus,
  type TrakrSnapshot,
} from './domain/types';
import { createBackupPayload } from './domain/backup';
import { migrateSnapshot } from './data/migrations';
import {
  createEmptySnapshot,
  downloadJsonFile,
  loadSnapshot,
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
  getWeeklyTarget,
  pauseProjectMut,
  reopenMilestoneMut,
  reopenProjectMut,
  reorderMilestoneMut,
  reorderTaskMut,
  restoreProjectMut,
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
import {
  getNotificationPermissionState,
  useOnlineStatus,
  usePWAInstall,
} from './utils/pwa';
import { WelcomeScreen } from './components/screens/WelcomeScreen';
import { HomeScreen } from './components/screens/HomeScreen';
import { ProjectsScreen } from './components/screens/ProjectsScreen';
import { ProjectFormScreen } from './components/screens/ProjectFormScreen';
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

type Route =
  | { name: 'welcome' }
  | { name: 'home' }
  | { name: 'projects' }
  | { name: 'create_project'; presetRole?: AttentionRole }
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

export default function App() {
  const [snapshot, setSnapshot] = useState<TrakrSnapshot>(() => createEmptySnapshot());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<{ message: string; pending: TrakrSnapshot } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastClosing, setToastClosing] = useState(false);
  const [routeStack, setRouteStack] = useState<Route[]>([{ name: 'home' }]);
  const [routeTransition, setRouteTransition] = useState<
    'tab' | 'push' | 'pop' | 'sheet' | 'replace'
  >('tab');

  const [roleSwitchRequest, setRoleSwitchRequest] = useState<RoleSwitchRequest | null>(null);
  const [completeProjectId, setCompleteProjectId] = useState<string | null>(null);
  const lastCompleteProjectIdRef = useRef<string | null>(null);
  if (completeProjectId) lastCompleteProjectIdRef.current = completeProjectId;
  const [highlightedReminderId, setHighlightedReminderId] = useState<string | null>(null);

  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const notifiedIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const toastCloseTimerRef = useRef<number | null>(null);

  const route = routeStack[routeStack.length - 1] ?? { name: 'home' };

  const routeKey = useMemo(() => {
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
  }, [route]);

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

  const navigate = useCallback((next: Route) => {
    setRouteTransition(next.name === 'capture' ? 'sheet' : 'push');
    setRouteStack((prev) => [...prev, next]);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const replaceTop = useCallback((next: Route) => {
    setRouteTransition('replace');
    setRouteStack((prev) => [...prev.slice(0, -1), next]);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const setRootRoute = useCallback((next: Route) => {
    setRouteTransition('tab');
    setRouteStack([next]);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const goBack = useCallback(() => {
    setRouteTransition('pop');
    setRouteStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : [{ name: 'home' }]));
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  // Initial durable load from IndexedDB
  useEffect(() => {
    let mounted = true;
    const params = new URLSearchParams(window.location.search);
    const autoStart = params.get('autostart') === '1';
    const reminderParam = params.get('reminder');

    loadSnapshot()
      .then((loaded) => {
        if (!mounted) return;
        setSnapshot(loaded);
        const hasSeen = getHasCompletedOnboarding(loaded);
        const hasProjects = loaded.projects.length > 0;
        if (reminderParam) {
          setHighlightedReminderId(reminderParam);
          setRouteStack([{ name: 'home' }, { name: 'inbox' }]);
        } else if (!hasSeen && !hasProjects && !autoStart) {
          setRouteStack([{ name: 'welcome' }]);
        } else {
          setRouteStack([{ name: 'home' }]);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!mounted) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to open local storage.');
        setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  // Local reminder check (never fires a burst of overdue notifications on launch)
  useEffect(() => {
    if (loading) return;
    const launchMs = Date.now();
    const checkReminders = () => {
      if (getNotificationPermissionState() !== 'granted') return;
      const now = Date.now();
      for (const item of snapshot.inbox_items) {
        if (
          item.deleted_at !== null ||
          item.processing_status !== InboxProcessingStatus.Unprocessed ||
          item.type !== InboxItemType.Reminder ||
          !item.notification_enabled ||
          item.remind_at === null ||
          notifiedIdsRef.current.has(item.id)
        ) {
          continue;
        }
        // Only fire reminders that become due *after* app opened (overdue stay quiet in Inbox)
        if (item.remind_at >= launchMs - 5000 && item.remind_at <= now) {
          notifiedIdsRef.current.add(item.id);
          try {
            const n = new Notification('Trakr Reminder', { body: item.content });
            n.onclick = () => {
              window.focus();
              setHighlightedReminderId(item.id);
              navigate({ name: 'inbox' });
            };
          } catch {
            // Browser denied or restricted notification creation
          }
        }
      }
    };
    const id = window.setInterval(checkReminders, 30000);
    return () => window.clearInterval(id);
  }, [loading, navigate, snapshot.inbox_items]);

  /**
   * Commits a snapshot transactionally and ONLY updates UI confirmation ("Saved")
   * after the local database confirms the write.
   */
  const commit = useCallback(
    async (next: TrakrSnapshot, successMessage = 'Saved') => {
      try {
        await saveSnapshotAtomic(next);
        setSnapshot(next);
        setSaveError(null);
        if (successMessage) showToast(successMessage);
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Changes could not be saved locally.';
        setSaveError({ message, pending: next });
        return false;
      }
    },
    [showToast]
  );

  const weeklyTarget = useMemo(() => getWeeklyTarget(snapshot), [snapshot]);

  const unprocessedInboxCount = useMemo(
    () =>
      snapshot.inbox_items.filter(
        (i) => i.deleted_at === null && i.processing_status === InboxProcessingStatus.Unprocessed
      ).length,
    [snapshot.inbox_items]
  );

  const overdueReminderCount = useMemo(() => {
    const now = Date.now();
    return snapshot.inbox_items.filter(
      (i) =>
        i.deleted_at === null &&
        i.processing_status === InboxProcessingStatus.Unprocessed &&
        i.type === InboxItemType.Reminder &&
        i.remind_at !== null &&
        i.remind_at < now
    ).length;
  }, [snapshot.inbox_items]);

  const markOnboardingSeen = useCallback(
    async (target: Route) => {
      const next = setPreferenceMut(snapshot, 'onboarding_seen', 'true');
      await commit(next, '');
      setRootRoute(target);
    },
    [commit, setRootRoute, snapshot]
  );

  const handleToggleTaskDone = useCallback(
    async (task: Task) => {
      const nextStatus =
        task.status === TaskStatus.Completed ? TaskStatus.Todo : TaskStatus.Completed;
      const res = updateTaskMut(snapshot, task.id, { status: nextStatus });
      const msg =
        nextStatus === TaskStatus.Completed
          ? res.nextActionClearedProjectIds.length > 0
            ? 'Saved · pick a new next action'
            : 'Saved'
          : res.returnedMilestoneNames.length > 0
            ? `Saved · ${res.returnedMilestoneNames[0]} is In progress`
            : 'Saved';
      await commit(res.snapshot, msg);
    },
    [commit, snapshot]
  );

  const handleExportBackup = useCallback(() => {
    const payload = createBackupPayload(snapshot);
    const dateStamp = new Date(payload.exported_at).toISOString().slice(0, 10);
    downloadJsonFile(`trakr-backup-${dateStamp}.json`, JSON.stringify(payload, null, 2));
    showToast('Backup exported');
  }, [showToast, snapshot]);

  const handleRestoreBackup = useCallback(
    async (payload: BackupPayload) => {
      const migrated = migrateSnapshot(payload.tables, payload.schema_version).snapshot;
      const ok = await commit(migrated, 'Backup restored');
      if (ok) {
        setRootRoute({ name: 'home' });
      }
    },
    [commit, setRootRoute]
  );

  const showPrimaryNav =
    route.name === 'home' || route.name === 'projects' || route.name === 'inbox';

  const currentProject =
    'projectId' in route
      ? snapshot.projects.find((p) => p.id === route.projectId) ?? null
      : null;

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#121214] text-[#9A9AA2]">
        <p className="font-display text-xl text-[#F2F1EE]">Trakr</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#121214] p-6 text-center text-[#F2F1EE]">
        <h1 className="font-display text-2xl">Storage unavailable</h1>
        <p className="mt-2 max-w-md text-sm text-[#9A9AA2]">{loadError}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 min-h-[48px] rounded-full bg-[#FA4A21] px-6 font-bold text-[#111111]"
        >
          Retry
        </button>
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
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#121214] text-[#F2F1EE] lg:flex">
      {/* Persistent Desktop Side Navigation (MVP 1: Home & Projects + Inbox/Settings/Capture) */}
      <aside
        aria-label="Primary navigation"
        className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-[#242429] lg:bg-[#121214] lg:p-6"
      >
        <div className="space-y-8">
          <button
            type="button"
            onClick={() => setRootRoute({ name: 'home' })}
            className="flex items-center gap-3 text-left"
          >
            <span className="flex items-center gap-1" aria-hidden="true">
              <span className="h-3.5 w-3.5 rounded-full bg-[#53C9F0]" />
              <span className="h-4.5 w-4.5 rounded-full bg-[#FA4A21]" />
              <span className="h-3.5 w-3.5 rounded-full bg-[#C6F21A]" />
            </span>
            <span className="font-display text-2xl tracking-tight text-[#F2F1EE]">Trakr</span>
          </button>

          <nav className="space-y-2">
            <button
              type="button"
              onClick={() => setRootRoute({ name: 'home' })}
              className={`flex min-h-[48px] w-full items-center gap-3 rounded-full px-5 text-sm font-semibold transition-colors ${
                route.name === 'home'
                  ? 'bg-[#F2F1EE] text-[#111111]'
                  : 'text-[#D6D6DB] hover:bg-[#1D1D21]'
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
                  ? 'bg-[#F2F1EE] text-[#111111]'
                  : 'text-[#D6D6DB] hover:bg-[#1D1D21]'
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
                  ? 'bg-[#F2F1EE] text-[#111111]'
                  : 'text-[#D6D6DB] hover:bg-[#1D1D21]'
              }`}
            >
              <span className="flex items-center gap-3">
                <Inbox className="h-4.5 w-4.5" />
                <span>Inbox</span>
              </span>
              <span
                className={`tabular-nums font-bold ${
                  route.name === 'inbox'
                    ? 'text-[#111111]'
                    : unprocessedInboxCount > 0
                      ? 'text-[#C6F21A]'
                      : 'text-[#9A9AA2]'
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
                  ? 'bg-[#F2F1EE] text-[#111111]'
                  : 'text-[#D6D6DB] hover:bg-[#1D1D21]'
              }`}
            >
              <Settings className="h-4.5 w-4.5" />
              <span>Settings</span>
            </button>
          </nav>
        </div>

        <div className="space-y-3">
          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={() => void install()}
              className="min-h-[44px] w-full rounded-full bg-[#2A2A30] px-5 text-xs font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
            >
              Install app
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate({ name: 'capture' })}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#FA4A21] px-5 text-sm font-bold text-[#111111] transition-opacity hover:opacity-95"
          >
            <Plus className="h-5 w-5 stroke-[2.5]" />
            <span>Capture</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="min-w-0 flex-1 overflow-x-clip">
        {/* Honest persistent save-error banner with retry */}
        {saveError && (
          <div
            role="alert"
            className="motion-fade-up mx-auto mt-3 flex max-w-2xl items-center justify-between gap-3 rounded-[18px] bg-[#CE7772]/20 px-4 py-3 text-sm text-[#F2F1EE] lg:max-w-4xl"
          >
            <span>Not saved yet: {saveError.message}</span>
            <button
              type="button"
              onClick={() => void commit(saveError.pending, 'Saved')}
              className="min-h-[38px] shrink-0 rounded-full bg-[#F2F1EE] px-4 text-xs font-bold text-[#111111]"
            >
              Retry
            </button>
          </div>
        )}

        {/* Subtle offline banner when offline */}
        {!isOnline && (
          <div className="motion-fade-up mx-auto mt-2 max-w-2xl px-4 lg:max-w-4xl">
            <p className="rounded-[14px] bg-[#1D1D21] px-4 py-2 text-xs font-medium text-[#D5A76C]">
              Offline — all Trakr features continue saving locally.
            </p>
          </div>
        )}

        <div
          key={routeKey}
          className={`screen-stage screen-enter-${routeTransition}`}
        >
        {route.name === 'home' && (
          <HomeScreen
            projects={snapshot.projects}
            milestones={snapshot.milestones}
            tasks={snapshot.tasks}
            weeklyTarget={weeklyTarget}
            unprocessedInboxCount={unprocessedInboxCount}
            onOpenProject={(projectId) => navigate({ name: 'project_details', projectId })}
            onOpenProjects={() => setRootRoute({ name: 'projects' })}
            onOpenCreateProject={(presetRole) =>
              navigate({ name: 'create_project', presetRole })
            }
            onOpenInbox={() => navigate({ name: 'inbox' })}
            onOpenSettings={() => navigate({ name: 'settings' })}
          />
        )}

        {route.name === 'projects' && (
          <ProjectsScreen
            projects={snapshot.projects}
            milestones={snapshot.milestones}
            tasks={snapshot.tasks}
            onOpenProject={(projectId) => navigate({ name: 'project_details', projectId })}
            onCreateProject={() => navigate({ name: 'create_project' })}
          />
        )}

        {route.name === 'create_project' && (
          <ProjectFormScreen
            mode="create"
            presetRole={route.presetRole}
            allProjects={snapshot.projects}
            onCancel={goBack}
            onSubmitCreate={async (data) => {
              const res = createProjectMut(snapshot, data);
              const ok = await commit(res.snapshot, 'Saved');
              if (ok) replaceTop({ name: 'project_details', projectId: res.project.id });
            }}
            onSubmitEdit={async () => {}}
          />
        )}

        {route.name === 'edit_project' && currentProject && (
          <ProjectFormScreen
            mode="edit"
            initialProject={currentProject}
            allProjects={snapshot.projects}
            onCancel={goBack}
            onSubmitCreate={async () => {}}
            onSubmitEdit={async (data) => {
              const next = updateProjectMut(snapshot, currentProject.id, data);
              const ok = await commit(next, 'Saved');
              if (ok) goBack();
            }}
          />
        )}

        {route.name === 'project_details' && currentProject && (
          <ProjectDetailsScreen
            project={currentProject}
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
              const next = setProjectNextActionMut(snapshot, currentProject.id, taskId);
              await commit(next, 'Saved');
            }}
            onSaveNotes={async (notes) => {
              const next = updateProjectMut(snapshot, currentProject.id, { notes });
              await commit(next, 'Saved');
            }}
            onCompleteMilestone={async (milestoneId) => {
              const next = completeMilestoneMut(snapshot, milestoneId);
              await commit(next, 'Milestone completed');
            }}
            onRequestRole={(role) =>
              setRoleSwitchRequest({ targetProject: currentProject, desiredRole: role })
            }
            onClearRole={async () => {
              await commit(clearRoleMut(snapshot, currentProject.id), 'Saved');
            }}
            onActivatePlanned={async () => {
              await commit(activatePlannedProjectMut(snapshot, currentProject.id), 'Project activated');
            }}
            onPause={async () => {
              await commit(pauseProjectMut(snapshot, currentProject.id), 'Project paused');
            }}
            onResume={async () => {
              await commit(resumeProjectMut(snapshot, currentProject.id), 'Project resumed');
            }}
            onOpenCompleteProject={() => setCompleteProjectId(currentProject.id)}
            onReopenProject={async () => {
              await commit(reopenProjectMut(snapshot, currentProject.id), 'Project reopened');
            }}
            onArchive={async () => {
              await commit(archiveProjectMut(snapshot, currentProject.id), 'Project archived');
            }}
            onRestore={async () => {
              await commit(restoreProjectMut(snapshot, currentProject.id), 'Project restored');
            }}
          />
        )}

        {route.name === 'milestones' && currentProject && (
          <MilestonesScreen
            project={currentProject}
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
              await commit(completeMilestoneMut(snapshot, milestoneId), 'Milestone completed');
            }}
          />
        )}

        {route.name === 'create_milestone' && currentProject && (
          <MilestoneEditorScreen
            mode="create"
            orderIndex={0}
            totalCount={0}
            tasks={snapshot.tasks}
            onCancel={goBack}
            onSave={async (data) => {
              const res = createMilestoneMut(snapshot, {
                project_id: currentProject.id,
                ...data,
              });
              const ok = await commit(res.snapshot, 'Saved');
              if (ok) goBack();
            }}
          />
        )}

        {route.name === 'edit_milestone' && currentProject && (() => {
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
              onSave={async (data) => {
                const next = updateMilestoneMut(snapshot, target.id, data);
                const ok = await commit(next, 'Saved');
                if (ok) goBack();
              }}
              onReorder={async (dir) => {
                const next = reorderMilestoneMut(snapshot, target.id, dir);
                await commit(next, 'Saved');
              }}
              onComplete={async () => {
                await commit(completeMilestoneMut(snapshot, target.id), 'Milestone completed');
              }}
              onReopen={async () => {
                await commit(reopenMilestoneMut(snapshot, target.id), 'Milestone reopened');
              }}
              onDelete={async () => {
                const ok = await commit(deleteMilestoneMut(snapshot, target.id), 'Milestone removed');
                if (ok) goBack();
              }}
            />
          );
        })()}

        {route.name === 'tasks' && currentProject && (
          <TasksScreen
            project={currentProject}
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

        {route.name === 'create_task' && currentProject && (
          <TaskEditorScreen
            mode="create"
            initialProjectId={currentProject.id}
            initialMilestoneId={route.milestoneId}
            projects={snapshot.projects}
            milestones={snapshot.milestones}
            isCurrentNextAction={false}
            onCancel={goBack}
            onSave={async (data) => {
              const res = createTaskMut(snapshot, data);
              const msg =
                res.returnedMilestoneNames.length > 0
                  ? `Saved · ${res.returnedMilestoneNames[0]} returned to In progress`
                  : 'Saved';
              const ok = await commit(res.snapshot, msg);
              if (ok) goBack();
            }}
          />
        )}

        {route.name === 'edit_task' && currentProject && (() => {
          const target =
            snapshot.tasks.find((t) => t.id === route.taskId && t.deleted_at === null) ?? null;
          if (!target) return null;
          const proj = snapshot.projects.find((p) => p.id === target.project_id) ?? currentProject;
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
              onSave={async (data) => {
                const res = updateTaskMut(snapshot, target.id, data);
                const msg =
                  res.returnedMilestoneNames.length > 0
                    ? `Saved · ${res.returnedMilestoneNames[0]} returned to In progress`
                    : res.nextActionClearedProjectIds.length > 0
                      ? 'Saved · pick a new next action'
                      : 'Saved';
                const ok = await commit(res.snapshot, msg);
                if (ok) goBack();
              }}
              onReorder={async (dir) => {
                const next = reorderTaskMut(snapshot, target.id, dir);
                await commit(next, 'Saved');
              }}
              onDelete={async () => {
                const res = deleteTaskMut(snapshot, target.id);
                const ok = await commit(res.snapshot, 'Task deleted');
                if (ok) goBack();
              }}
            />
          );
        })()}

        {route.name === 'capture' && (
          <QuickCaptureScreen
            projects={snapshot.projects}
            onClose={goBack}
            onSaveToInbox={async (input) => {
              const res = createInboxItemMut(snapshot, input);
              await commit(res.snapshot, 'Saved to Inbox');
            }}
            onSaveDirectTask={async ({ project_id, title }) => {
              const res = createTaskMut(snapshot, { project_id, title });
              await commit(res.snapshot, 'Added to project tasks');
            }}
          />
        )}

        {route.name === 'inbox' && (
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
              const res = convertInboxToTaskMut(snapshot, itemId, opts);
              await commit(res.snapshot, res.alreadyConverted ? 'Already converted' : 'Converted to task');
            }}
            onConvertToProject={async (itemId, opts) => {
              const res = convertInboxToProjectMut(snapshot, itemId, opts);
              await commit(
                res.snapshot,
                res.alreadyConverted ? 'Already converted' : 'Created Planned project'
              );
            }}
            onUpdateReminder={async (itemId, remindAt, enabled) => {
              const next = updateInboxReminderMut(snapshot, itemId, remindAt, enabled);
              await commit(next, 'Saved');
            }}
            onArchiveItem={async (itemId) => {
              await commit(archiveInboxItemMut(snapshot, itemId), 'Archived');
            }}
            onDeleteItem={async (itemId) => {
              await commit(deleteInboxItemMut(snapshot, itemId), 'Deleted');
            }}
          />
        )}

        {route.name === 'settings' && (
          <SettingsScreen
            weeklyTarget={weeklyTarget}
            overdueReminderCount={overdueReminderCount}
            onBack={goBack}
            onChangeWeeklyTarget={async (target) => {
              await commit(setPreferenceMut(snapshot, 'weekly_task_target', String(target)), 'Saved');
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
          className={`pointer-events-none fixed bottom-24 left-1/2 z-50 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full bg-[#F2F1EE] px-5 py-2.5 text-center text-xs font-bold leading-snug text-[#111111] shadow-xl lg:bottom-7 lg:left-auto lg:right-8 lg:translate-x-0 ${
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
          if (!roleSwitchRequest) return;
          const next =
            roleSwitchRequest.desiredRole === AttentionRole.Main
              ? setMainProjectMut(snapshot, roleSwitchRequest.targetProject.id, opts)
              : setSecondaryProjectMut(snapshot, roleSwitchRequest.targetProject.id, opts);
          await commit(next, 'Saved');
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
              const next = completeProjectMut(snapshot, proj.id, resolutions);
              await commit(next, 'Project completed');
            }}
          />
        );
      })()}
    </div>
  );
}
