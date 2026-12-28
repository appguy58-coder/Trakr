import React, { useEffect, useState } from 'react';
import {
  AttentionRole,
  MAX_SECONDARY_PROJECTS,
  type PreviousMainOutcome,
  type Project,
  ProjectStatus,
} from '../../domain/types';
import { Modal } from './Modal';
import { formatStatus } from '../../utils/format';

export interface RoleSwitchRequest {
  targetProject: Project;
  desiredRole: AttentionRole.Main | AttentionRole.Secondary;
}

interface RoleSwitchModalProps {
  request: RoleSwitchRequest | null;
  allProjects: Project[];
  onClose: () => void;
  onConfirm: (opts: {
    activateIfPlanned?: boolean;
    previousMainOutcome?: PreviousMainOutcome;
    displaceSecondaryId?: string;
  }) => Promise<boolean>;
}

export const RoleSwitchModal: React.FC<RoleSwitchModalProps> = ({
  request,
  allProjects,
  onClose,
  onConfirm,
}) => {
  const [activatePlanned, setActivatePlanned] = useState(true);
  const [outcomeKind, setOutcomeKind] = useState<'none' | 'secondary' | 'pause'>('none');
  const [displaceId, setDisplaceId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const lastRequestRef = React.useRef<RoleSwitchRequest | null>(null);
  if (request) lastRequestRef.current = request;
  const activeReq = request ?? lastRequestRef.current;

  const target = activeReq?.targetProject;
  const desiredRole = activeReq?.desiredRole;

  const currentMain = target
    ? allProjects.find((p) => p.attention_role === AttentionRole.Main && p.id !== target.id) ?? null
    : null;

  const otherSecondaries = target
    ? allProjects.filter((p) => p.attention_role === AttentionRole.Secondary && p.id !== target.id)
    : [];

  const secondariesFull = otherSecondaries.length >= MAX_SECONDARY_PROJECTS;

  useEffect(() => {
    if (!request) return;
    setActivatePlanned(true);
    setOutcomeKind(secondariesFull ? 'none' : 'secondary');
    setDisplaceId(otherSecondaries[0]?.id ?? '');
    setSubmitting(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.targetProject.id, request?.desiredRole]);

  if (!activeReq || !target || !desiredRole) return null;

  const isPlanned = target.status === ProjectStatus.Planned;
  const isBlockedStatus =
    target.status === ProjectStatus.Paused ||
    target.status === ProjectStatus.Completed ||
    target.status === ProjectStatus.Archived;

  const needsDisplacementForMain =
    desiredRole === AttentionRole.Main && Boolean(currentMain) && outcomeKind === 'secondary' && secondariesFull;
  const needsDisplacementForSecondary =
    desiredRole === AttentionRole.Secondary && secondariesFull;

  const handleConfirm = async () => {
    if (isBlockedStatus) return;
    if (isPlanned && !activatePlanned) return;
    setSubmitting(true);
    try {
      let ok = false;
      if (desiredRole === AttentionRole.Main) {
        ok = await onConfirm({
          activateIfPlanned: isPlanned ? activatePlanned : undefined,
          previousMainOutcome: currentMain
            ? {
                kind: outcomeKind,
                displaceSecondaryId: needsDisplacementForMain ? displaceId : undefined,
              }
            : undefined,
        });
      } else {
        ok = await onConfirm({
          activateIfPlanned: isPlanned ? activatePlanned : undefined,
          displaceSecondaryId: needsDisplacementForSecondary ? displaceId : undefined,
        });
      }
      if (ok) onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(request)}
      title={desiredRole === AttentionRole.Main ? 'Set Main project' : 'Set Secondary project'}
      onClose={onClose}
    >
      <div className="space-y-5 text-sm leading-relaxed text-[#F2F1EE]">
        {isBlockedStatus ? (
          <div className="space-y-4">
            <p className="text-[#9A9AA2]">
              <strong className="text-[#F2F1EE]">{target.name}</strong> is currently{' '}
              {formatStatus(target.status)}. Return it to Active first before assigning an attention
              role.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] w-full rounded-full bg-[#2A2A30] px-6 font-semibold text-[#F2F1EE] hover:bg-[#3A3A42]"
            >
              Got it
            </button>
          </div>
        ) : (
          <>
            {isPlanned && (
              <div className="rounded-[20px] bg-[#121214] p-4">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={activatePlanned}
                    onChange={(e) => setActivatePlanned(e.target.checked)}
                    className="mt-1 h-5 w-5 accent-[#FA4A21]"
                  />
                  <span>
                    <span className="block font-semibold text-[#F2F1EE]">
                      Activate “{target.name}” first
                    </span>
                    <span className="text-[#9A9AA2]">
                      Planned projects must be Active before holding a Main or Secondary role.
                    </span>
                  </span>
                </label>
              </div>
            )}

            {desiredRole === AttentionRole.Main && currentMain && (
              <div className="space-y-3">
                <p className="text-[#9A9AA2]">
                  <strong className="text-[#F2F1EE]">{currentMain.name}</strong> is currently your
                  Main project. Choose what happens to it:
                </p>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setOutcomeKind('secondary')}
                    className={`flex min-h-[52px] w-full flex-col items-start justify-center rounded-[20px] px-4 py-3 text-left transition-colors ${
                      outcomeKind === 'secondary'
                        ? 'bg-[#F2F1EE] text-[#111111]'
                        : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#35353D]'
                    }`}
                  >
                    <span className="font-semibold">Move to Secondary</span>
                    <span
                      className={`text-xs ${
                        outcomeKind === 'secondary' ? 'text-[#333333]' : 'text-[#9A9AA2]'
                      }`}
                    >
                      {secondariesFull
                        ? 'Both Secondary slots are full — pick one to step down below'
                        : 'Keep giving it controlled attention'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setOutcomeKind('none')}
                    className={`flex min-h-[52px] w-full flex-col items-start justify-center rounded-[20px] px-4 py-3 text-left transition-colors ${
                      outcomeKind === 'none'
                        ? 'bg-[#F2F1EE] text-[#111111]'
                        : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#35353D]'
                    }`}
                  >
                    <span className="font-semibold">Keep Active with no role</span>
                    <span
                      className={`text-xs ${
                        outcomeKind === 'none' ? 'text-[#333333]' : 'text-[#9A9AA2]'
                      }`}
                    >
                      Stays in your Active library without occupying a Home slot
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setOutcomeKind('pause')}
                    className={`flex min-h-[52px] w-full flex-col items-start justify-center rounded-[20px] px-4 py-3 text-left transition-colors ${
                      outcomeKind === 'pause'
                        ? 'bg-[#F2F1EE] text-[#111111]'
                        : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#35353D]'
                    }`}
                  >
                    <span className="font-semibold">Pause it</span>
                    <span
                      className={`text-xs ${
                        outcomeKind === 'pause' ? 'text-[#333333]' : 'text-[#9A9AA2]'
                      }`}
                    >
                      Sets status to Paused and removes its attention role
                    </span>
                  </button>
                </div>
              </div>
            )}

            {(needsDisplacementForMain || needsDisplacementForSecondary) && (
              <div className="space-y-2.5">
                <p className="text-[#D5A76C]">
                  Both Secondary slots are occupied. Choose which project should become Active with
                  no role:
                </p>
                {otherSecondaries.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => setDisplaceId(sec.id)}
                    className={`flex min-h-[48px] w-full items-center justify-between rounded-full px-5 font-medium transition-colors ${
                      displaceId === sec.id
                        ? 'bg-[#F2F1EE] text-[#111111]'
                        : 'bg-[#2A2A30] text-[#F2F1EE] hover:bg-[#35353D]'
                    }`}
                  >
                    <span className="truncate">{sec.name}</span>
                    <span className="text-xs opacity-75">
                      {displaceId === sec.id ? 'Selected' : 'Replace'}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {desiredRole === AttentionRole.Secondary && !secondariesFull && (
              <p className="text-[#9A9AA2]">
                Add <strong className="text-[#F2F1EE]">{target.name}</strong> to one of your two
                Secondary attention slots on Home.
              </p>
            )}

            {desiredRole === AttentionRole.Main && !currentMain && !isPlanned && (
              <p className="text-[#9A9AA2]">
                Make <strong className="text-[#F2F1EE]">{target.name}</strong> your single Main
                project on Home.
              </p>
            )}

            <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[48px] flex-1 rounded-full bg-[#2A2A30] px-6 font-semibold text-[#F2F1EE] hover:bg-[#3A3A42]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  submitting ||
                  (isPlanned && !activatePlanned) ||
                  ((needsDisplacementForMain || needsDisplacementForSecondary) && !displaceId)
                }
                onClick={handleConfirm}
                className="min-h-[48px] flex-1 rounded-full bg-[#FA4A21] px-6 font-semibold text-[#111111] transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                {submitting ? 'Saving…' : 'Confirm change'}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
