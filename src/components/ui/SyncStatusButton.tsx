import React from 'react';
import { Cloud, CloudAlert, CloudOff, RefreshCw } from 'lucide-react';

export type SyncStatusKind =
  | 'local_only'
  | 'connecting'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error'
  | 'needs_choice';

interface SyncStatusButtonProps {
  status: SyncStatusKind;
  variant?: 'icon' | 'sidebar';
  onClick: () => void;
}

const LABELS: Record<SyncStatusKind, string> = {
  local_only: 'Local only',
  connecting: 'Connecting…',
  syncing: 'Syncing…',
  synced: 'Synced',
  offline: 'Offline',
  error: 'Sync issue',
  needs_choice: 'Finish sync setup',
};

export const SyncStatusButton: React.FC<SyncStatusButtonProps> = ({
  status,
  variant = 'icon',
  onClick,
}) => {
  const renderIcon = (cls: string) => {
    switch (status) {
      case 'syncing':
      case 'connecting':
        return <RefreshCw className={`${cls} animate-spin text-[#53C9F0]`} />;
      case 'synced':
        return <Cloud className={`${cls} text-[#C6F21A]`} />;
      case 'offline':
        return <CloudOff className={`${cls} text-[#D5A76C]`} />;
      case 'error':
      case 'needs_choice':
        return <CloudAlert className={`${cls} text-[#E08E89]`} />;
      case 'local_only':
      default:
        return <Cloud className={`${cls} text-[#9A9AA2]`} />;
    }
  };

  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={`Cloud sync status: ${LABELS[status]}`}
        className="flex min-h-[42px] w-full items-center gap-2.5 rounded-full bg-[#1D1D21] px-4 text-xs font-semibold text-[#D6D6DB] transition-colors hover:bg-[#2A2A30]"
      >
        {renderIcon('h-4 w-4 shrink-0')}
        <span className="truncate">{LABELS[status]}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Cloud sync status: ${LABELS[status]}`}
      title={LABELS[status]}
      className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1D1D21] text-[#F2F1EE] transition-colors hover:bg-[#2A2A30]"
    >
      {renderIcon('h-4.5 w-4.5')}
    </button>
  );
};
