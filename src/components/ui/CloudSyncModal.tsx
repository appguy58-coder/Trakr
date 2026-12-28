import React from 'react';
import { Modal } from './Modal';

export type FirstSignInChoice = 'upload_local' | 'merge_both' | 'use_cloud';

export interface FirstSignInPromptData {
  email: string;
  localCounts: { projects: number; milestones: number; tasks: number; inboxItems: number };
  cloudCounts: { projects: number; milestones: number; tasks: number; inboxItems: number };
  cloudHasData: boolean;
}

interface FirstSignInSyncModalProps {
  prompt: FirstSignInPromptData | null;
  busy: boolean;
  onChoose: (choice: FirstSignInChoice) => void;
  onCancel: () => void;
}

export const FirstSignInSyncModal: React.FC<FirstSignInSyncModalProps> = ({
  prompt,
  busy,
  onChoose,
  onCancel,
}) => {
  return (
    <Modal
      open={Boolean(prompt)}
      title="Sync your projects"
      onClose={() => {
        if (!busy) onCancel();
      }}
    >
      {prompt && (
        <div className="space-y-4 text-sm text-[#D6D6DB]">
          <p>
            You signed in as <strong className="text-[#F2F1EE]">{prompt.email}</strong>. Choose how
            to set up cloud sync on this device.
          </p>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-[18px] bg-[#121214] p-4 tabular-nums">
              <p className="text-xs font-semibold text-[#9A9AA2]">On this device</p>
              <p className="mt-1 font-display text-lg text-[#F2F1EE]">
                {prompt.localCounts.projects}{' '}
                {prompt.localCounts.projects === 1 ? 'project' : 'projects'}
              </p>
              <p className="mt-0.5 text-xs text-[#9A9AA2]">
                {prompt.localCounts.tasks} tasks · {prompt.localCounts.inboxItems} inbox
              </p>
            </div>

            <div className="rounded-[18px] bg-[#121214] p-4 tabular-nums">
              <p className="text-xs font-semibold text-[#9A9AA2]">In your cloud account</p>
              <p className="mt-1 font-display text-lg text-[#F2F1EE]">
                {prompt.cloudCounts.projects}{' '}
                {prompt.cloudCounts.projects === 1 ? 'project' : 'projects'}
              </p>
              <p className="mt-0.5 text-xs text-[#9A9AA2]">
                {prompt.cloudCounts.tasks} tasks · {prompt.cloudCounts.inboxItems} inbox
              </p>
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            {prompt.cloudHasData ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onChoose('merge_both')}
                className="min-h-[50px] w-full rounded-full bg-[#FA4A21] px-5 text-sm font-bold text-[#111111] disabled:opacity-50"
              >
                {busy ? 'Syncing…' : 'Merge both (recommended)'}
              </button>
            ) : null}

            <button
              type="button"
              disabled={busy}
              onClick={() => onChoose('upload_local')}
              className={`min-h-[50px] w-full rounded-full px-5 text-sm font-bold disabled:opacity-50 ${
                prompt.cloudHasData
                  ? 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#36363E]'
                  : 'bg-[#FA4A21] text-[#111111]'
              }`}
            >
              {busy
                ? 'Syncing…'
                : prompt.cloudHasData
                  ? 'Upload local (replace cloud)'
                  : 'Upload local data to cloud'}
            </button>

            {prompt.cloudHasData && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onChoose('use_cloud')}
                className="min-h-[48px] w-full rounded-full bg-[#2A2A30] px-5 text-sm font-semibold text-[#F2F1EE] hover:bg-[#36363E] disabled:opacity-50"
              >
                Use cloud data (saves local backup first)
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="min-h-[44px] w-full rounded-full text-xs font-semibold text-[#9A9AA2] hover:text-[#F2F1EE] disabled:opacity-50"
            >
              Stay local for now
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
};

interface SignOutModalProps {
  open: boolean;
  email: string | null;
  busy: boolean;
  onKeepLocal: () => void;
  onClearLocal: () => void;
  onCancel: () => void;
}

export const SignOutModal: React.FC<SignOutModalProps> = ({
  open,
  email,
  busy,
  onKeepLocal,
  onClearLocal,
  onCancel,
}) => {
  return (
    <Modal
      open={open}
      title="Sign out of Trakr?"
      onClose={() => {
        if (!busy) onCancel();
      }}
    >
      <div className="space-y-4 text-sm text-[#D6D6DB]">
        <p>
          {email ? (
            <>
              Signed in as <strong className="text-[#F2F1EE]">{email}</strong>.{' '}
            </>
          ) : null}
          Choose whether to keep a local copy on this device or clear it for privacy.
        </p>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onKeepLocal}
            className="min-h-[48px] w-full rounded-full bg-[#F2F1EE] px-5 text-sm font-bold text-[#111111] disabled:opacity-50"
          >
            Sign out &amp; keep local copy
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onClearLocal}
            className="min-h-[48px] w-full rounded-full bg-[#E08E89]/20 px-5 text-sm font-bold text-[#E08E89] hover:bg-[#E08E89]/30 disabled:opacity-50"
          >
            Sign out &amp; clear local data
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[44px] w-full rounded-full text-xs font-semibold text-[#9A9AA2] hover:text-[#F2F1EE] disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
        <p className="text-xs text-[#9A9AA2]">
          Clearing local data downloads a safety JSON backup first and does not delete your cloud
          account data.
        </p>
      </div>
    </Modal>
  );
};
