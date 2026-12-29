import React from 'react';
import { Modal } from './Modal';
import type { LegacyComparisonResult, LegacyFallbackEntry } from '../../data/storage';
import type { TrakrSnapshot } from '../../domain/types';
import { formatDateTime } from '../../utils/format';

interface LegacyRecoveryModalProps {
  open: boolean;
  entry: Exclude<LegacyFallbackEntry, { status: 'none' }> | null;
  comparison: LegacyComparisonResult;
  primarySnapshot: TrakrSnapshot;
  primaryUpdatedAt: number;
  busy: boolean;
  error: string | null;
  onRecover: () => void;
  onKeepCurrent: () => void;
  onDownloadRaw: () => void;
}

function summarizeCounts(snapshot: TrakrSnapshot): string {
  const projects = snapshot.projects.length;
  const tasks = snapshot.tasks.length;
  const inbox = snapshot.inbox_items.length;
  return `${projects} project${projects === 1 ? '' : 's'}, ${tasks} task${tasks === 1 ? '' : 's'}, ${inbox} inbox item${inbox === 1 ? '' : 's'}`;
}

export const LegacyRecoveryModal: React.FC<LegacyRecoveryModalProps> = ({
  open,
  entry,
  comparison,
  primarySnapshot,
  primaryUpdatedAt,
  busy,
  error,
  onRecover,
  onKeepCurrent,
  onDownloadRaw,
}) => {
  if (!entry) return null;

  const isCorrupt = entry.status === 'corrupt';
  const title = isCorrupt
    ? 'Unreadable legacy backup found'
    : comparison === 'offer_recovery_empty_primary'
      ? 'Recover older Trakr data?'
      : 'Newer legacy backup found';

  return (
    <Modal open={open} title={title} onClose={busy ? () => {} : onKeepCurrent}>
      <div className="space-y-4 text-sm leading-relaxed text-[#D6D6DB]">
        {isCorrupt ? (
          <>
            <p>
              Trakr found an older browser fallback entry (<span className="font-mono text-xs text-[#F2F1EE]">{entry.key}</span>) that could not be imported automatically. It has been left untouched so nothing is lost.
            </p>
            <div className="rounded-[18px] bg-[#121214] p-4 text-xs text-[#E08E89]">
              {entry.error}
            </div>
            {error && (
              <div role="alert" className="rounded-[18px] bg-[#E08E89]/15 p-3 text-xs text-[#F2F1EE]">
                {error}
              </div>
            )}
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={onDownloadRaw}
                disabled={busy}
                className="min-h-[48px] flex-1 rounded-full bg-[#FA4A21] px-5 font-bold text-[#111111] disabled:opacity-60"
              >
                Download raw legacy data
              </button>
              <button
                type="button"
                onClick={onKeepCurrent}
                disabled={busy}
                className="min-h-[48px] flex-1 rounded-full bg-[#2A2A30] px-5 font-semibold text-[#F2F1EE] hover:bg-[#36363E] disabled:opacity-60"
              >
                Keep current data
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              Trakr found saved data in an older browser fallback (<span className="font-mono text-xs text-[#F2F1EE]">{entry.key}</span>). Choose which copy to keep. If you recover the legacy copy, Trakr downloads a safety backup of your current data first and keeps the old entry until the import is verified.
            </p>

            <div className="space-y-2.5">
              <div className="rounded-[18px] bg-[#121214] p-4">
                <p className="text-xs font-semibold text-[#C6F21A]">Legacy fallback copy</p>
                <p className="mt-1 font-medium text-[#F2F1EE]">{summarizeCounts(entry.snapshot)}</p>
                <p className="mt-0.5 text-xs text-[#9A9AA2] tabular-nums">
                  {entry.updated_at > 0
                    ? `Last updated ${formatDateTime(entry.updated_at)}`
                    : 'No update timestamp recorded'}
                </p>
              </div>
              <div className="rounded-[18px] bg-[#121214] p-4">
                <p className="text-xs font-semibold text-[#53C9F0]">Current IndexedDB data</p>
                <p className="mt-1 font-medium text-[#F2F1EE]">{summarizeCounts(primarySnapshot)}</p>
                <p className="mt-0.5 text-xs text-[#9A9AA2] tabular-nums">
                  {primaryUpdatedAt > 0
                    ? `Last updated ${formatDateTime(primaryUpdatedAt)}`
                    : 'Empty or not yet saved'}
                </p>
              </div>
            </div>

            {error && (
              <div role="alert" className="rounded-[18px] bg-[#E08E89]/15 p-3 text-xs text-[#F2F1EE]">
                {error}
              </div>
            )}

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={onRecover}
                disabled={busy}
                className="min-h-[48px] flex-1 rounded-full bg-[#FA4A21] px-5 font-bold text-[#111111] disabled:opacity-60"
              >
                {busy ? 'Recovering…' : 'Recover legacy data'}
              </button>
              <button
                type="button"
                onClick={onKeepCurrent}
                disabled={busy}
                data-autofocus
                className="min-h-[48px] flex-1 rounded-full bg-[#2A2A30] px-5 font-semibold text-[#F2F1EE] hover:bg-[#36363E] disabled:opacity-60"
              >
                Keep current data
              </button>
            </div>
            <button
              type="button"
              onClick={onDownloadRaw}
              disabled={busy}
              className="min-h-[44px] w-full rounded-full bg-[#121214] px-5 text-xs font-semibold text-[#9A9AA2] hover:text-[#F2F1EE] disabled:opacity-60"
            >
              Download legacy copy as JSON
            </button>
          </>
        )}
      </div>
    </Modal>
  );
};
