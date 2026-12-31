import { useCallback, useMemo, useRef, useState } from 'react';
import {
  AttentionRole,
  InboxProcessingStatus,
  type OpenTaskResolution,
  type PreviousMainOutcome,
  type TrakrSnapshot,
} from './domain/types';
import { getDeletedItemsSummary } from './domain/history';
import { downloadJsonFile, formatRawCorruptExport } from './data/storage';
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
  getLastBackupExportedAt,
  getWeeklyTarget,
  importProjectFromMarkdownMut,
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
import { DesktopSidebar } from './components/layout/DesktopSidebar';
import { RoleSwitchModal, type RoleSwitchRequest } from './components/ui/RoleSwitchModal';
import { CompleteProjectModal } from './components/ui/CompleteProjectModal';
import { MobileNavPill } from './components/ui/MobileNavPill';
import { ConfirmModal } from './components/ui/ConfirmModal';
import { LegacyRecoveryModal } from './components/ui/LegacyRecoveryModal';
import { TrashModal } from './components/ui/TrashModal';
import { FirstSignInSyncModal } from './components/ui/CloudSyncModal';
import { useAuth } from './firebase/AuthContext';
import { useCloudSync } from './firebase/useCloudSync';
import { useToast } from './hooks/useToast';
import { useHashNavigation } from './hooks/useHashNavigation';
import { useTrakrStore } from './hooks/useTrakrStore';
import { useTrakrActions } from './hooks/useTrakrActions';

export default function App() {
  const [trashOpen, setTrashOpen] = useState(false);
  const [roleSwitchRequest, setRoleSwitchRequest] = useState<RoleSwitchRequest | null>(null);
  const [completeProjectId, setCompleteProjectId] = useState<string | null>(null);
  const lastCompleteProjectIdRef = useRef<string | null>(null);
  if (completeProjectId) lastCompleteProjectIdRef.current = completeProjectId;
  const [highlightedReminderId, setHighlightedReminderId] = useState<string | null>(null);

  const notifyLocalCommitRef = useRef<((next: TrakrSnapshot) => void) | null>(null);

  const { user, authReady, authBusy, authError, signInWithGoogle, signOutAccount } = useAuth();
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const { toast, toastClosing, showToast } = useToast();
  const nav = useHashNavigation();
  const { setRootRoute, applyInitialStack, setIsFormDirty, navigate, replaceTop, goBack } = nav;

  const handleInitialRoute = useCallback(
    (initialStack: Parameters<typeof applyInitialStack>[0], reminderParam: string | null) => {
      if (reminderParam) setHighlightedReminderId(reminderParam);
      applyInitialStack(initialStack);
    },
    [applyInitialStack]
  );

  const handleResetToHome = useCallback(() => {
    setRootRoute({ name: 'home' });
  }, [setRootRoute]);

  const store = useTrakrStore({
    isFormDirtyRef: nav.isFormDirtyRef,
    notifyLocalCommitRef,
    showToast,
    onInitialRoute: handleInitialRoute,
    onResetToHome: handleResetToHome,
  });

  const { snapshot, commitMut, commitMutWithResult } = store;

  const cloudSync = useCloudSync({
    user,
    authReady,
    localReady: !store.loading && !store.loadError,
    isOnline,
    getLatestSnapshot: store.getLatestSnapshot,
    applyRemoteSnapshot: store.applyRemoteSnapshot,
    onDownloadSafetyBackup: store.downloadSafetyBackup,
    onClearLocalData: store.handleClearLocalData,
    onSignOutAuth: signOutAccount,
    showToast,
  });

  notifyLocalCommitRef.current = cloudSync.notifyLocalCommit;

  const actions = useTrakrActions(commitMut, commitMutWithResult, setRootRoute);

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

  const { route } = nav;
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
            (m) =>
              m.id === route.milestoneId &&
              m.project_id === route.projectId &&
              m.deleted_at === null
          )
        ? 'milestone'
        : route.name === 'edit_task' &&
            !snapshot.tasks.some(
              (t) => t.id === route.taskId && t.project_id === route.projectId && t.deleted_at === null
            )
          ? 'task'
          : null;

  if (store.loading) {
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

  if (store.loadError) {
    return (
      <main className="neon-app-canvas flex min-h-screen flex-col items-center justify-center p-6 text-center text-[#F5F4F1]">
        <div className="neon-glow-orange max-w-md rounded-[28px] p-6 sm:p-7">
          <h1 className="font-display text-2xl">Storage unavailable</h1>
          <p className="mt-2 text-sm text-[#A5A3AA]">{store.loadError}</p>
          {store.loadErrorRaw?.hasRaw && (
            <p className="mt-2 text-xs text-[#D5A76C]">
              Your stored data has not been overwritten or deleted. Export the raw record below for
              recovery before making any changes.
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {store.loadErrorRaw?.hasRaw && (
              <button
                type="button"
                onClick={() => {
                  const dateStamp = new Date().toISOString().slice(0, 10);
                  downloadJsonFile(
                    `trakr-corrupt-recovery-${dateStamp}.json`,
                    formatRawCorruptExport(store.loadErrorRaw!.raw)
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
          onCreateFirst={() => void actions.markOnboardingSeen({ name: 'create_project' })}
          onSkip={() => void actions.markOnboardingSeen({ name: 'home' })}
        />
        <LegacyRecoveryModal
          open={Boolean(store.legacyRecovery)}
          entry={store.legacyRecovery?.entry ?? null}
          comparison={store.legacyRecovery?.comparison ?? 'use_primary'}
          primarySnapshot={snapshot}
          primaryUpdatedAt={store.legacyRecovery?.primaryUpdatedAt ?? 0}
          busy={store.legacyRecovery?.busy ?? false}
          error={store.legacyRecovery?.error ?? null}
          onRecover={() => void store.handleRecoverLegacy()}
          onKeepCurrent={store.dismissLegacyRecovery}
          onDownloadRaw={store.handleDownloadLegacyRaw}
        />
      </div>
    );
  }

  return (
    <div className="neon-app-canvas min-h-screen text-[#F5F4F1] lg:flex">
      <DesktopSidebar
        routeName={route.name}
        unprocessedInboxCount={unprocessedInboxCount}
        isSignedIn={Boolean(user)}
        syncStatus={cloudSync.syncStatus}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        onSetRootRoute={setRootRoute}
        onNavigate={navigate}
        onInstall={() => void install()}
      />

      <main className="min-w-0 flex-1 overflow-x-clip">
        {store.saveError && (
          <div className="mx-auto mt-4 max-w-2xl px-5 sm:px-8 lg:max-w-4xl lg:px-10">
            <div
              role="alert"
              className="motion-fade-up flex items-center justify-between gap-3 rounded-[18px] border border-[#E07670]/40 bg-[#E07670]/16 px-4 py-3 text-sm text-[#F5F4F1]"
            >
              <span>Not saved yet: {store.saveError.message}</span>
              <button
                type="button"
                onClick={() => void store.saveError?.retry()}
                className="min-h-[38px] shrink-0 rounded-full bg-[#F5F4F1] px-4 text-xs font-bold text-[#111114]"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {store.externalSyncNotice && (
          <div className="mx-auto mt-4 max-w-2xl px-5 sm:px-8 lg:max-w-4xl lg:px-10">
            <div
              role="status"
              className="neon-glow-cyan motion-fade-up flex items-center justify-between gap-3 rounded-[18px] px-4 py-3 text-sm text-[#F5F4F1]"
            >
              <span>{store.externalSyncNotice}</span>
              <button
                type="button"
                onClick={() => void store.reloadFromIndexedDb()}
                className="min-h-[38px] shrink-0 rounded-full bg-[#42C5EB] px-4 text-xs font-bold text-[#111114]"
              >
                Reload
              </button>
            </div>
          </div>
        )}

        {!isOnline && (
          <div className="motion-fade-up mx-auto mt-3 max-w-2xl px-5 sm:px-8 lg:max-w-4xl lg:px-10">
            <p className="neon-surface rounded-[14px] px-4 py-2 text-xs font-medium text-[#D5A76C]">
              Offline — all Trakr features continue saving locally.
            </p>
          </div>
        )}

        <div key={nav.routeKey} className={`screen-stage screen-enter-${nav.routeTransition}`}>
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
              onToggleTaskDone={actions.handleToggleTaskDone}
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

          {!missingRouteEntity &&
            route.name === 'edit_milestone' &&
            currentProject &&
            (() => {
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
              onToggleTaskDone={actions.handleToggleTaskDone}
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

          {!missingRouteEntity &&
            route.name === 'edit_task' &&
            currentProject &&
            (() => {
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
                      return {
                        snapshot: res.snapshot,
                        message: actions.formatTaskSaveMessage(res),
                      };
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
              onSaveToInbox={async (input) =>
                commitMut(
                  (latest) => createInboxItemMut(latest, input).snapshot,
                  'Saved to Inbox'
                )
              }
              onSaveDirectTask={async ({ project_id, title }) =>
                commitMut(
                  (latest) => createTaskMut(latest, { project_id, title }).snapshot,
                  'Added to project tasks'
                )
              }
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
              onOpenTask={(projectId, taskId) =>
                navigate({ name: 'edit_task', projectId, taskId })
              }
              onConvertToTask={async (itemId, opts) =>
                commitMut((latest) => {
                  const res = convertInboxToTaskMut(latest, itemId, opts);
                  return {
                    snapshot: res.snapshot,
                    message: res.alreadyConverted ? 'Already converted' : 'Converted to task',
                  };
                })
              }
              onConvertToProject={async (itemId, opts) =>
                commitMut((latest) => {
                  const res = convertInboxToProjectMut(latest, itemId, opts);
                  return {
                    snapshot: res.snapshot,
                    message: res.alreadyConverted
                      ? 'Already converted'
                      : 'Created Planned project',
                  };
                })
              }
              onUpdateReminder={async (itemId, remindAt) =>
                commitMut(
                  (latest) => updateInboxReminderMut(latest, itemId, remindAt),
                  'Saved'
                )
              }
              onArchiveItem={async (itemId) =>
                commitMut((latest) => archiveInboxItemMut(latest, itemId), 'Archived')
              }
              onDeleteItem={async (itemId) =>
                commitMut((latest) => deleteInboxItemMut(latest, itemId), 'Deleted')
              }
            />
          )}

          {!missingRouteEntity && route.name === 'settings' && (
            <SettingsScreen
              weeklyTarget={weeklyTarget}
              lastBackupExportedAt={lastBackupExportedAt}
              storagePersisted={store.storagePersisted}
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
              onChangeWeeklyTarget={async (target) =>
                commitMut(
                  (latest) => setPreferenceMut(latest, 'weekly_task_target', String(target)),
                  'Saved'
                )
              }
              onExportBackup={store.handleExportBackup}
              onRestoreBackup={store.handleRestoreBackup}
            />
          )}
        </div>
      </main>

      {showPrimaryNav && (
        <MobileNavPill
          activeRoute={route.name as 'home' | 'projects' | 'inbox'}
          onGoHome={() => setRootRoute({ name: 'home' })}
          onGoProjects={() => setRootRoute({ name: 'projects' })}
          onOpenCapture={() => navigate({ name: 'capture' })}
        />
      )}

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
            onConfirm={async (resolutions: Record<string, OpenTaskResolution>) =>
              commitMut(
                (latest) => completeProjectMut(latest, proj.id, resolutions),
                'Project completed'
              )
            }
          />
        );
      })()}

      <ConfirmModal
        open={Boolean(nav.pendingNavDiscard)}
        title="Discard unsaved changes?"
        message="You have unsaved edits on this screen. Leave without saving?"
        confirmLabel="Discard"
        destructive
        onCancel={nav.cancelDiscard}
        onConfirm={nav.confirmDiscard}
      />

      <FirstSignInSyncModal
        prompt={cloudSync.firstSignInPrompt}
        busy={cloudSync.choiceBusy}
        onChoose={(choice) => void cloudSync.resolveFirstSignInChoice(choice)}
        onCancel={() => void cloudSync.cancelFirstSignInPrompt()}
      />

      <LegacyRecoveryModal
        open={Boolean(store.legacyRecovery)}
        entry={store.legacyRecovery?.entry ?? null}
        comparison={store.legacyRecovery?.comparison ?? 'use_primary'}
        primarySnapshot={snapshot}
        primaryUpdatedAt={store.legacyRecovery?.primaryUpdatedAt ?? 0}
        busy={store.legacyRecovery?.busy ?? false}
        error={store.legacyRecovery?.error ?? null}
        onRecover={() => void store.handleRecoverLegacy()}
        onKeepCurrent={store.dismissLegacyRecovery}
        onDownloadRaw={store.handleDownloadLegacyRaw}
      />

      <TrashModal
        open={trashOpen}
        snapshot={snapshot}
        onClose={() => setTrashOpen(false)}
        onRestoreTask={actions.handleRestoreTask}
        onRestoreMilestone={actions.handleRestoreMilestone}
        onRestoreInboxItem={actions.handleRestoreInboxItem}
      />
    </div>
  );
}
