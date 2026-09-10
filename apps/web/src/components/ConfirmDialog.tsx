'use client';

import { useState } from 'react';
import { Button } from '@acceso/ui';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
}

/**
 * Confirmation for destructive/removal actions. Never a browser
 * confirm()/alert() — those aren't stylable, testable, or accessible in a
 * consistent way across browsers.
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const [submitting, setSubmitting] = useState(false);

  async function handleConfirm() {
    setSubmitting(true);
    try {
      await onConfirm();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onCancel} title={title} dismissible={!submitting}>
      <p className="text-sm text-slate-600">{body}</p>
      <div className="mt-6 flex justify-end gap-3">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={submitting}>
          {cancelLabel}
        </Button>
        <Button type="button" variant="danger" onClick={handleConfirm} disabled={submitting}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
