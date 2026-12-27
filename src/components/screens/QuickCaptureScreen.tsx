import React, { useState } from 'react';
import {
  InboxItemType,
  type Project,
  ProjectStatus,
} from '../../domain/types';
import {
  getNotificationPermissionState,
  requestNotificationPermission,
} from '../../utils/pwa';
import { Modal } from '../ui/Modal';

interface QuickCaptureScreenProps {
  projects: Project[];
  onClose: () => void;
  onSaveToInbox: (input: {
    type: InboxItemType;
    content: string;
    project_id: string | null;
    remind_at: number | null;
    notification_enabled: boolean;
  }) => Promise<void>;
  onSaveDirectTask: (input: {
    project_id: string;
    title: string;
  }) => Promise<void>;
}

const CAPTURE_TYPES: { id: InboxItemType; label: string }[] = [
  { id: InboxItemType.Idea, label: 'Idea' },
  { id: InboxItemType.Task, label: 'Task' },
  { id: InboxItemType.Proposal, label: 'Proposal' },
  { id: InboxItemType.Reminder, label: 'Reminder' },
];

export const QuickCaptureScreen: React.FC<QuickCaptureScreenProps> = ({
  projects,
  onClose,
  onSaveToInbox,
  onSaveDirectTask,
}) => {
  const [type, setType] = useState<InboxItemType>(InboxItemType.Reminder);
  const [content, setContent] = useState('');
  const [remindAtLocal, setRemindAtLocal] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [directToProject, setDirectToProject] = useState(false);
  const [showProjectPicker, setShowProjectPicker] = useState(false);
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [permMessage, setPermMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectableProjects = projects.filter((p) => p.status !== ProjectStatus.Archived);
  const selectedProject = selectableProjects.find((p) => p.id === selectedProjectId) ?? null;

  const handleToggleNotify = async () => {
    if (!notifyEnabled) {
      const state = getNotificationPermissionState();
      if (state === 'unsupported') {
        setPermMessage('Browser notifications are unavailable here. Overdue reminders still appear in Inbox.');
        setNotifyEnabled(false);
        return;
      }
      if (state === 'denied') {
        setPermMessage('Notifications are blocked in browser settings. Reminders will appear in Inbox instead.');
        setNotifyEnabled(false);
        return;
      }
      if (state === 'supported-default') {
        const res = await requestNotificationPermission();
        if (res !== 'granted') {
          setPermMessage('Notifications were not enabled. Reminders will appear in Inbox instead.');
          setNotifyEnabled(false);
          return;
        }
      }
      setPermMessage(null);
      setNotifyEnabled(true);
    } else {
      setNotifyEnabled(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) {
      setError('Write something down before saving.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      if (type === InboxItemType.Task && directToProject && selectedProject) {
        await onSaveDirectTask({
          project_id: selectedProject.id,
          title: content.trim(),
        });
      } else {
        const remindTs = remindAtLocal ? new Date(remindAtLocal).getTime() : null;
        await onSaveToInbox({
          type,
          content: content.trim(),
          project_id: selectedProject ? selectedProject.id : null,
          remind_at: remindTs && !Number.isNaN(remindTs) ? remindTs : null,
          notification_enabled: notifyEnabled && Boolean(remindTs),
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save capture.');
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-2rem)] w-full max-w-2xl flex-col px-4 pb-10 pt-5 sm:px-6 lg:max-w-3xl lg:px-8 lg:pt-8">
      <header className="mb-5 flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl tracking-tight text-[#F2F1EE]">Capture</h1>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
        >
          Close
        </button>
      </header>

      <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-5" noValidate>
        <div>
          <span className="mb-2.5 block text-sm font-semibold text-[#F2F1EE]">Type</span>
          <div className="flex flex-wrap gap-2">
            {CAPTURE_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setType(t.id);
                  if (t.id !== InboxItemType.Task) setDirectToProject(false);
                }}
                className={`min-h-[46px] flex-1 rounded-full px-4 text-sm font-semibold transition-colors sm:flex-none sm:px-6 ${
                  type === t.id
                    ? 'bg-[#F2F1EE] text-[#111111]'
                    : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#36363E]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-[20px] border border-[#CE7772]/60 bg-[#CE7772]/15 px-4 py-3 text-sm font-medium text-[#F2F1EE]"
          >
            {error}
          </div>
        )}

        {/* Orange-framed main capture card matching Quick Capture mockup */}
        <section className="rounded-[28px] bg-[#FA4A21] p-5 text-[#111111]">
          <label htmlFor="capture-text" className="mb-2.5 block text-sm font-bold text-[#111111]">
            What is on your mind?
          </label>
          <textarea
            id="capture-text"
            rows={5}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write it down"
            autoFocus
            className="w-full resize-none rounded-[20px] bg-[#18181B] p-4 text-base text-[#F2F1EE] placeholder:text-[#9A9AA2]"
          />
        </section>

        {/* Reminder date/time card */}
        {type === InboxItemType.Reminder && (
          <section className="motion-fade-up space-y-3 rounded-[28px] bg-[#1D1D21] p-5">
            <div>
              <h2 className="font-display text-lg text-[#F2F1EE]">Remind me</h2>
              <label
                htmlFor="capture-remind-at"
                className="mt-1 block text-xs text-[#9A9AA2]"
              >
                Date and time (optional)
              </label>
            </div>
            <input
              id="capture-remind-at"
              type="datetime-local"
              value={remindAtLocal}
              onChange={(e) => setRemindAtLocal(e.target.value)}
              className="min-h-[50px] w-full rounded-[18px] border border-[#6A6A74] bg-[#18181B] px-4 text-sm text-[#F2F1EE]"
            />
            {remindAtLocal && (
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-sm text-[#D6D6DB]">Send browser notification</span>
                <button
                  type="button"
                  onClick={handleToggleNotify}
                  aria-pressed={notifyEnabled}
                  className={`min-h-[40px] rounded-full px-5 text-xs font-bold ${
                    notifyEnabled ? 'bg-[#F2F1EE] text-[#111111]' : 'bg-[#2A2A30] text-[#F2F1EE]'
                  }`}
                >
                  {notifyEnabled ? 'On' : 'Off'}
                </button>
              </div>
            )}
            {permMessage && <p className="text-xs text-[#D5A76C]">{permMessage}</p>}
          </section>
        )}

        {/* Optional project link / direct capture */}
        <section className="rounded-[28px] bg-[#1D1D21] p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-[#9A9AA2]">Project (optional)</p>
              <p className="mt-0.5 truncate font-display text-lg text-[#F2F1EE]">
                {selectedProject ? selectedProject.name : 'Inbox only'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowProjectPicker(true)}
              className="min-h-[44px] shrink-0 rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
            >
              Change
            </button>
          </div>

          {type === InboxItemType.Task && selectedProject && (
            <label className="mt-4 flex cursor-pointer items-center gap-3 border-t border-[#2A2A30] pt-3 text-sm text-[#F2F1EE]">
              <input
                type="checkbox"
                checked={directToProject}
                onChange={(e) => setDirectToProject(e.target.checked)}
                className="h-5 w-5 accent-[#FA4A21]"
              />
              <span>Add directly to “{selectedProject.name}” tasks (skip Inbox)</span>
            </label>
          )}
        </section>

        <div className="mt-auto pt-3">
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[56px] w-full rounded-full bg-[#FA4A21] px-6 text-base font-bold text-[#111111] transition-opacity hover:opacity-95 disabled:opacity-50"
          >
            {submitting
              ? 'Saving…'
              : type === InboxItemType.Task && directToProject && selectedProject
                ? 'Add task to project'
                : 'Save to Inbox'}
          </button>
        </div>
      </form>

      <Modal
        open={showProjectPicker}
        title="Choose project"
        onClose={() => setShowProjectPicker(false)}
      >
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => {
              setSelectedProjectId('');
              setDirectToProject(false);
              setShowProjectPicker(false);
            }}
            className={`min-h-[48px] w-full rounded-[20px] px-4 text-left text-sm font-semibold ${
              !selectedProjectId ? 'bg-[#F2F1EE] text-[#111111]' : 'bg-[#2A2A30] text-[#F2F1EE]'
            }`}
          >
            Inbox only (no project)
          </button>
          {selectableProjects.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setSelectedProjectId(p.id);
                setShowProjectPicker(false);
              }}
              className={`min-h-[48px] w-full rounded-[20px] px-4 text-left text-sm font-semibold ${
                selectedProjectId === p.id
                  ? 'bg-[#F2F1EE] text-[#111111]'
                  : 'bg-[#2A2A30] text-[#F2F1EE]'
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
};
