'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { getDictionary } from '@/i18n/get-dictionary';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  dismissible?: boolean;
}

/** Native modal behavior keeps focus inside, makes the background inert, and restores focus. */
export function Modal({ open, onClose, title, children, dismissible = true }: ModalProps) {
  const headingId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog?.showModal();
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-[1.75rem] border border-white/80 bg-white p-6 text-slate-900 shadow-2xl backdrop:bg-slate-900/30 sm:p-8"
      onCancel={(event) => {
        event.preventDefault();
        if (dismissible) onClose();
      }}
      onKeyDown={(event) => {
        if (
          event.key !== 'Tab' ||
          (event.target as HTMLElement).closest('dialog') !== event.currentTarget
        )
          return;
        const focusable = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((element) => element.getClientRects().length > 0 && element.tabIndex >= 0);
        if (!focusable.length) return;
        event.preventDefault();
        const current = focusable.indexOf(document.activeElement as HTMLElement);
        const next = event.shiftKey
          ? (current <= 0 ? focusable.length : current) - 1
          : (current + 1) % focusable.length;
        focusable[next]?.focus();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget || !dismissible) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          onClose();
      }}
    >
      <div className="flex items-center justify-between gap-4">
        <h2 id={headingId} className="text-lg font-semibold text-slate-900">
          {title}
        </h2>
        <button
          type="button"
          disabled={!dismissible}
          onClick={onClose}
          aria-label={getDictionary().experience.close}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 disabled:opacity-40"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      {open && <div className="mt-4">{children}</div>}
    </dialog>
  );
}
