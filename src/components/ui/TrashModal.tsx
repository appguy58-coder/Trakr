import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { getDeletedItemsSummary } from '../../domain/history';
import type { TrakrSnapshot } from '../../domain/types';
import { formatDateTime } from '../../utils/format';
import { Modal } from './Modal';

interface TrashModalProps {
  open: boolean;
  snapshot: TrakrSnapshot;
  onClose: () => void;
  onRestoreTask: (taskId: string) => Promise<{ ok: boolean; error?: string }>;
  onRestoreMilestone: (milestoneId: string) => Promise<{ ok: boolean; error?: string }>;
  onRestoreInboxItem: (itemId: string) => Promise<{ ok: boolean; error?: string }>;
}

export const TrashModal: React.FC<TrashModalProps> = ({
  open,
  snapshot,
  onClose,
  onRestoreTask,
  onRestoreMilestone,
  onRestoreInboxItem,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const deleted = useMemo(() => getDeletedItemsSummary(snapshot), [snapshot]);
  const projectMap = useMemo(
    () => new Map(snapshot.projects.map((p) => [p.id, p])),
    [snapshot.projects]
  );
  const milestoneMap = useMemo(
    () => new Map(snapshot.milestones.map((m) => [m.id, m])),
    [snapshot.milestones]
  );

  const runRestore = async (
    id: string,
    fn: () => Promise<{ ok: boolean; error?: string }>
  ) => {
    setBusyId(id);
    setError(null);
    try {
      const res = await fn();
      if (!res.ok) {
        setError(res.error ?? 'Item could not be restored.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Item could not be restored.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Modal open={open} title="Recently deleted" onClose={onClose} maxWidthClass="max-w-xl">
      <div className="space-y-5 text-sm text-[#D6D6DB]">
        <p className="text-xs leading-relaxed text-[#9A9AA2]">
          Soft-deleted tasks, milestones, and Inbox items stay here and in backups so history stays intact. Restore any item below.
        </p>

        {error && (
          <div role="alert" className="rounded-[16px] bg-[#E08E89]/15 px-4 py-3 text-xs text-[#F2F1EE]">
            {error}
          </div>
        )}

        {deleted.totalCount === 0 ? (
          <div className="rounded-[20px] bg-[#121214] p-6 text-center text-sm text-[#9A9AA2]">
            No deleted tasks, milestones, or Inbox items.
          </div>
        ) : (
          <div className="space-y-5">
            {deleted.tasks.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#9A9AA2]">
                  Tasks ({deleted.tasks.length})
                </h3>
                <div className="space-y-2">
                  {deleted.tasks.map((task) => {
                    const project = projectMap.get(task.project_id);
                    const ms = task.milestone_id ? milestoneMap.get(task.milestone_id) : null;
                    const msDeleted = Boolean(ms && ms.deleted_at !== null);
                    return (
                      <div
                        key={task.id}
                        className="flex items-center justify-between gap-3 rounded-[18px] bg-[#121214] p-3.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-[#F2F1EE]">{task.title}</p>
                          <p className="mt-0.5 text-xs text-[#9A9AA2]">
                            {project ? project.name : 'Unknown project'}
                            {msDeleted
                              ? ' · Former milestone removed (will restore as project task)'
                              : ms
                                ? ` · ${ms.name}`
                                : ''}
                          </p>
                          {task.deleted_at && (
                            <p className="mt-0.5 text-[11px] text-[#9A9AA2]/80 tabular-nums">
                              Deleted {formatDateTime(task.deleted_at)}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void runRestore(task.id, () => onRestoreTask(task.id))}
                          className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-[#2A2A30] px-4 text-xs font-semibold text-[#F2F1EE] hover:bg-[#36363E] disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{busyId === task.id ? 'Restoring…' : 'Restore'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {deleted.milestones.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#9A9AA2]">
                  Milestones ({deleted.milestones.length})
                </h3>
                <div className="space-y-2">
                  {deleted.milestones.map((ms) => {
                    const project = projectMap.get(ms.project_id);
                    return (
                      <div
                        key={ms.id}
                        className="flex items-center justify-between gap-3 rounded-[18px] bg-[#121214] p-3.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-[#F2F1EE]">{ms.name}</p>
                          <p className="mt-0.5 text-xs text-[#9A9AA2]">
                            {project ? project.name : 'Unknown project'}
                          </p>
                          {ms.deleted_at && (
                            <p className="mt-0.5 text-[11px] text-[#9A9AA2]/80 tabular-nums">
                              Deleted {formatDateTime(ms.deleted_at)}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void runRestore(ms.id, () => onRestoreMilestone(ms.id))}
                          className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-[#2A2A30] px-4 text-xs font-semibold text-[#F2F1EE] hover:bg-[#36363E] disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{busyId === ms.id ? 'Restoring…' : 'Restore'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {deleted.inboxItems.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#9A9AA2]">
                  Inbox items ({deleted.inboxItems.length})
                </h3>
                <div className="space-y-2">
                  {deleted.inboxItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-[18px] bg-[#121214] p-3.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-[#F2F1EE]">{item.content}</p>
                        <p className="mt-0.5 text-xs text-[#9A9AA2]">
                          {item.type} · {item.processing_status}
                        </p>
                        {item.deleted_at && (
                          <p className="mt-0.5 text-[11px] text-[#9A9AA2]/80 tabular-nums">
                            Deleted {formatDateTime(item.deleted_at)}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void runRestore(item.id, () => onRestoreInboxItem(item.id))}
                        className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-[#2A2A30] px-4 text-xs font-semibold text-[#F2F1EE] hover:bg-[#36363E] disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{busyId === item.id ? 'Restoring…' : 'Restore'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
