import React, { useEffect, useState } from 'react';
import {
  InboxItemType,
  type Project,
} from '../../domain/types';
import { isProjectEligibleForNewWork } from '../../domain/rules';
import { Modal } from '../ui/Modal';
import { ConfirmModal } from '../ui/ConfirmModal';

interface QuickCaptureScreenProps {
  projects: Project[];
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSaveToInbox: (input: {
    type: InboxItemType;
    content: string;
    project_id: string | null;
    remind_at: number | null;
  }) => Promise<boolean>;
  onSaveDirectTask: (input: {
    project_id: string;
    title: string;
  }) => Promise<boolean>;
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
  onDirtyChange,
  onSaveToInbox,
  onSaveDirectTask,
}) => {
  const [type, setType] = useState<InboxItemType>(InboxItemType.Reminder);
  const [content, setContent] = useState('');
  const [remindAtLocal, setRemindAtLocal] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [directToProject, setDirectToProject] = useState(false);
  const [showProjectPicker, setShowProjectPicker] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectableProjects = projects.filter(isProjectEligibleForNewWork);
  const selectedProject = selectableProjects.find((p) => p.id === selectedProjectId) ?? null;
  const isDirty = Boolean(content.trim() || remindAtLocal);

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const handleCloseClick = () => {
    if (isDirty) {
      setShowDiscardConfirm(true);
      return;
    }
    onClose();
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
      let ok = false;
      if (type === InboxItemType.Task && directToProject && selectedProject) {
        ok = await onSaveDirectTask({
          project_id: selectedProject.id,
          title: content.trim(),
        });
      } else {
        const remindTs = remindAtLocal ? new Date(remindAtLocal).getTime() : null;
        if (remindAtLocal && (remindTs === null || Number.isNaN(remindTs))) {
          setError('Enter a valid reminder date and time.');
          setSubmitting(false);
          return;
        }
        ok = await onSaveToInbox({
          type,
          content: content.trim(),
          project_id: selectedProject ? selectedProject.id : null,
          remind_at: remindTs,
        });
      }
      if (ok) {
        onDirtyChange?.(false);
        onClose();
      } else {
        setError('Could not save locally. Your note is still here — please retry.');
        setSubmitting(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save capture.');
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-2rem)] w-full max-w-2xl flex-col px-5 pb-12 pt-6 sm:px-8 lg:max-w-3xl lg:px-10 lg:pb-14 lg:pt-10">
      <header className="mb-5 flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl tracking-tight text-[#F2F1EE]">Capture</h1>
        <button
          type="button"
          onClick={handleCloseClick}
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
            className="rounded-[20px] border border-[#E08E89]/60 bg-[#E08E89]/15 px-4 py-3 text-sm font-medium text-[#F2F1EE]"
          >
            {error}
          </div>
        )}

        {/* Orange-framed main capture card */}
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

        {/* Reminder date/time card (stored for future Android app; no web notifications) */}
        {type === InboxItemType.Reminder && (
          <section className="motion-fade-up space-y-3 rounded-[28px] bg-[#1D1D21] p-5">
            <div>
              <h2 className="font-display text-lg text-[#F2F1EE]">Reminder time</h2>
              <label
                htmlFor="capture-remind-at"
                className="mt-1 block text-xs text-[#9A9AA2]"
              >
                Saved for the future Android app — overdue reminders appear in Inbox.
              </label>
            </div>
            <input
              id="capture-remind-at"
              type="datetime-local"
              value={remindAtLocal}
              onChange={(e) => setRemindAtLocal(e.target.value)}
              className="min-h-[50px] w-full rounded-[18px] border border-[#6A6A74] bg-[#18181B] px-4 text-sm text-[#F2F1EE]"
            />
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

      <ConfirmModal
        open={showDiscardConfirm}
        title="Discard capture?"
        message="You have unsaved text in this capture. Close without saving?"
        confirmLabel="Discard"
        destructive
        onCancel={() => setShowDiscardConfirm(false)}
        onConfirm={() => {
          setShowDiscardConfirm(false);
          onDirtyChange?.(false);
          onClose();
        }}
      />
    </div>
  );
};
