export type StatusTone = 'authorized' | 'denied' | 'warning' | 'neutral';

export interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  authorized: 'bg-green-100 text-green-900 border-green-300',
  denied: 'bg-red-100 text-red-900 border-red-300',
  warning: 'bg-yellow-100 text-yellow-900 border-yellow-300',
  neutral: 'bg-slate-100 text-slate-900 border-slate-300',
};

/**
 * Renders access-decision status with color AND text, never color alone —
 * required for accessibility and for guards under time pressure. See
 * docs/product design notes: green = authorized, red = denied, yellow =
 * warning, neutral = pending.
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
