'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowDownToLine,
  CircleCheck,
  CircleX,
  CircleAlert,
  ShieldCheck,
  LoaderCircle,
} from 'lucide-react';
import { Button } from '@acceso/ui';
import type {
  AccessDecisionReason,
  AccessEventDto,
  EntryConfirmationResultDto,
  MyGateDto,
  PaginatedDto,
  ScanResultDto,
} from '@acceso/types';
import {
  confirmGateEntry,
  confirmManualGateEntry,
  getMyGates,
  listGateEvents,
  scanGate,
} from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { generateIdempotencyKey } from '@/lib/idempotency-key';
import { formatInTimeZone } from '@/lib/timezone';
import { formatRecurrenceSchedule } from '@/lib/recurrence';
import { usePolling } from '@/lib/use-polling';
import { CameraQrScanner } from '@/components/CameraQrScanner';
import { PassLookupPanel, type LookupDecision } from '@/components/PassLookupPanel';
import { ErrorState, LoadingState } from '@/components/PageStates';
import { Pagination } from '@/components/Pagination';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.security;

/**
 * The QR on a visitor's pass page encodes the full pass URL
 * (`{origin}/p/{token}`, see app/p/[token]/page.tsx), not the bare
 * token, so a real camera scan decodes to that whole URL. Manual entry
 * is documented as "paste just the part after /p/" but a guard may
 * paste the full URL anyway (e.g. copied from an address bar) - this
 * normalizes both to the bare token the API actually expects.
 */
function extractPassToken(rawScan: string): string {
  const trimmed = rawScan.trim();
  try {
    const url = new URL(trimmed);
    const segments = url.pathname.split('/').filter(Boolean);
    const lastSegment = segments.at(-1);
    return lastSegment || trimmed;
  } catch {
    return trimmed;
  }
}

/** The subset of the server's IdentityCheckResult a client may ever send — NOT_REQUIRED is server-computed only. */
type ClientIdentityCheck = 'MATCHED' | 'MISMATCH' | 'NOT_PRESENTED';

type Screen =
  | { type: 'scan' }
  | {
      type: 'scanResult';
      result: ScanResultDto;
      rawToken: string;
      idempotencyKey: string;
    }
  | { type: 'confirmationUncertain'; request: DecisionRequest }
  | { type: 'entryResult'; result: EntryConfirmationResultDto }
  | { type: 'lookup' }
  | { type: 'history' };

/** One confirmation attempt; retried verbatim (same idempotency key) when its outcome is unknown. */
type DecisionRequest = { gateId: string; idempotencyKey: string } & (
  | { kind: 'qr'; rawToken: string; body: { identityCheck?: ClientIdentityCheck; reject?: true } }
  | ({ kind: 'lookup' } & LookupDecision)
);

function reasonLabel(reason: AccessDecisionReason | undefined): string {
  switch (reason) {
    case 'PASS_EXPIRED':
      return t.result.reasonPassExpired;
    case 'PASS_REVOKED':
      return t.result.reasonPassRevoked;
    case 'PASS_USED':
      return t.result.reasonPassUsed;
    case 'OUTSIDE_VALIDITY':
      return t.result.reasonOutsideValidity;
    case 'OUTSIDE_RECURRING_SCHEDULE':
      return t.result.reasonOutsideRecurringSchedule;
    case 'VISITOR_BLOCKED':
      return t.result.reasonVisitorBlocked;
    case 'IDENTITY_MISMATCH':
      return t.result.reasonIdentityMismatch;
    case 'IDENTITY_NOT_PRESENTED':
      return t.result.reasonIdentityNotPresented;
    case 'GUARD_DENIED':
      return t.result.reasonGuardDenied;
    default:
      return t.result.reasonOther;
  }
}

function passTypeLabel(type: 'SINGLE_USE' | 'DAY_PASS' | 'RECURRING'): string {
  switch (type) {
    case 'SINGLE_USE':
      return dictionary.resident.newInvitation.typeSingleUse;
    case 'DAY_PASS':
      return dictionary.resident.newInvitation.typeDayPass;
    case 'RECURRING':
      return dictionary.resident.newInvitation.typeRecurring;
  }
}

/** Midnight in the browser's own local timezone — see EntryHistoryCard for why this (not the org's timezone) is good enough for a guard's own quick "today" filter. */
function startOfLocalDayIso(): string {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date.toISOString();
}

export default function SecurityScannerPage() {
  const [gates, setGates] = useState<MyGateDto[] | null>(null);
  const [gateId, setGateId] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ type: 'scan' });
  const [manualMode, setManualMode] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gateLoadError, setGateLoadError] = useState(false);
  const [gateLoadAttempt, setGateLoadAttempt] = useState(0);
  const [scannerAttempt, setScannerAttempt] = useState(0);
  const inFlight = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const myGates = await getMyGates();
        if (cancelled) return;
        setGateLoadError(false);
        setGates(myGates);
        if (myGates.length > 0) setGateId(myGates[0]!.gateId);
      } catch {
        if (!cancelled) setGateLoadError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [gateLoadAttempt]);

  function reset() {
    setError(null);
    setScreen({ type: 'scan' });
    setScannerAttempt((attempt) => attempt + 1);
  }

  async function handleDecode(rawScan: string) {
    const token = extractPassToken(rawScan);
    if (!gateId || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setSubmitting(true);
    try {
      const result = await scanGate(gateId, token);
      setScreen({
        type: 'scanResult',
        result,
        rawToken: token,
        idempotencyKey: generateIdempotencyKey(),
      });
    } catch (err) {
      setError(`${dictionary.experience.scanError} ${getErrorMessage(err, dictionary)}`);
      setScreen({ type: 'scan' });
      setScannerAttempt((attempt) => attempt + 1);
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  async function handleManualSubmit(event: FormEvent) {
    event.preventDefault();
    if (!manualToken.trim()) return;
    const token = manualToken.trim();
    setManualToken('');
    setManualMode(false);
    await handleDecode(token);
  }

  async function submitDecision(request: DecisionRequest) {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setSubmitting(true);
    try {
      const result =
        request.kind === 'qr'
          ? await confirmGateEntry(request.gateId, {
              token: request.rawToken,
              idempotencyKey: request.idempotencyKey,
              ...request.body,
            })
          : await confirmManualGateEntry(request.gateId, {
              accessPassId: request.accessPassId,
              identityCheck: request.identityCheck,
              reason: request.reason,
              idempotencyKey: request.idempotencyKey,
            });
      setScreen({ type: 'entryResult', result });
    } catch {
      setScreen({ type: 'confirmationUncertain', request });
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  if (gateLoadError) {
    return (
      <ErrorState
        title={dictionary.experience.gateLoadError}
        retryLabel={dictionary.experience.retry}
        onRetry={() => {
          setGateLoadError(false);
          setGateLoadAttempt((attempt) => attempt + 1);
        }}
      />
    );
  }

  if (gates === null) {
    return <LoadingState label={t.common.loading} />;
  }

  if (gates.length === 0) {
    return <p className="mt-8 text-center text-sm text-slate-500">{t.gateSelector.noGates}</p>;
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4">
      {gates.length > 1 && (
        <label className="flex flex-col gap-1 text-sm text-slate-700">
          {t.gateSelector.title}
          <select
            value={gateId ?? ''}
            disabled={submitting || screen.type === 'confirmationUncertain'}
            onChange={(event) => {
              setGateId(event.target.value);
              reset();
            }}
            className="rounded-control border border-slate-300 bg-white px-3 py-2 text-slate-900"
          >
            {gates.map((gate) => (
              <option key={gate.gateId} value={gate.gateId}>
                {gate.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {gates.length === 1 && (
        <p className="text-center text-xs font-medium text-slate-500">
          {gates[0]?.organizationName} · {gates[0]?.name}
        </p>
      )}

      {screen.type === 'scan' && (
        <div className="flex flex-col gap-4">
          <h1 className="text-center text-lg font-bold text-slate-900">{t.scanner.title}</h1>

          <Button
            type="button"
            variant="secondary"
            disabled={submitting}
            onClick={() => setScreen({ type: 'history' })}
          >
            {t.header.historyButton}
          </Button>

          {error && (
            <p
              role="alert"
              className="rounded-control border border-danger-200 bg-danger-50 px-3 py-2 text-center text-sm text-danger-700"
            >
              {error}
            </p>
          )}

          {submitting && (
            <p
              role="status"
              className="flex items-center justify-center gap-2 py-3 text-sm text-slate-600"
            >
              <LoaderCircle
                size={18}
                className="animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              {dictionary.experience.checkingPass}
            </p>
          )}
          {!manualMode && !submitting && (
            <CameraQrScanner
              key={scannerAttempt}
              onDecode={(data) => void handleDecode(data)}
              cameraNotAvailableLabel={dictionary.experience.noCamera}
              cameraPermissionDeniedLabel={t.scanner.cameraPermissionDenied}
              retryLabel={t.scanner.retryCamera}
              diagnosticsLabels={t.scanner.diagnostics}
            />
          )}

          {manualMode ? (
            <form
              onSubmit={(event) => void handleManualSubmit(event)}
              className="flex flex-col gap-2"
            >
              <label className="flex flex-col gap-1 text-sm text-slate-700">
                {t.scanner.manualEntryLabel}
                <input
                  autoFocus
                  value={manualToken}
                  onChange={(event) => setManualToken(event.target.value)}
                  className="rounded-control border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
              </label>
              <Button type="submit" disabled={submitting}>
                {t.scanner.manualEntrySubmit}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setManualMode(false)}>
                {t.scanner.title}
              </Button>
            </form>
          ) : (
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => setManualMode(true)}
              >
                {t.scanner.manualEntryToggle}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => setScreen({ type: 'lookup' })}
              >
                {t.lookup.openButton}
              </Button>
            </>
          )}
        </div>
      )}

      {screen.type === 'scanResult' && (
        <EntryScanResultCard
          result={screen.result}
          onConfirm={(body) =>
            gateId &&
            void submitDecision({
              kind: 'qr',
              gateId,
              rawToken: screen.rawToken,
              idempotencyKey: screen.idempotencyKey,
              body,
            })
          }
          onScanAnother={reset}
          submitting={submitting}
        />
      )}

      {screen.type === 'confirmationUncertain' && (
        <div
          role="alert"
          className="flex flex-col gap-5 rounded-card border-2 border-warning-300 bg-warning-50 p-6 text-center"
        >
          <CircleAlert size={40} className="mx-auto text-warning-700" aria-hidden="true" />
          <h1 className="text-xl font-bold text-warning-900">{dictionary.experience.uncertain}</h1>
          <p className="text-sm leading-6 text-warning-900">
            {dictionary.experience.uncertainBody}
          </p>
          <Button
            type="button"
            disabled={submitting}
            onClick={() => void submitDecision(screen.request)}
          >
            {submitting
              ? dictionary.experience.retryingConfirmation
              : dictionary.experience.retryConfirmation}
          </Button>
        </div>
      )}

      {screen.type === 'entryResult' && (
        <EntryOutcomeCard result={screen.result} onScanAnother={reset} />
      )}

      {screen.type === 'lookup' && gateId && (
        <PassLookupPanel
          gateId={gateId}
          submitting={submitting}
          onBack={reset}
          onDecide={(decision) =>
            void submitDecision({
              kind: 'lookup',
              gateId,
              idempotencyKey: generateIdempotencyKey(),
              ...decision,
            })
          }
        />
      )}

      {screen.type === 'history' && gateId && <EntryHistoryCard gateId={gateId} onBack={reset} />}
    </div>
  );
}

/**
 * "Hoy" uses the browser's own local midnight, not the organization's
 * IANA timezone — unlike AccessService.currentVisitors (which must be
 * exactly right for a resident/admin dashboard viewed from anywhere), a
 * guard is physically standing at the gate they're scanning for, so
 * their phone's local timezone already matches the community's real
 * local time. A simple client-side quick filter is the right tradeoff
 * here over plumbing the org's timezone to the client before any event
 * has loaded.
 */
function EntryHistoryCard({ gateId, onBack }: { gateId: string; onBack: () => void }) {
  const [view, setView] = useState<'today' | 'all'>('today');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedDto<AccessEventDto> | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPage(1);
  }, [view]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setData(null);
    setLoadError(false);
    listGateEvents(gateId, {
      page,
      from: view === 'today' ? startOfLocalDayIso() : undefined,
    })
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [gateId, page, view, reloadKey]);

  // Only re-polls the default "Hoy, page 1" view — a guard who paged into
  // history or is mid-review of an older page never has it yanked out
  // from under them, same principle as the admin access log.
  usePolling(() => {
    if (view === 'today' && page === 1) setReloadKey((key) => key + 1);
  });

  return (
    <div className="flex flex-col gap-3 rounded-card border border-slate-200 bg-white p-4 shadow-card">
      <h2 className="text-center text-lg font-bold text-slate-900">{t.history.title}</h2>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setView('today')}
          aria-pressed={view === 'today'}
          className={`rounded-control border-2 py-2 text-sm font-semibold uppercase tracking-wide transition-colors ${
            view === 'today'
              ? 'border-success-400 bg-success-500 text-slate-950'
              : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50'
          }`}
        >
          {t.history.todayTab}
        </button>
        <button
          type="button"
          onClick={() => setView('all')}
          aria-pressed={view === 'all'}
          className={`rounded-control border-2 py-2 text-sm font-semibold uppercase tracking-wide transition-colors ${
            view === 'all'
              ? 'border-success-400 bg-success-500 text-slate-950'
              : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50'
          }`}
        >
          {t.history.allTab}
        </button>
      </div>

      {data === null && !loadError && <LoadingState label={t.common.loading} />}
      {loadError && <p className="text-center text-sm text-danger-600">{t.common.errorTitle}</p>}
      {data !== null && data.data.length === 0 && (
        <p className="text-center text-sm text-slate-500">
          {view === 'today' ? t.history.emptyToday : t.history.empty}
        </p>
      )}
      {data !== null && data.data.length > 0 && (
        <>
          <ul className="flex flex-col gap-2 text-sm">
            {data.data.map((event) => (
              <li
                key={event.id}
                className="rounded-control border border-slate-100 bg-slate-50 p-3"
              >
                <p className="font-medium text-slate-900">{event.visitorName}</p>
                <p className="text-slate-500">
                  {event.unitLabel} · {t.history.enteredAt}{' '}
                  {formatInTimeZone(event.occurredAt, event.organizationTimezone)}
                </p>
              </li>
            ))}
          </ul>
          <Pagination
            pagination={data.pagination}
            onPageChange={setPage}
            pageLabel={t.history.page}
            ofLabel={t.history.of}
            previousLabel={t.history.previous}
            nextLabel={t.history.next}
          />
        </>
      )}

      <Button type="button" variant="secondary" onClick={onBack}>
        {t.history.backButton}
      </Button>
    </div>
  );
}

/**
 * Every result screen (authorized/entry-confirmed/denied) carries this
 * so a guard glancing at it after the fact still knows unambiguously
 * this was an entry, not just a generic decision.
 */
function EntryTag() {
  return (
    <span className="inline-flex items-center gap-1 self-center rounded-full border border-success-300 bg-success-50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-success-700">
      <ArrowDownToLine size={14} aria-hidden="true" />
      {t.header.entryTag}
    </span>
  );
}

function ResultCardShell({
  tone,
  icon,
  headline,
  children,
}: {
  tone: 'success' | 'danger' | 'neutral';
  icon: ReactNode;
  headline: string;
  children: ReactNode;
}) {
  const tones =
    tone === 'neutral'
      ? {
          border: 'border-slate-200',
          bg: 'bg-white',
          badge: 'bg-slate-100',
          badgeIcon: 'text-slate-700',
          headline: 'text-slate-900',
        }
      : tone === 'success'
        ? {
            border: 'border-success-200',
            bg: 'bg-success-50',
            badge: 'bg-success-500',
            badgeIcon: 'text-white',
            headline: 'text-success-700',
          }
        : {
            border: 'border-danger-200',
            bg: 'bg-danger-50',
            badge: 'bg-danger-600',
            badgeIcon: 'text-white',
            headline: 'text-danger-700',
          };

  return (
    <div
      className={`flex flex-col gap-4 rounded-card border-2 shadow-card ${tones.border} ${tones.bg} p-4`}
    >
      {tone === 'success' && <EntryTag />}
      <div className="flex flex-col items-center gap-2">
        <span
          className={`flex h-14 w-14 items-center justify-center rounded-full ${tones.badge} ${tones.badgeIcon}`}
        >
          {icon}
        </span>
        <p className={`text-center text-headline ${tones.headline}`}>{headline}</p>
      </div>
      {children}
    </div>
  );
}

function ValidityLine({
  validFrom,
  validUntil,
  timezone,
}: {
  validFrom: string;
  validUntil: string;
  timezone: string;
}) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-slate-500">{t.result.validityLabel}</dt>
      <dd className="text-right text-slate-900">
        {formatInTimeZone(validFrom, timezone)} — {formatInTimeZone(validUntil, timezone)}
      </dd>
    </div>
  );
}

function EntryScanResultCard({
  result,
  onConfirm,
  onScanAnother,
  submitting,
}: {
  result: ScanResultDto;
  onConfirm: (body: { identityCheck?: ClientIdentityCheck; reject?: true }) => void;
  onScanAnother: () => void;
  submitting: boolean;
}) {
  const [identityCheck, setIdentityCheck] = useState<ClientIdentityCheck | null>(null);

  if (result.decision !== 'AUTHORIZED') {
    return (
      <DenialCard
        title={result.decision === 'INVALID' ? t.result.invalidTitle : t.result.deniedTitle}
        reasonText={
          result.decision === 'WRONG_ORGANIZATION'
            ? t.result.reasonWrongOrganization
            : result.decision === 'INVALID'
              ? t.result.reasonInvalidToken
              : reasonLabel(result.reason)
        }
        onScanAnother={onScanAnother}
      />
    );
  }

  const canConfirm = !result.identityCheckRequired || identityCheck === 'MATCHED';

  return (
    <ResultCardShell
      tone="neutral"
      icon={<ShieldCheck size={32} />}
      headline={dictionary.experience.eligible}
    >
      <p className="text-center text-sm leading-6 text-slate-500">
        {dictionary.experience.eligibleHint}
      </p>
      <dl className="flex flex-col divide-y divide-slate-200 text-sm">
        <div className="flex justify-between py-2 first:pt-0">
          <dt className="text-slate-500">{t.result.visitorLabel}</dt>
          <dd className="font-medium text-slate-900">{result.visitor?.name}</dd>
        </div>
        <div className="flex justify-between py-2">
          <dt className="text-slate-500">{t.result.destinationLabel}</dt>
          <dd className="font-medium text-slate-900">{result.destination?.label}</dd>
        </div>
        {result.pass && (
          <>
            <div className="flex justify-between py-2">
              <dt className="text-slate-500">{t.result.passTypeLabel}</dt>
              <dd className="text-slate-900">{passTypeLabel(result.pass.type)}</dd>
            </div>
            <div className="py-2">
              <ValidityLine
                validFrom={result.pass.validFrom}
                validUntil={result.pass.validUntil}
                timezone={result.organizationTimezone ?? 'America/Managua'}
              />
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-slate-500">{t.result.remainingUsesLabel}</dt>
              <dd className="text-slate-900">
                {result.pass.remainingUses === null
                  ? t.result.remainingUsesUnlimited
                  : result.pass.remainingUses}
              </dd>
            </div>
            {result.pass.recurrence && (
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">{t.result.recurrenceScheduleLabel}</dt>
                <dd className="text-slate-900">
                  {formatRecurrenceSchedule(
                    result.pass.recurrence,
                    dictionary.shared.daysOfWeekShort,
                  )}
                </dd>
              </div>
            )}
          </>
        )}
        {result.vehiclePlate && (
          <div className="flex justify-between py-2">
            <dt className="text-slate-500">{t.result.vehiclePlateLabel}</dt>
            <dd className="text-slate-900">{result.vehiclePlate}</dd>
          </div>
        )}
        <div className="flex justify-between py-2 last:pb-0">
          <dt className="text-slate-500">{t.result.documentLabel}</dt>
          <dd className="text-right text-slate-900">
            {result.visitor?.document
              ? `${result.visitor.document.type} ••••${result.visitor.document.last4 ?? ''}`
              : t.result.noDocumentNote}
          </dd>
        </div>
      </dl>
      {result.visitor?.document?.verificationStatus === 'SELF_REPORTED' && (
        <p className="text-center text-xs text-warning-700">{t.result.selfReportedNote}</p>
      )}

      {result.identityCheckRequired && (
        <div className="flex flex-col gap-2 border-t border-success-200 pt-3">
          <p className="text-center text-sm text-success-700">{t.result.identityCheckPrompt}</p>
          <Button
            type="button"
            disabled={submitting}
            onClick={() => setIdentityCheck('MATCHED')}
            variant={identityCheck === 'MATCHED' ? 'primary' : 'secondary'}
          >
            {t.result.identityMatchButton}
          </Button>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              disabled={submitting}
              onClick={() => onConfirm({ identityCheck: 'MISMATCH' })}
            >
              {t.result.identityMismatchButton}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              disabled={submitting}
              onClick={() => onConfirm({ identityCheck: 'NOT_PRESENTED' })}
            >
              {t.result.identityNotPresentedButton}
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-success-200 pt-3">
        <Button
          type="button"
          disabled={!canConfirm || submitting}
          onClick={() => onConfirm({ identityCheck: identityCheck ?? undefined })}
        >
          {submitting ? t.result.confirming : t.result.confirmEntryButton}
        </Button>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="danger"
            className="flex-1"
            disabled={submitting}
            onClick={() => onConfirm({ reject: true })}
          >
            {t.result.rejectButton}
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            disabled={submitting}
            onClick={onScanAnother}
          >
            {t.scanner.scanAnother}
          </Button>
        </div>
      </div>
    </ResultCardShell>
  );
}

function EntryOutcomeCard({
  result,
  onScanAnother,
}: {
  result: EntryConfirmationResultDto;
  onScanAnother: () => void;
}) {
  if (result.decision !== 'AUTHORIZED') {
    return (
      <DenialCard
        title={result.decision === 'INVALID' ? t.result.invalidTitle : t.result.deniedTitle}
        reasonText={
          result.decision === 'WRONG_ORGANIZATION'
            ? t.result.reasonWrongOrganization
            : result.decision === 'INVALID'
              ? t.result.reasonInvalidToken
              : reasonLabel(result.reason)
        }
        onScanAnother={onScanAnother}
      />
    );
  }

  return (
    <ResultCardShell
      tone="success"
      icon={<CircleCheck size={32} />}
      headline={t.entrySuccess.title}
    >
      <dl className="flex flex-col divide-y divide-slate-200 text-sm">
        <div className="flex justify-between py-2 first:pt-0">
          <dt className="text-slate-500">{t.result.visitorLabel}</dt>
          <dd className="font-medium text-slate-900">{result.visitor?.name}</dd>
        </div>
        <div className="flex justify-between py-2 last:pb-0">
          <dt className="text-slate-500">{t.result.destinationLabel}</dt>
          <dd className="font-medium text-slate-900">{result.destination?.label}</dd>
        </div>
        {result.event && (
          <div className="flex justify-between py-2 last:pb-0">
            <dt className="text-slate-500">{t.entrySuccess.timestampLabel}</dt>
            <dd className="text-slate-900">
              {formatInTimeZone(
                result.event.occurredAt,
                result.organizationTimezone ?? 'America/Managua',
              )}
            </dd>
          </div>
        )}
      </dl>
      <Button type="button" onClick={onScanAnother}>
        {t.entrySuccess.scanNextButton}
      </Button>
    </ResultCardShell>
  );
}

function DenialCard({
  title,
  reasonText,
  onScanAnother,
}: {
  title: string;
  reasonText: string;
  onScanAnother: () => void;
}) {
  return (
    <ResultCardShell tone="danger" icon={<CircleX size={32} />} headline={title}>
      <p className="text-center text-lg text-danger-700">{reasonText}</p>
      <Button type="button" onClick={onScanAnother}>
        {t.scanner.scanAnother}
      </Button>
    </ResultCardShell>
  );
}
