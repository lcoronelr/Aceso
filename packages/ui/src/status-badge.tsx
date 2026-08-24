export type StatusTone = 'authorized' | 'denied' | 'warning' | 'neutral';

export interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  authorized: 'bg-success-100 text-success-900 border-success-300',
  denied: 'bg-danger-100 text-danger-900 border-danger-300',
  warning: 'bg-warning-100 text-warning-900 border-warning-300',
  neutral: 'bg-slate-100 text-slate-900 border-slate-300',
};

/**
 * Renders access-decision status with color AND text, never color alone —
 * required for accessibility and for guards under time pressure. See
 * docs/product design notes: success = authorized, danger = denied, warning
 * = warning, neutral = pending.
 */
export function StatusBadge({ tone, label }: StatusBadgeProps) {
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold ${TONE_CLASSES[tone]}`}
    >
      {label}
    </span>
  );
}
