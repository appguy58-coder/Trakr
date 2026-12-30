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
      <div className="space-y-5 text-sm leading-relaxed text-[#D8D7DC]">
        <p>{message}</p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            data-autofocus
            className="min-h-[48px] flex-1 rounded-full border border-white/[0.08] bg-[#24242B] px-5 font-semibold text-[#F5F4F1] hover:bg-[#34343C]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[48px] flex-1 rounded-full px-5 font-bold ${
              destructive
                ? 'bg-[#E07670] text-[#111114] hover:brightness-105'
                : 'bg-[#FF4B1F] text-[#111114] hover:bg-[#FF633B]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
};
