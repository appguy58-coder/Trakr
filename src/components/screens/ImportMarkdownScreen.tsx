import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Square, Upload } from 'lucide-react';
import {
  type ImportedProjectDraft,
  MARKDOWN_IMPORT_TEMPLATE,
  MAX_IMPORT_BYTES,
  type MarkdownImportError,
  getImportDraftStats,
  hasDuplicateProjectName,
  parseProjectMarkdown,
} from '../../domain/importMarkdown';
import { type Project, TaskStatus } from '../../domain/types';
import { formatPriority, formatShortDate } from '../../utils/format';
import { ConfirmModal } from '../ui/ConfirmModal';

interface ImportMarkdownScreenProps {
  existingProjects: Project[];
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onCreateProject: (draft: ImportedProjectDraft) => Promise<{ ok: boolean; error?: string }>;
}

const utf8Encoder = new TextEncoder();

export const ImportMarkdownScreen: React.FC<ImportMarkdownScreenProps> = ({
  existingProjects,
  onCancel,
  onDirtyChange,
  onCreateProject,
}) => {
  const [step, setStep] = useState<'input' | 'preview'>('input');
  const [markdown, setMarkdown] = useState('');
  const [sourceFileName, setSourceFileName] = useState<string | null>(null);
  const [errors, setErrors] = useState<MarkdownImportError[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<'idle' | 'copied' | 'error'>('idle');
  const [draft, setDraft] = useState<ImportedProjectDraft | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaId = useId();
  const errorHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const previewHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const isDirty = markdown.trim().length > 0;
  useEffect(() => {
    onDirtyChange(isDirty && !submitting);
    return () => onDirtyChange(false);
  }, [isDirty, submitting, onDirtyChange]);

  const byteCount = useMemo(() => utf8Encoder.encode(markdown).length, [markdown]);
  const isOverByteLimit = byteCount > MAX_IMPORT_BYTES;

  const stats = useMemo(() => (draft ? getImportDraftStats(draft) : null), [draft]);
  const duplicateName = useMemo(
    () => (draft ? hasDuplicateProjectName(existingProjects, draft.name) : false),
    [draft, existingProjects]
  );

  const handleCancelClick = () => {
    if (submitting) return;
    if (isDirty) {
      setShowDiscardConfirm(true);
      return;
    }
    onCancel();
  };

  const handleCopyTemplate = async () => {
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) {
        throw new Error('Clipboard API unavailable.');
      }
      await navigator.clipboard.writeText(MARKDOWN_IMPORT_TEMPLATE);
      setCopyFeedback('copied');
      window.setTimeout(() => setCopyFeedback('idle'), 2400);
    } catch {
      setCopyFeedback('error');
      window.setTimeout(() => setCopyFeedback('idle'), 3000);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFileError(null);
    if (file.size > MAX_IMPORT_BYTES) {
      setFileError(
        `"${file.name}" is too large (${Math.ceil(file.size / 1024)} KB). Maximum size is 200 KB.`
      );
      return;
    }

    try {
      const content = await file.text();
      setMarkdown(content);
      setSourceFileName(file.name);
      setErrors([]);
      setSaveError(null);
    } catch {
      setFileError(`Could not read "${file.name}".`);
    }
  };

  const handlePreview = () => {
    setFileError(null);
    setSaveError(null);
    const parsed = parseProjectMarkdown(markdown);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      setDraft(null);
      window.requestAnimationFrame(() => {
        errorHeadingRef.current?.focus();
      });
      return;
    }
    setErrors([]);
    setDraft(parsed.draft);
    setStep('preview');
    window.requestAnimationFrame(() => {
      previewHeadingRef.current?.focus();
    });
  };

  const handleConfirmCreate = async () => {
    if (!draft || submitting) return;
    setSubmitting(true);
    setSaveError(null);
    try {
      const res = await onCreateProject(draft);
      if (!res.ok) {
        setSaveError(res.error || 'Could not save the project. Your preview is still open.');
        setSubmitting(false);
      }
      // On success, parent clears dirty state and navigates to the created project.
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Could not save the project. Your preview is still open.'
      );
      setSubmitting(false);
    }
  };

  const unassignedTasks = draft ? draft.tasks.filter((t) => t.milestoneIndex === null) : [];

  return (
    <div className="mx-auto w-full max-w-2xl px-5 pb-20 pt-6 sm:px-8 lg:max-w-3xl lg:px-10 lg:pb-14 lg:pt-10">
      {step === 'input' ? (
        <>
          <header className="mb-6 flex items-center justify-between gap-4">
            <h1 className="font-display text-3xl tracking-tight text-[#F2F1EE]">Import</h1>
            <button
              type="button"
              onClick={handleCancelClick}
              className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E]"
            >
              Cancel
            </button>
          </header>

          <div className="space-y-4">
            {/* File & Template controls */}
            <section className="rounded-[28px] bg-[#1D1D21] p-5 sm:p-6">
              <p className="text-sm text-[#D6D6DB]">
                Choose a <span className="font-semibold text-[#F2F1EE]">.md</span> file or paste
                Markdown below to create one new planned project with milestones and tasks.
              </p>

              <div className="mt-4 flex flex-wrap gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".md,.markdown,text/markdown,text/plain"
                  onChange={handleFileChange}
                  className="hidden"
                  aria-label="Choose Markdown file"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex min-h-[46px] items-center gap-2 rounded-full bg-[#F2F1EE] px-5 text-sm font-bold text-[#111111] transition-opacity hover:opacity-90"
                >
                  <Upload className="h-4 w-4" />
                  <span>Choose file</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyTemplate()}
                  className="flex min-h-[46px] items-center gap-2 rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E]"
                >
                  {copyFeedback === 'copied' ? (
                    <Check className="h-4 w-4 text-[#C6F21A]" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  <span>{copyFeedback === 'copied' ? 'Template copied' : 'Copy template'}</span>
                </button>
              </div>

              {copyFeedback === 'error' && (
                <p role="alert" className="mt-3 text-xs font-medium text-[#E08E89]">
                  Clipboard access is unavailable. You can still write or paste Markdown below.
                </p>
              )}

              {sourceFileName && (
                <p className="mt-3 text-xs text-[#9A9AA2]">
                  Loaded from <span className="font-medium text-[#F2F1EE]">{sourceFileName}</span>
                </p>
              )}

              {fileError && (
                <p role="alert" className="mt-3 text-sm font-medium text-[#E08E89]">
                  {fileError}
                </p>
              )}
            </section>

            {/* Paste textarea card */}
            <section className="rounded-[28px] bg-[#1D1D21] p-5 sm:p-6">
              <div className="mb-2 flex items-center justify-between gap-3">
                <label htmlFor={textareaId} className="text-sm font-semibold text-[#F2F1EE]">
                  Markdown text
                </label>
                <span
                  className={`text-xs tabular-nums ${
                    isOverByteLimit ? 'font-semibold text-[#E08E89]' : 'text-[#9A9AA2]'
                  }`}
                >
                  {(byteCount / 1024).toFixed(byteCount > 0 && byteCount < 1024 ? 1 : 0)} / 200 KB
                </span>
              </div>
              <textarea
                id={textareaId}
                value={markdown}
                onChange={(e) => {
                  setMarkdown(e.target.value);
                  if (errors.length > 0) setErrors([]);
                  if (fileError) setFileError(null);
                }}
                rows={13}
                spellCheck={false}
                placeholder={`# Portfolio website\nOutcome: A live site that shows my best work\n\n## Design\n- [ ] Choose a layout`}
                className="w-full rounded-[20px] border border-[#6A6A74] bg-[#121214] p-4 font-mono text-sm leading-relaxed text-[#F2F1EE] placeholder:text-[#6A6A74]"
              />
              <p className="mt-2.5 text-xs text-[#9A9AA2]">
                Limits: 200 KB, 50 milestones, 500 tasks. Milestones support optional{' '}
                <code className="text-[#D6D6DB]">| start YYYY-MM-DD | target YYYY-MM-DD</code>. Use{' '}
                <code className="text-[#D6D6DB]">\|</code> for a literal pipe in a title.
              </p>
            </section>

            {/* Line-numbered validation errors */}
            {errors.length > 0 && (
              <section
                role="alert"
                aria-label="Import validation errors"
                className="motion-fade-up rounded-[28px] border border-[#CE7772]/60 bg-[#1D1D21] p-5 sm:p-6"
              >
                <h2
                  ref={errorHeadingRef}
                  tabIndex={-1}
                  className="font-display text-lg text-[#E08E89] outline-none"
                >
                  {errors.length === 1 ? '1 error found' : `${errors.length} errors found`}
                </h2>
                <ul className="mt-3 space-y-2 text-sm text-[#F2F1EE]">
                  {errors.map((err, i) => (
                    <li key={`${err.line}-${i}`} className="flex items-start gap-2.5">
                      <span className="mt-0.5 shrink-0 font-mono text-xs font-semibold text-[#E08E89] tabular-nums">
                        Line {err.line}
                      </span>
                      <span className="min-w-0 break-words">{err.message}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <button
              type="button"
              onClick={handlePreview}
              disabled={!markdown.trim()}
              className="min-h-[54px] w-full rounded-full bg-[#FA4A21] px-6 text-base font-bold text-[#111111] transition-opacity hover:opacity-95 disabled:opacity-45"
            >
              Preview
            </button>
          </div>
        </>
      ) : (
        draft &&
        stats && (
          <>
            <header className="mb-6 flex items-center justify-between gap-4">
              <h1
                ref={previewHeadingRef}
                tabIndex={-1}
                className="font-display text-3xl tracking-tight text-[#F2F1EE] outline-none"
              >
                Preview
              </h1>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setSaveError(null);
                  setStep('input');
                }}
                className="min-h-[44px] rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E] disabled:opacity-50"
              >
                Edit text
              </button>
            </header>

            <div className="space-y-4">
              {/* Save error kept visible on Preview */}
              {saveError && (
                <section
                  role="alert"
                  className="motion-fade-up rounded-[28px] border border-[#CE7772]/60 bg-[#1D1D21] p-5 text-sm text-[#E08E89]"
                >
                  <p className="font-semibold">Project was not saved</p>
                  <p className="mt-1 break-words text-[#F2F1EE]">{saveError}</p>
                </section>
              )}

              {/* Duplicate project name warning (still allows continuing) */}
              {duplicateName && (
                <section
                  role="status"
                  className="motion-fade-up flex items-start gap-3 rounded-[28px] bg-[#D5A76C]/15 p-5 text-sm text-[#F2F1EE]"
                >
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#D5A76C]" />
                  <div>
                    <p className="font-semibold text-[#D5A76C]">A project with this name already exists</p>
                    <p className="mt-1 text-[#D6D6DB]">
                      Creating this import will add a separate new Planned project named &ldquo;
                      {draft.name}&rdquo;.
                    </p>
                  </div>
                </section>
              )}

              {/* Counts summary */}
              <section
                aria-label="Import summary"
                className="grid grid-cols-3 gap-3 rounded-[28px] bg-[#1D1D21] p-5 text-center sm:p-6"
              >
                <div>
                  <p className="font-display text-2xl text-[#F2F1EE] tabular-nums sm:text-3xl">
                    {stats.milestoneCount}
                  </p>
                  <p className="mt-1 text-xs text-[#9A9AA2]">
                    {stats.milestoneCount === 1 ? 'Milestone' : 'Milestones'}
                  </p>
                </div>
                <div>
                  <p className="font-display text-2xl text-[#F2F1EE] tabular-nums sm:text-3xl">
                    {stats.taskCount}
                  </p>
                  <p className="mt-1 text-xs text-[#9A9AA2]">
                    {stats.taskCount === 1 ? 'Task' : 'Tasks'}
                  </p>
                </div>
                <div>
                  <p className="font-display text-2xl text-[#F2F1EE] tabular-nums sm:text-3xl">
                    {stats.completedTaskCount}
                  </p>
                  <p className="mt-1 text-xs text-[#9A9AA2]">Completed</p>
                </div>
              </section>

              {/* Project fields (view-only, plain text) */}
              <section aria-label="Project details" className="rounded-[28px] bg-[#1D1D21] p-5 sm:p-6">
                <p className="text-xs font-medium text-[#9A9AA2]">New Planned project · No attention role</p>
                <h2 className="mt-1.5 break-words font-display text-2xl leading-tight text-[#F2F1EE]">
                  {draft.name}
                </h2>
                <dl className="mt-4 space-y-3 text-sm">
                  <div>
                    <dt className="text-xs font-medium text-[#9A9AA2]">Outcome</dt>
                    <dd className="mt-0.5 break-words text-[#F2F1EE]">{draft.desired_outcome}</dd>
                  </div>
                  {draft.description && (
                    <div>
                      <dt className="text-xs font-medium text-[#9A9AA2]">Description</dt>
                      <dd className="mt-0.5 break-words text-[#F2F1EE]">{draft.description}</dd>
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs font-medium text-[#9A9AA2]">Priority</dt>
                      <dd className="mt-0.5 text-[#F2F1EE]">{formatPriority(draft.priority)}</dd>
                    </div>
                    {draft.start_date && (
                      <div>
                        <dt className="text-xs font-medium text-[#9A9AA2]">Start</dt>
                        <dd className="mt-0.5 text-[#F2F1EE] tabular-nums">
                          {formatShortDate(draft.start_date)}
                        </dd>
                      </div>
                    )}
                    {draft.deadline && (
                      <div>
                        <dt className="text-xs font-medium text-[#9A9AA2]">Deadline</dt>
                        <dd className="mt-0.5 text-[#F2F1EE] tabular-nums">
                          {formatShortDate(draft.deadline)}
                        </dd>
                      </div>
                    )}
                  </div>
                  {draft.notes && (
                    <div>
                      <dt className="text-xs font-medium text-[#9A9AA2]">Notes</dt>
                      <dd className="mt-0.5 whitespace-pre-wrap break-words text-[#F2F1EE]">
                        {draft.notes}
                      </dd>
                    </div>
                  )}
                </dl>
              </section>

              {/* Tasks before the first milestone */}
              {unassignedTasks.length > 0 && (
                <section aria-label="Project tasks" className="rounded-[28px] bg-[#1D1D21] p-5 sm:p-6">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h2 className="font-display text-lg text-[#F2F1EE]">Project tasks</h2>
                    <span className="text-xs text-[#9A9AA2] tabular-nums">
                      {unassignedTasks.length} {unassignedTasks.length === 1 ? 'task' : 'tasks'}
                    </span>
                  </div>
                  <ul className="space-y-2.5">
                    {unassignedTasks.map((task, idx) => (
                      <TaskPreviewRow key={`u-${idx}`} task={task} />
                    ))}
                  </ul>
                </section>
              )}

              {/* Milestones in file order */}
              {draft.milestones.map((milestone, mIdx) => {
                const msTasks = draft.tasks.filter((t) => t.milestoneIndex === mIdx);
                const allChecked =
                  msTasks.length > 0 && msTasks.every((t) => t.status === TaskStatus.Completed);

                return (
                  <section
                    key={`m-${mIdx}`}
                    aria-label={`Milestone ${milestone.name}`}
                    className="rounded-[28px] bg-[#1D1D21] p-5 sm:p-6"
                  >
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="break-words font-display text-lg text-[#F2F1EE]">
                          {milestone.name}
                        </h2>
                        {(milestone.start_date || milestone.target_date) && (
                          <p className="mt-0.5 text-xs text-[#9A9AA2] tabular-nums">
                            {milestone.start_date && milestone.target_date
                              ? `${formatShortDate(milestone.start_date)} – ${formatShortDate(milestone.target_date)}`
                              : milestone.start_date
                                ? `Starts ${formatShortDate(milestone.start_date)}`
                                : `Target ${formatShortDate(milestone.target_date)}`}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 text-xs text-[#9A9AA2] tabular-nums">
                        {msTasks.length} {msTasks.length === 1 ? 'task' : 'tasks'}
                      </span>
                    </div>

                    {allChecked && (
                      <p className="mb-3 text-xs text-[#D5A76C]">
                        All tasks are checked — milestone will stay open until you confirm it.
                      </p>
                    )}

                    {msTasks.length === 0 ? (
                      <p className="text-sm text-[#9A9AA2]">No tasks yet.</p>
                    ) : (
                      <ul className="space-y-2.5">
                        {msTasks.map((task, tIdx) => (
                          <TaskPreviewRow key={`m-${mIdx}-t-${tIdx}`} task={task} />
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}

              {/* Primary actions */}
              <div className="flex flex-col gap-3 pt-2 sm:flex-row-reverse">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmCreate()}
                  className="min-h-[54px] flex-1 rounded-full bg-[#FA4A21] px-6 text-base font-bold text-[#111111] transition-opacity hover:opacity-95 disabled:opacity-50"
                >
                  {submitting ? 'Creating…' : 'Create project'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleCancelClick}
                  className="min-h-[54px] flex-1 rounded-full bg-[#2A2A30] px-6 text-base font-semibold text-[#F2F1EE] transition-colors hover:bg-[#36363E] disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          </>
        )
      )}

      <ConfirmModal
        open={showDiscardConfirm}
        title="Discard import?"
        message="Your pasted or loaded Markdown will not be saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onCancel={() => setShowDiscardConfirm(false)}
        onConfirm={() => {
          setShowDiscardConfirm(false);
          onDirtyChange(false);
          onCancel();
        }}
      />
    </div>
  );
};

interface TaskPreviewRowProps {
  task: ImportedProjectDraft['tasks'][number];
}

const TaskPreviewRow: React.FC<TaskPreviewRowProps> = ({ task }) => {
  const isDone = task.status === TaskStatus.Completed;
  const metaParts = [
    formatPriority(task.priority),
    task.due_at ? `due ${formatShortDate(task.due_at)}` : null,
    task.scheduled_at ? `scheduled ${formatShortDate(task.scheduled_at)}` : null,
  ].filter(Boolean);

  return (
    <li className="flex items-start gap-3 rounded-[18px] bg-[#121214] px-4 py-3 text-sm">
      <span className="mt-0.5 shrink-0" aria-label={isDone ? 'Completed' : 'To do'}>
        {isDone ? (
          <Check className="h-4.5 w-4.5 text-[#C6F21A]" />
        ) : (
          <Square className="h-4.5 w-4.5 text-[#6A6A74]" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`break-words ${isDone ? 'text-[#9A9AA2] line-through' : 'text-[#F2F1EE]'}`}>
          {task.title}
        </p>
        <p className="mt-0.5 text-xs text-[#9A9AA2]">{metaParts.join(' · ')}</p>
      </div>
    </li>
  );
};
