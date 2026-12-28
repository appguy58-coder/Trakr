import React from 'react';
import { Modal } from './Modal';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Keep editing',
  destructive = false,
  onConfirm,
  onCancel,
}) => {
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidthClass="max-w-md">
      <div className="space-y-5 text-sm leading-relaxed text-[#D6D6DB]">
        <p>{message}</p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            data-autofocus
            className="min-h-[48px] flex-1 rounded-full bg-[#2A2A30] px-5 font-semibold text-[#F2F1EE] hover:bg-[#36363E]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[48px] flex-1 rounded-full px-5 font-bold ${
              destructive
                ? 'bg-[#E08E89] text-[#111111]'
                : 'bg-[#FA4A21] text-[#111111]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
};
