import React from 'react';
import { AlertCircle, Check } from 'lucide-react';

export interface ToastState {
  id: number;
  message: string;
  variant: 'info' | 'error' | 'success';
}

interface ToastProps {
  toast: ToastState | null;
}

export const Toast: React.FC<ToastProps> = ({ toast }) => {
  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="lc-enter fixed bottom-[18px] right-[18px] z-[2147483647] flex max-w-[340px] items-center gap-[8px] rounded-[8px] border border-hairline bg-surface px-[12px] py-[9px] text-[12.5px] font-medium text-ink shadow-popover"
    >
      {toast.variant === 'error' && (
        <AlertCircle size={15} strokeWidth={1.75} className="shrink-0 text-danger" />
      )}
      {toast.variant === 'success' && (
        <Check size={15} strokeWidth={1.75} className="shrink-0 text-success" />
      )}
      <span className="leading-[1.4]">{toast.message}</span>
    </div>
  );
};
