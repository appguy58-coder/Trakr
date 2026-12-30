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

const CAPTURE_TYPES: { id: InboxItemType; label: string; activeClass: string }[] = [
  { id: InboxItemType.Idea, label: 'Idea', activeClass: 'border-[#FF4B1F]/60 bg-[#FF4B1F] text-[#111114]' },
  { id: InboxItemType.Task, label: 'Task', activeClass: 'border-[#42C5EB]/60 bg-[#42C5EB] text-[#111114]' },
  { id: InboxItemType.Proposal, label: 'Proposal', activeClass: 'border-[#8957F5]/60 bg-[#8957F5] text-[#F5F4F1]' },
  { id: InboxItemType.Reminder, label: 'Reminder', activeClass: 'border-[#C1F000]/60 bg-[#C1F000] text-[#111114]' },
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
        <h1 className="font-display text-3xl tracking-tight text-[#F5F4F1]">Capture</h1>
        <button
          type="button"
          onClick={handleCloseClick}
          className="min-h-[44px] rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
        >
          Close
        </button>
      </header>

      <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-5" noValidate>
        <div>
          <span className="mb-2.5 block text-sm font-semibold text-[#F5F4F1]">Type</span>
          <div className="flex flex-wrap gap-2">
            {CAPTURE_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setType(t.id);
                  if (t.id !== InboxItemType.Task) setDirectToProject(false);
                }}
                className={`min-h-[46px] flex-1 rounded-full border px-4 text-sm font-bold transition-all sm:flex-none sm:px-6 ${
                  type === t.id
                    ? t.activeClass
                    : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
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
            className="rounded-[20px] border border-[#E07670]/50 bg-[#E07670]/14 px-4 py-3 text-sm font-medium text-[#F5F4F1]"
          >
            {error}
          </div>
        )}

        {/* Vibrant Neon Orange framed capture slab */}
        <section className="neon-main-gradient rounded-[30px] p-5 text-[#111114] sm:p-6">
          <label htmlFor="capture-text" className="mb-2.5 block text-sm font-bold text-[#111114]">
            What is on your mind?
          </label>
          <textarea
            id="capture-text"
            rows={5}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write it down"
            autoFocus
            className="w-full resize-none rounded-[20px] border border-white/[0.08] bg-[#111114] p-4 text-base text-[#F5F4F1] placeholder:text-[#A5A3AA] focus:border-[#111114]/80 focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111114]/45"
          />
        </section>

        {/* Reminder date/time card */}
        {type === InboxItemType.Reminder && (
          <section className="motion-fade-up neon-glow-lime space-y-3 rounded-[28px] p-5">
            <div>
              <h2 className="font-display text-lg text-[#F5F4F1]">Reminder time</h2>
              <label
                htmlFor="capture-remind-at"
                className="mt-1 block text-xs text-[#A5A3AA]"
              >
                Saved for the future Android app — overdue reminders appear in Inbox.
              </label>
            </div>
            <input
              id="capture-remind-at"
              type="datetime-local"
              value={remindAtLocal}
              onChange={(e) => setRemindAtLocal(e.target.value)}
              className="min-h-[50px] w-full rounded-[18px] border border-[#5E5E68] bg-[#111114] px-4 text-sm text-[#F5F4F1] focus:border-[#C1F000] focus:outline-none"
            />
          </section>
        )}

        {/* Optional project link / direct capture */}
        <section className="neon-surface rounded-[28px] p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-[#A5A3AA]">Project (optional)</p>
              <p className="mt-0.5 truncate font-display text-lg text-[#F5F4F1]">
                {selectedProject ? selectedProject.name : 'Inbox only'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowProjectPicker(true)}
              className="min-h-[44px] shrink-0 rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
            >
              Change
            </button>
          </div>

          {type === InboxItemType.Task && selectedProject && (
            <label className="mt-4 flex cursor-pointer items-center gap-3 border-t border-white/[0.08] pt-3 text-sm text-[#F5F4F1]">
              <input
                type="checkbox"
                checked={directToProject}
                onChange={(e) => setDirectToProject(e.target.checked)}
                className="h-5 w-5 accent-[#42C5EB]"
              />
              <span>Add directly to “{selectedProject.name}” tasks (skip Inbox)</span>
            </label>
          )}
        </section>

        <div className="mt-auto pt-3">
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[56px] w-full rounded-full bg-[#FF4B1F] px-6 text-base font-bold text-[#111114] shadow-[0_12px_28px_rgba(255,75,31,0.3)] transition-all hover:bg-[#FF633B] disabled:opacity-50"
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
            className={`min-h-[48px] w-full rounded-[20px] border px-4 text-left text-sm font-semibold ${
              !selectedProjectId
                ? 'border-[#42C5EB]/60 bg-[#42C5EB]/18 text-[#F5F4F1]'
                : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1]'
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
              className={`min-h-[48px] w-full rounded-[20px] border px-4 text-left text-sm font-semibold ${
                selectedProjectId === p.id
                  ? 'border-[#42C5EB]/60 bg-[#42C5EB]/18 text-[#F5F4F1]'
                  : 'border-white/[0.06] bg-[#24242B] text-[#F5F4F1]'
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
