import type { GateAttemptSummaryDto } from '@acceso/types';
import { formatInTimeZone } from '@/lib/timezone';
import { getDictionary } from '@/i18n/get-dictionary';

const t = getDictionary().resident.attempt;

/** "Entrada denegada — No presentó documento — 6 nov 2026, 3:15 p. m." */
export function describeAttempt(attempt: GateAttemptSummaryDto, timeZone: string): string {
  return [
    attempt.outcome === 'ENTRY' ? t.entry : t.denied,
    attempt.outcome === 'DENIED' ? t.reasons[attempt.reason ?? 'OTHER'] : null,
    formatInTimeZone(attempt.occurredAt, timeZone),
  ]
    .filter(Boolean)
    .join(' — ');
}

/**
 * The latest gate attempt, labelled as such: it sits next to the pass
 * status and never replaces it. Renders nothing when no attempt exists,
 * including from an older API without the field.
 */
export function LatestAttempt({
  attempt,
  timeZone,
  showNote = false,
  className = '',
}: {
  attempt: GateAttemptSummaryDto | null | undefined;
  timeZone: string;
  /** Detail view only: explain that a denial does not revoke the pass. */
  showNote?: boolean;
  className?: string;
}) {
  if (!attempt) return null;
  const denied = attempt.outcome === 'DENIED';
  return (
    <div className={className}>
      <p className="text-xs">
        <span className="text-slate-500">{t.label}: </span>
        <span className={`font-medium ${denied ? 'text-danger-700' : 'text-success-700'}`}>
          {describeAttempt(attempt, timeZone)}
        </span>
      </p>
      {denied && showNote && <p className="mt-1 text-xs text-slate-500">{t.deniedNote}</p>}
    </div>
  );
}
