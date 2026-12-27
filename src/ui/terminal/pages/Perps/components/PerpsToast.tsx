import { ReactComponent as RcIconCloseCC } from '@/ui/assets/component/close-cc.svg';
import React, { useEffect, useState } from 'react';
import { cn } from '@/ui/utils/cn';
import { useTerminalPerpsStore } from '../store';
import { getErrorMessage } from '../utils';
import { surface } from './common';
const duration = { success: 2500, error: 5000, info: 3000 };
type Toast = { id: number; kind: keyof typeof duration; message: string };
let nextId = 0;
const listeners = new Set<(toast: Toast) => void>();
const emit = (kind: Toast['kind']) => (value: unknown) => {
  const toast = {
    id: ++nextId,
    kind,
    message: getErrorMessage(value),
  };
  listeners.forEach((listener) => listener(toast));
};
export const terminalPerpsToast = {
  success: emit('success'),
  error: emit('error'),
  info: emit('info'),
};
export function TerminalPerpsToastHost() {
  const [items, setItems] = useState<Toast[]>([]);
  const dismiss = (id: number) =>
    setItems((prev) => prev.filter((item) => item.id !== id));
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const receive = (toast: Toast) => {
      setItems((prev) => [...prev.slice(-3), toast]);
      const timer = setTimeout(() => {
        dismiss(toast.id);
        timers.delete(timer);
      }, duration[toast.kind]);
      timers.add(timer);
    };
    listeners.add(receive);
    return () => {
      listeners.delete(receive);
      timers.forEach(clearTimeout);
    };
  }, []);
  const error = useTerminalPerpsStore((s) => s.error);
  useEffect(() => {
    if (error) terminalPerpsToast.error(error);
  }, [error]);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none sticky right-12 bottom-12 z-50 ml-auto h-0 w-fit"
    >
      <div className="absolute right-12 bottom-12 flex w-[320px] flex-col gap-6">
        {items.map(({ id, kind, message }) => (
          <div
            key={id}
            role={kind === 'error' ? 'alert' : 'status'}
            className={cn(
              surface,
              'pointer-events-auto flex items-center gap-8 text-term-body-14'
            )}
          >
            <span
              className={
                kind === 'error'
                  ? 'text-term-red-default'
                  : kind === 'success'
                  ? 'text-term-green-default'
                  : 'text-term-brand-default'
              }
            >
              <svg
                aria-hidden="true"
                className="block h-16 w-16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="8" cy="8" r="6.5" />
                <path
                  d={
                    kind === 'success'
                      ? 'M5 8l2 2 4-4'
                      : kind === 'error'
                      ? 'M8 5v3.5M8 11h0'
                      : 'M8 11V7.5M8 5h0'
                  }
                />
              </svg>
            </span>
            <span className="flex-1 break-words">{message}</span>
            <button
              className="grid h-20 w-20 shrink-0 place-items-center"
              aria-label="Close"
              onClick={() => dismiss(id)}
            >
              <RcIconCloseCC
                viewBox="0 0 20 20"
                className="block h-16 w-16 shrink-0"
              />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
