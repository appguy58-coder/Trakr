import React, { useRef, useState } from 'react';
import { Download, Minus, Plus } from 'lucide-react';
import {
  type BackupPayload,
  MAX_WEEKLY_TARGET,
  MIN_WEEKLY_TARGET,
} from '../../domain/types';
import { validateBackupJson } from '../../domain/backup';
import {
  getNotificationPermissionState,
  requestNotificationPermission,
  usePWAInstall,
} from '../../utils/pwa';
import { formatDateTime } from '../../utils/format';
import { Modal } from '../ui/Modal';

interface SettingsScreenProps {
  weeklyTarget: number;
  overdueReminderCount: number;
  onBack: () => void;
  onChangeWeeklyTarget: (target: number) => Promise<void>;
  onExportBackup: () => void;
  onRestoreBackup: (payload: BackupPayload) => Promise<void>;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  weeklyTarget,
  overdueReminderCount,
  onBack,
  onChangeWeeklyTarget,
  onExportBackup,
  onRestoreBackup,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [showExportWarning, setShowExportWarning] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<BackupPayload | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  const [permState, setPermState] = useState(() => getNotificationPermissionState());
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

  const permLabel =
    permState === 'granted'
      ? 'Allowed'
      : permState === 'denied'
        ? "Blocked in browser — re-enable in your browser's site settings"
        : permState === 'unsupported'
          ? 'Unavailable in this browser'
          : 'Not requested yet';

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-20 pt-5 sm:px-6 lg:max-w-4xl lg:px-8 lg:pb-12 lg:pt-8">
      <header className="mb-5 flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl tracking-tight text-[#F2F1EE]">Settings</h1>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
        >
          Back
        </button>
      </header>

      <div className="space-y-4">
        {/* Your Data (Solid Orange Block matching Settings mockup) */}
        <section className="rounded-[28px] bg-[#FA4A21] p-6 text-[#111111]">
          <h2 className="font-display text-2xl text-[#111111]">Your data</h2>
          <p className="mt-1.5 text-sm font-medium text-[#111111]">
            Stored locally on this device. Backup files are not encrypted.
          </p>

          <div className="mt-5 space-y-3">
            <button
              type="button"
              onClick={() => setShowExportWarning(true)}
              className="min-h-[52px] w-full rounded-full bg-[#111111] px-6 text-sm font-bold text-[#F2F1EE] hover:opacity-90"
            >
              Export backup
            </button>
            <button
              type="button"
              onClick={() => {
                setRestoreError(null);
                fileInputRef.current?.click();
              }}
              className="min-h-[52px] w-full rounded-full bg-[#111111] px-6 text-sm font-bold text-[#F2F1EE] hover:opacity-90"
            >
              Restore backup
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
              className="mt-4 rounded-[16px] bg-[#111111] px-4 py-3 text-xs font-medium text-[#CE7772]"
            >
              Restore blocked: {restoreError} Your current data was not changed.
            </p>
          )}
        </section>

        {/* Weekly Target */}
        <section className="rounded-[28px] bg-[#1D1D21] p-6">
          <h2 className="font-display text-xl text-[#F2F1EE]">Weekly target</h2>
          <div className="my-4 flex items-center justify-between gap-4">
            <button
              type="button"
              aria-label="Decrease weekly target"
              disabled={weeklyTarget <= MIN_WEEKLY_TARGET}
              onClick={() => onChangeWeeklyTarget(weeklyTarget - 1)}
              className="flex h-12 w-12 items-center justify-center rounded-full bg-[#2A2A30] text-[#F2F1EE] disabled:opacity-35 hover:bg-[#36363E]"
            >
              <Minus className="h-5 w-5" />
            </button>
            <span
              data-testid="weekly-target-value"
              className="font-display text-4xl text-[#F2F1EE] tabular-nums"
            >
              {weeklyTarget}
            </span>
            <button
              type="button"
              aria-label="Increase weekly target"
              disabled={weeklyTarget >= MAX_WEEKLY_TARGET}
              onClick={() => onChangeWeeklyTarget(weeklyTarget + 1)}
              className="flex h-12 w-12 items-center justify-center rounded-full bg-[#2A2A30] text-[#F2F1EE] disabled:opacity-35 hover:bg-[#36363E]"
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>
          <p className="text-sm text-[#9A9AA2]">
            Tasks per week, counted from Monday ({MIN_WEEKLY_TARGET}–{MAX_WEEKLY_TARGET})
          </p>
        </section>

        {/* Notifications */}
        <section className="rounded-[28px] bg-[#1D1D21] p-6">
          <h2 className="font-display text-xl text-[#F2F1EE]">Notifications</h2>
          <div className="mt-3 flex items-center justify-between gap-4">
            <div>
              <p className="font-semibold text-[#F2F1EE]">Reminders</p>
              <p className="text-sm text-[#9A9AA2]">
                {permLabel}
                {overdueReminderCount > 0 ? ` · ${overdueReminderCount} overdue in Inbox` : ''}
              </p>
            </div>
            {permState === 'supported-default' && (
              <button
                type="button"
                onClick={async () => {
                  const next = await requestNotificationPermission();
                  setPermState(next);
                }}
                className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
              >
                Enable
              </button>
            )}
          </div>
        </section>

        {/* Install PWA card (suppressed when already running in standalone mode) */}
        {!isInstalled && (isInstallable || isIOS) && (
          <section className="rounded-[28px] bg-[#1D1D21] p-6">
            <h2 className="font-display text-xl text-[#F2F1EE]">Install app</h2>
            <p className="mt-1 text-sm text-[#9A9AA2]">
              Add Trakr to your home screen for full offline access.
            </p>
            <button
              type="button"
              onClick={() => (isInstallable ? void install() : setShowIOSGuide(true))}
              className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#F2F1EE] px-6 text-sm font-bold text-[#111111]"
            >
              <Download className="h-4 w-4" />
              {isInstallable ? 'Install Trakr' : 'How to install on iOS'}
            </button>
          </section>
        )}

        {/* Appearance note (honest — no nonfunctional toggles per 06 Constitution) */}
        <section className="rounded-[28px] bg-[#1D1D21] p-6">
          <h2 className="font-display text-xl text-[#F2F1EE]">Appearance</h2>
          <p className="mt-2 text-sm text-[#9A9AA2]">
            Dark theme with Orange accent is fixed for this release. Attention limits are fixed at
            one Main and up to two Secondary projects.
          </p>
        </section>

        {/* About */}
        <section className="rounded-[28px] bg-[#1D1D21] p-6">
          <h2 className="font-display text-xl text-[#F2F1EE]">About</h2>
          <div className="mt-4 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-semibold text-[#F2F1EE]">Privacy</p>
                <p className="text-sm text-[#9A9AA2]">No account, no sync</p>
              </div>
              <button
                type="button"
                onClick={() => setShowPrivacy(true)}
                className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
              >
                View
              </button>
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-semibold text-[#F2F1EE]">Version</p>
                <p className="text-sm text-[#9A9AA2] tabular-nums">1.0 (MVP 1 PWA)</p>
              </div>
              <button
                type="button"
                onClick={() => setShowVersion(true)}
                className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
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
        <div className="space-y-4 text-sm text-[#D6D6DB]">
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
              className="min-h-[48px] flex-1 rounded-full bg-[#2A2A30] font-semibold text-[#F2F1EE]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setShowExportWarning(false);
                onExportBackup();
              }}
              className="min-h-[48px] flex-1 rounded-full bg-[#FA4A21] font-bold text-[#111111]"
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
          <div className="space-y-4 text-sm text-[#D6D6DB]">
            <p>
              This backup passed integrity and version checks. Restoring will{' '}
              <strong className="text-[#F2F1EE]">replace all current local data</strong> in one
              atomic step:
            </p>
            <div className="space-y-1.5 rounded-[18px] bg-[#121214] p-4 tabular-nums">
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
                className="min-h-[48px] flex-1 rounded-full bg-[#2A2A30] font-semibold text-[#F2F1EE]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={async () => {
                  setRestoring(true);
                  try {
                    await onRestoreBackup(pendingRestore);
                    setPendingRestore(null);
                  } catch (err) {
                    setRestoreError(
                      err instanceof Error ? err.message : 'Restore failed safely.'
                    );
                    setPendingRestore(null);
                  } finally {
                    setRestoring(false);
                  }
                }}
                className="min-h-[48px] flex-1 rounded-full bg-[#FA4A21] font-bold text-[#111111] disabled:opacity-50"
              >
                {restoring ? 'Restoring…' : 'Replace & restore'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={showIOSGuide} title="Install on iPhone / iPad" onClose={() => setShowIOSGuide(false)}>
        <div className="space-y-3 text-sm text-[#D6D6DB]">
          <p>1. Tap the <strong>Share</strong> button in Safari.</p>
          <p>2. Scroll down and tap <strong>Add to Home Screen</strong>.</p>
          <p>3. Tap <strong>Add</strong> to launch Trakr offline in standalone mode.</p>
        </div>
      </Modal>

      <Modal open={showPrivacy} title="Privacy" onClose={() => setShowPrivacy(false)}>
        <div className="space-y-3 text-sm leading-relaxed text-[#D6D6DB]">
          <p>
            Trakr stores everything locally in your browser’s IndexedDB storage. There is no user
            account, no telemetry, and no cloud sync in MVP 1.
          </p>
          <p>
            You stay in full control of your data through manual JSON export and restore.
          </p>
        </div>
      </Modal>

      <Modal open={showVersion} title="About Trakr" onClose={() => setShowVersion(false)}>
        <div className="space-y-3 text-sm leading-relaxed text-[#D6D6DB]">
          <p className="font-display text-lg text-[#F2F1EE]">Make room for ambition. Protect attention.</p>
          <p>Trakr MVP 1 Progressive Web App — Version 1.0 (Schema v1).</p>
          <p className="text-[#9A9AA2]">
            A quieter way to manage multiple projects with one Main focus and up to two Secondary
            projects.
          </p>
        </div>
      </Modal>
    </div>
  );
};
