import { create } from 'zustand';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  action?: { label: string; run: () => void };
}

interface ToastState {
  toasts: Toast[];
  show: (message: string, opts?: { kind?: ToastKind; action?: Toast['action']; durationMs?: number }) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

/** Non-blocking notifications (replaces window.alert). Errors stay until dismissed. */
export const useToasts = create<ToastState>()((set, get) => ({
  toasts: [],
  show: (message, opts = {}) => {
    const id = nextId++;
    const kind = opts.kind ?? 'info';
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, message, action: opts.action }] }));
    const duration = opts.durationMs ?? (kind === 'error' ? 0 : opts.action ? 6000 : 3500);
    if (duration > 0) setTimeout(() => get().dismiss(id), duration);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const toast = (message: string, opts?: Parameters<ToastState['show']>[1]) => useToasts.getState().show(message, opts);
