import React, { useEffect } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const STYLES: Record<ToastType, { bg: string; border: string; icon: React.ReactNode }> = {
  success: {
    bg: 'bg-white',
    border: 'border-emerald-200',
    icon: <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />,
  },
  error: {
    bg: 'bg-white',
    border: 'border-red-200',
    icon: <AlertCircle className="w-5 h-5 text-red-700 shrink-0" />,
  },
  warning: {
    bg: 'bg-white',
    border: 'border-amber-200',
    icon: <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />,
  },
  info: {
    bg: 'bg-white',
    border: 'border-blue-200',
    icon: <Info className="w-5 h-5 text-blue-700 shrink-0" />,
  },
};

function ToastRow({ item, onDismiss }: { item: ToastItem; onDismiss: (id: string) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(item.id), 4500);
    return () => clearTimeout(timer);
  }, [item.id, onDismiss]);

  const style = STYLES[item.type];
  return (
    <div
      role="status"
      className={`${style.bg} border ${style.border} rounded-lg shadow-lg p-3.5 flex items-start gap-3 max-w-sm w-full transition-all`}
    >
      {style.icon}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-slate-900">{item.title}</p>
        {item.message && (
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{item.message}</p>
        )}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        aria-label="Tutup notifikasi"
        className="text-slate-400 hover:text-slate-700 p-0.5 shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2.5 no-print">
      {toasts.map((item) => (
        <ToastRow key={item.id} item={item} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
