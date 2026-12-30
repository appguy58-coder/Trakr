import React, { useEffect, useState } from 'react';
import {
  type OpenTaskResolution,
  type Project,
  type Task,
} from '../../domain/types';
import { isTaskOpen } from '../../domain/progress';
import { isProjectEligibleForNewWork } from '../../domain/rules';
import { Modal } from './Modal';

interface CompleteProjectModalProps {
  open: boolean;
  project: Project;
  allProjects: Project[];
  tasks: Task[];
  onClose: () => void;
  onConfirm: (resolutions: Record<string, OpenTaskResolution>) => Promise<boolean>;
}

export const CompleteProjectModal: React.FC<CompleteProjectModalProps> = ({
  open,
  project,
  allProjects,
  tasks,
  onClose,
  onConfirm,
}) => {
  const openTasks = tasks.filter((t) => t.project_id === project.id && isTaskOpen(t));
  const otherProjects = allProjects.filter(
    (p) => p.id !== project.id && isProjectEligibleForNewWork(p)
  );

  const [resolutions, setResolutions] = useState<Record<string, OpenTaskResolution>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const initial: Record<string, OpenTaskResolution> = {};
    for (const t of openTasks) {
      initial[t.id] = { action: 'leave_open' };
    }
    setResolutions(initial);
    setSubmitting(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project.id]);

  const setAction = (taskId: string, action: OpenTaskResolution) => {
    setResolutions((prev) => ({ ...prev, [taskId]: action }));
  };

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      const ok = await onConfirm(resolutions);
      if (ok) onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} title="Complete project" onClose={onClose} maxWidthClass="max-w-xl">
      <div className="space-y-5 text-sm">
        <p className="text-[#A5A3AA]">
          <strong className="text-[#F5F4F1]">{project.name}</strong> will be marked Completed (100%
          lifecycle result) with its pre-completion progress saved in history and its attention role
          cleared.
        </p>

        {openTasks.length > 0 ? (
          <div className="space-y-3">
            <p className="font-semibold text-[#F5F4F1]">
              Choose what to do with {openTasks.length} unfinished task
              {openTasks.length === 1 ? '' : 's'}:
            </p>
            <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
              {openTasks.map((t) => {
                const cur = resolutions[t.id] ?? { action: 'leave_open' };
                return (
                  <div
                    key={t.id}
                    className="space-y-2.5 rounded-[20px] border border-white/[0.06] bg-[#111114] p-4"
                  >
                    <div className="font-medium text-[#F5F4F1]">{t.title}</div>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { id: 'complete', label: 'Mark complete' },
                          { id: 'leave_open', label: 'Leave open' },
                          { id: 'cancel', label: 'Cancel task' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setAction(t.id, { action: opt.id })}
                          className={`min-h-[40px] rounded-full px-4 text-xs font-semibold transition-colors ${
                            cur.action === opt.id
                              ? opt.id === 'complete'
                                ? 'bg-[#C1F000] text-[#111114]'
                                : 'bg-[#F5F4F1] text-[#111114]'
                              : 'bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                      {otherProjects.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setAction(t.id, {
                              action: 'move',
                              targetProjectId: otherProjects[0].id,
                            })
                          }
                          className={`min-h-[40px] rounded-full px-4 text-xs font-semibold transition-colors ${
                            cur.action === 'move'
                              ? 'bg-[#42C5EB] text-[#111114]'
                              : 'bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
                          }`}
                        >
                          Move
                        </button>
                      )}
                    </div>
                    {cur.action === 'move' && otherProjects.length > 0 && (
                      <select
                        aria-label={`Destination project for ${t.title}`}
                        value={cur.targetProjectId}
                        onChange={(e) =>
                          setAction(t.id, { action: 'move', targetProjectId: e.target.value })
                        }
                        className="mt-1 min-h-[44px] w-full rounded-[16px] border border-[#5E5E68] bg-[#1B1B20] px-3 text-sm text-[#F5F4F1] focus:border-[#42C5EB] focus:outline-none"
                      >
                        {otherProjects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="rounded-[20px] border border-[#C1F000]/20 bg-[#111114] p-4 text-[#A5A3AA]">
            There are no open tasks left in this project.
          </p>
        )}

        <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] flex-1 rounded-full border border-white/[0.08] bg-[#24242B] px-6 font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleConfirm}
            className="min-h-[48px] flex-1 rounded-full bg-[#C1F000] px-6 font-bold text-[#111114] hover:brightness-105 disabled:opacity-40"
          >
            {submitting ? 'Completing…' : 'Complete project'}
          </button>
        </div>
      </div>
    </Modal>
  );
};
