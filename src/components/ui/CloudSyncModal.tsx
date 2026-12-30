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
        <div className="space-y-4 text-sm text-[#D8D7DC]">
          <p>
            You signed in as <strong className="text-[#F5F4F1]">{prompt.email}</strong>. Choose how
            to set up cloud sync on this device.
          </p>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-[18px] border border-[#42C5EB]/20 bg-[#111114] p-4 tabular-nums">
              <p className="text-xs font-semibold text-[#42C5EB]">On this device</p>
              <p className="mt-1 font-display text-lg text-[#F5F4F1]">
                {prompt.localCounts.projects}{' '}
                {prompt.localCounts.projects === 1 ? 'project' : 'projects'}
              </p>
              <p className="mt-0.5 text-xs text-[#A5A3AA]">
                {prompt.localCounts.tasks} tasks · {prompt.localCounts.inboxItems} inbox
              </p>
            </div>

            <div className="rounded-[18px] border border-[#C1F000]/20 bg-[#111114] p-4 tabular-nums">
              <p className="text-xs font-semibold text-[#C1F000]">In your cloud account</p>
              <p className="mt-1 font-display text-lg text-[#F5F4F1]">
                {prompt.cloudCounts.projects}{' '}
                {prompt.cloudCounts.projects === 1 ? 'project' : 'projects'}
              </p>
              <p className="mt-0.5 text-xs text-[#A5A3AA]">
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
                className="min-h-[50px] w-full rounded-full bg-[#FF4B1F] px-5 text-sm font-bold text-[#111114] hover:bg-[#FF633B] disabled:opacity-50"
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
                  ? 'border border-white/[0.08] bg-[#24242B] text-[#F5F4F1] hover:bg-[#34343C]'
                  : 'bg-[#FF4B1F] text-[#111114] hover:bg-[#FF633B]'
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
                className="min-h-[48px] w-full rounded-full border border-white/[0.08] bg-[#24242B] px-5 text-sm font-semibold text-[#F5F4F1] hover:bg-[#34343C] disabled:opacity-50"
              >
                Use cloud data (saves local backup first)
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="min-h-[44px] w-full rounded-full text-xs font-semibold text-[#A5A3AA] hover:text-[#F5F4F1] disabled:opacity-50"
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
      <div className="space-y-4 text-sm text-[#D8D7DC]">
        <p>
          {email ? (
            <>
              Signed in as <strong className="text-[#F5F4F1]">{email}</strong>.{' '}
            </>
          ) : null}
          Choose whether to keep a local copy on this device or clear it for privacy.
        </p>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onKeepLocal}
            className="min-h-[48px] w-full rounded-full bg-[#F5F4F1] px-5 text-sm font-bold text-[#111114] disabled:opacity-50"
          >
            Sign out &amp; keep local copy
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onClearLocal}
            className="min-h-[48px] w-full rounded-full bg-[#E07670]/18 px-5 text-sm font-bold text-[#E07670] hover:bg-[#E07670]/28 disabled:opacity-50"
          >
            Sign out &amp; clear local data
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[44px] w-full rounded-full text-xs font-semibold text-[#A5A3AA] hover:text-[#F5F4F1] disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
        <p className="text-xs text-[#A5A3AA]">
          Clearing local data downloads a safety JSON backup first and does not delete your cloud
          account data.
        </p>
      </div>
    </Modal>
  );
};
