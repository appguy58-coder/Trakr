import React, { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { Cloud, Download, LogOut, Minus, Plus, RefreshCw } from 'lucide-react';
import {
  type BackupPayload,
  CURRENT_SCHEMA_VERSION,
  MAX_WEEKLY_TARGET,
  MIN_WEEKLY_TARGET,
} from '../../domain/types';
import { validateBackupJson } from '../../domain/backup';
import { usePWAInstall } from '../../utils/pwa';
import { formatDateTime } from '../../utils/format';
import { Modal } from '../ui/Modal';
import { SignOutModal } from '../ui/CloudSyncModal';
import type { SyncStatusKind } from '../ui/SyncStatusButton';

interface SettingsScreenProps {
  weeklyTarget: number;
  lastBackupExportedAt: number | null;
  storagePersisted: boolean | null;
  user: User | null;
  authBusy: boolean;
  authError: string | null;
  syncStatus: SyncStatusKind;
  syncError: string | null;
  lastSyncedAt: number | null;
  pendingUpload: boolean;
  deletedCount: number;
  onOpenTrash: () => void;
  onSignInGoogle: () => Promise<void>;
  onSignOutChoice: (mode: 'keep_local' | 'clear_local') => Promise<void>;
  onSyncNow: () => Promise<void>;
  onBack: () => void;
  onChangeWeeklyTarget: (target: number) => Promise<boolean>;
  onExportBackup: () => Promise<void>;
  onRestoreBackup: (payload: BackupPayload) => Promise<boolean>;
}

const SYNC_STATUS_LABEL: Record<SyncStatusKind, string> = {
  local_only: 'Local only',
  connecting: 'Connecting…',
  syncing: 'Syncing…',
  synced: 'Synced across devices',
  offline: 'Offline — changes queued locally',
  error: 'Sync paused — saved locally',
  needs_choice: 'Finish sync setup',
};

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  weeklyTarget,
  lastBackupExportedAt,
  storagePersisted,
  user,
  authBusy,
  authError,
  syncStatus,
  syncError,
  lastSyncedAt,
  pendingUpload,
  deletedCount,
  onOpenTrash,
  onSignInGoogle,
  onSignOutChoice,
  onSyncNow,
  onBack,
  onChangeWeeklyTarget,
  onExportBackup,
  onRestoreBackup,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [showExportWarning, setShowExportWarning] = useState(false);
  const [showSignOutModal, setShowSignOutModal] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<BackupPayload | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showVersion, setShowVersion] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoreError(null);
    try {
      const text = await file.text();
      const validation = validateBackupJson(text);
      if (!validation.ok) {
        setRestoreError(validation.error);
        return;
      }
      setPendingRestore(validation.payload);
    } catch {
      setRestoreError('Could not read the selected backup file.');
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-5 pb-24 pt-6 sm:px-8 lg:max-w-4xl lg:px-10 lg:pb-14 lg:pt-10">
      <header className="mb-5 flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl tracking-tight text-[#F5F4F1]">Settings</h1>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
        >
          Back
        </button>
      </header>

      <div className="space-y-4">
        {/* Account & Cross-Device Cloud Sync */}
        <section className="neon-glow-cyan rounded-[28px] p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-xl text-[#F5F4F1]">Account &amp; cloud sync</h2>
              <p className="mt-1 text-sm text-[#A5A3AA]">
                {user ? SYNC_STATUS_LABEL[syncStatus] : 'Optional Google sync across devices.'}
              </p>
            </div>
            <Cloud
              className={`mt-1 h-5 w-5 shrink-0 ${
                syncStatus === 'synced'
                  ? 'text-[#C1F000]'
                  : syncStatus === 'error' || syncStatus === 'needs_choice'
                    ? 'text-[#E07670]'
                    : syncStatus === 'offline'
                      ? 'text-[#D5A76C]'
                      : 'text-[#42C5EB]'
              }`}
              aria-hidden="true"
            />
          </div>

          {user ? (
            <div className="mt-4 space-y-4">
              <div className="flex items-center gap-3 rounded-[18px] border border-white/[0.06] bg-[#111114]/80 p-3.5">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#24242B] font-display text-sm text-[#F5F4F1]">
                    {(user.displayName || user.email || 'T').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#F5F4F1]">
                    {user.displayName || 'Trakr account'}
                  </p>
                  <p className="truncate text-xs text-[#A5A3AA]">{user.email}</p>
                </div>
              </div>

              <div className="space-y-1 text-xs text-[#A5A3AA] tabular-nums">
                <p>
                  Last synced: {lastSyncedAt ? formatDateTime(lastSyncedAt) : 'Not synced yet'}
                  {pendingUpload ? ' · Pending local edits' : ''}
                </p>
                {syncError && (
                  <p role="alert" className="text-[#E07670]">
                    {syncError}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={syncStatus === 'syncing' || syncStatus === 'connecting'}
                  onClick={() => void onSyncNow()}
                  className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C] disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-4 w-4 text-[#42C5EB] ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                  />
                  <span>{syncStatus === 'syncing' ? 'Syncing…' : 'Sync now'}</span>
                </button>
                <button
                  type="button"
                  disabled={authBusy || signingOut}
                  onClick={() => setShowSignOutModal(true)}
                  className="flex min-h-[46px] items-center justify-center gap-2 rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C] disabled:opacity-50"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void onSignInGoogle()}
                className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full bg-[#F5F4F1] px-6 text-sm font-bold text-[#111114] transition-opacity hover:opacity-92 disabled:opacity-50"
              >
                <Cloud className="h-4 w-4" />
                <span>{authBusy ? 'Signing in…' : 'Sign in with Google'}</span>
              </button>
              {authError && (
                <p role="alert" className="text-xs text-[#E07670]">
                  {authError}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Your Data — vibrant Orange Neon block */}
        <section className="neon-main-gradient rounded-[30px] p-5 text-[#111114] sm:p-6">
          <h2 className="font-display text-2xl text-[#111114]">Your data</h2>
          <p className="mt-1 text-sm font-semibold text-[#111114]/80">
            {user
              ? "Saved locally and synced. Backups aren't encrypted."
              : "Saved on this device. Backups aren't encrypted."}
          </p>
          <p className="mt-2 text-xs font-bold text-[#111114]/75 tabular-nums">
            Last backup: {lastBackupExportedAt ? formatDateTime(lastBackupExportedAt) : 'Never'}
            {storagePersisted === false ? ' · Export regularly' : ''}
          </p>

          <div className="mt-5 space-y-3">
            <button
              type="button"
              onClick={() => setShowExportWarning(true)}
              className="min-h-[52px] w-full rounded-full bg-[#111114] px-6 text-sm font-bold text-[#F5F4F1] transition-opacity hover:opacity-92"
            >
              Export backup
            </button>
            <button
              type="button"
              onClick={() => {
                setRestoreError(null);
                fileInputRef.current?.click();
              }}
              className="min-h-[52px] w-full rounded-full bg-[#111114]/88 px-6 text-sm font-bold text-[#F5F4F1] transition-opacity hover:opacity-92"
            >
              Restore backup
            </button>
            <button
              type="button"
              onClick={onOpenTrash}
              className="min-h-[48px] w-full rounded-full bg-[#FDE1D5]/80 px-6 text-sm font-bold text-[#111114] transition-colors hover:bg-[#FDE1D5]"
            >
              Recently deleted{deletedCount > 0 ? ` (${deletedCount})` : ''}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              aria-label="Choose backup JSON file"
              className="hidden"
              onChange={handleFileChange}
            />
          </div>

          {restoreError && (
            <p
              role="alert"
              className="mt-4 rounded-[16px] bg-[#111114] px-4 py-3 text-xs font-medium text-[#E07670]"
            >
              Restore blocked: {restoreError} Your current data was not changed.
            </p>
          )}
        </section>

        {/* Weekly Target */}
        <section className="neon-surface rounded-[28px] p-5 sm:p-6">
          <h2 className="font-display text-xl text-[#F5F4F1]">Weekly target</h2>
          <div className="my-4 flex items-center justify-between gap-4">
            <button
              type="button"
              aria-label="Decrease weekly target"
              disabled={weeklyTarget <= MIN_WEEKLY_TARGET}
              onClick={() => void onChangeWeeklyTarget(weeklyTarget - 1)}
              className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.08] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C] disabled:opacity-35"
            >
              <Minus className="h-5 w-5" />
            </button>
            <span
              data-testid="weekly-target-value"
              className="font-display text-4xl text-[#42C5EB] tabular-nums"
            >
              {weeklyTarget}
            </span>
            <button
              type="button"
              aria-label="Increase weekly target"
              disabled={weeklyTarget >= MAX_WEEKLY_TARGET}
              onClick={() => void onChangeWeeklyTarget(weeklyTarget + 1)}
              className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.08] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C] disabled:opacity-35"
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>
          <p className="text-center text-xs font-medium text-[#A5A3AA] tabular-nums">
            Per week · Mon–Sun · {MIN_WEEKLY_TARGET}–{MAX_WEEKLY_TARGET}
          </p>
        </section>

        {/* Install PWA card (suppressed when already running in standalone mode) */}
        {!isInstalled && (isInstallable || isIOS) && (
          <section className="neon-glow-violet rounded-[28px] p-5 sm:p-6">
            <h2 className="font-display text-xl text-[#F5F4F1]">Install app</h2>
            <p className="mt-1 text-sm text-[#A5A3AA]">
              Add to your home screen for offline use.
            </p>
            <button
              type="button"
              onClick={() => (isInstallable ? void install() : setShowIOSGuide(true))}
              className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#F5F4F1] px-6 text-sm font-bold text-[#111114]"
            >
              <Download className="h-4 w-4" />
              {isInstallable ? 'Install Trakr' : 'How to install on iOS'}
            </button>
          </section>
        )}

        {/* Appearance note */}
        <section className="neon-surface rounded-[28px] p-5 sm:p-6">
          <h2 className="font-display text-xl text-[#F5F4F1]">Appearance</h2>
          <div className="mt-2.5 flex items-center gap-2">
            <span className="h-3.5 w-3.5 rounded-full bg-[#FF4B1F]" aria-hidden="true" />
            <span className="h-3.5 w-3.5 rounded-full bg-[#42C5EB]" aria-hidden="true" />
            <span className="h-3.5 w-3.5 rounded-full bg-[#C1F000]" aria-hidden="true" />
            <span className="h-3.5 w-3.5 rounded-full bg-[#8957F5]" aria-hidden="true" />
            <p className="ml-1 text-sm text-[#A5A3AA]">
              Dark Neon · 1 Main, 2 Secondary
            </p>
          </div>
        </section>

        {/* About */}
        <section className="neon-surface rounded-[28px] p-5 sm:p-6">
          <h2 className="font-display text-xl text-[#F5F4F1]">About</h2>
          <div className="mt-4 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-semibold text-[#F5F4F1]">Privacy</p>
                <p className="text-xs font-medium text-[#A5A3AA]">
                  {user ? 'Synced to account' : 'Local only'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPrivacy(true)}
                className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
              >
                View
              </button>
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-semibold text-[#F5F4F1]">Version</p>
                <p className="text-xs font-medium text-[#A5A3AA] tabular-nums">
                  1.0 · Schema v{CURRENT_SCHEMA_VERSION}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowVersion(true)}
                className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
              >
                Details
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Export Warning Modal */}
      <Modal
        open={showExportWarning}
        title="Export unencrypted backup"
        onClose={() => setShowExportWarning(false)}
      >
        <div className="space-y-4 text-sm text-[#D8D7DC]">
          <p>
            This JSON backup file contains all of your projects, milestones, tasks, notes, Inbox
            items, and history—including archived and soft-deleted records.
          </p>
          <p className="text-[#D5A76C]">
            The file is unencrypted. Store it somewhere private and safe.
          </p>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowExportWarning(false)}
              className="min-h-[48px] flex-1 rounded-full border border-white/[0.08] bg-[#24242B] font-semibold text-[#F5F4F1]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setShowExportWarning(false);
                void onExportBackup();
              }}
              className="min-h-[48px] flex-1 rounded-full bg-[#FF4B1F] font-bold text-[#111114]"
            >
              Download backup
            </button>
          </div>
        </div>
      </Modal>

      {/* Restore Confirmation Modal */}
      <Modal
        open={Boolean(pendingRestore)}
        title="Restore backup?"
        onClose={() => setPendingRestore(null)}
      >
        {pendingRestore && (
          <div className="space-y-4 text-sm text-[#D8D7DC]">
            <p>
              This backup passed integrity, schema, and reference checks. Restoring will{' '}
              <strong className="text-[#F5F4F1]">replace all current local data</strong> in one
              atomic step. Trakr will first download a safety backup of your current data.
            </p>
            <div className="space-y-1.5 rounded-[18px] border border-white/[0.06] bg-[#111114] p-4 tabular-nums">
              <p>Exported: {formatDateTime(pendingRestore.exported_at)}</p>
              <p>Projects: {pendingRestore.tables.projects.length}</p>
              <p>Milestones: {pendingRestore.tables.milestones.length}</p>
              <p>Tasks: {pendingRestore.tables.tasks.length}</p>
              <p>Inbox items: {pendingRestore.tables.inbox_items.length}</p>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="min-h-[48px] flex-1 rounded-full border border-white/[0.08] bg-[#24242B] font-semibold text-[#F5F4F1]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={async () => {
                  setRestoring(true);
                  try {
                    const ok = await onRestoreBackup(pendingRestore);
                    if (ok) {
                      setPendingRestore(null);
                    } else {
                      setRestoreError('Restore could not be saved locally. Your previous data is unchanged.');
                      setPendingRestore(null);
                    }
                  } catch (err) {
                    setRestoreError(
                      err instanceof Error ? err.message : 'Restore failed safely.'
                    );
                    setPendingRestore(null);
                  } finally {
                    setRestoring(false);
                  }
                }}
                className="min-h-[48px] flex-1 rounded-full bg-[#FF4B1F] font-bold text-[#111114] disabled:opacity-50"
              >
                {restoring ? 'Restoring…' : 'Replace & restore'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={showIOSGuide} title="Install on iPhone / iPad" onClose={() => setShowIOSGuide(false)}>
        <div className="space-y-3 text-sm text-[#D8D7DC]">
          <p>1. Tap the <strong>Share</strong> button in Safari.</p>
          <p>2. Scroll down and tap <strong>Add to Home Screen</strong>.</p>
          <p>3. Tap <strong>Add</strong> to launch Trakr offline in standalone mode.</p>
        </div>
      </Modal>

      <Modal open={showPrivacy} title="Privacy" onClose={() => setShowPrivacy(false)}>
        <div className="space-y-3 text-sm leading-relaxed text-[#D8D7DC]">
          <p>
            Trakr stores everything locally in your browser’s IndexedDB storage first. Cloud sync is
            optional and requires signing in with a verified Google account.
          </p>
          <p>
            When signed in, your records are isolated strictly to your own account. There is no
            public sharing, telemetry, or third-party tracking. You stay in full control through
            manual JSON export and restore.
          </p>
        </div>
      </Modal>

      <SignOutModal
        open={showSignOutModal}
        email={user?.email ?? null}
        busy={signingOut}
        onCancel={() => setShowSignOutModal(false)}
        onKeepLocal={async () => {
          setSigningOut(true);
          try {
            await onSignOutChoice('keep_local');
            setShowSignOutModal(false);
          } finally {
            setSigningOut(false);
          }
        }}
        onClearLocal={async () => {
          setSigningOut(true);
          try {
            await onSignOutChoice('clear_local');
            setShowSignOutModal(false);
          } finally {
            setSigningOut(false);
          }
        }}
      />

      <Modal open={showVersion} title="About Trakr" onClose={() => setShowVersion(false)}>
        <div className="space-y-3 text-sm leading-relaxed text-[#D8D7DC]">
          <p className="font-display text-lg text-[#F5F4F1]">Make room for ambition. Protect attention.</p>
          <p>Trakr Progressive Web App — Version 1.0 (Schema v{CURRENT_SCHEMA_VERSION}).</p>
          <p className="text-[#A5A3AA]">
            A quieter way to manage multiple projects with one Main focus and up to two Secondary
            projects. Reminder times are saved locally for the future Android app; overdue reminders
            stay visible inside Inbox.
          </p>
        </div>
      </Modal>
    </div>
  );
};
