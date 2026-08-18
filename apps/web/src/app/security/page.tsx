'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@acceso/ui';
import type {
  AccessDecisionReason,
  CurrentVisitorDto,
  EntryConfirmationResultDto,
  ExitConfirmationResultDto,
  MyGateDto,
  ScanResultDto,
} from '@acceso/types';
import {
  confirmGateEntry,
  confirmGateExit,
  getGateCurrentVisitors,
  getMyGates,
  scanGate,
} from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { generateIdempotencyKey } from '@/lib/idempotency-key';
import { formatInTimeZone } from '@/lib/timezone';
import { CameraQrScanner } from '@/components/CameraQrScanner';
import { LoadingState } from '@/components/PageStates';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.security;

type Mode = 'ENTRY' | 'EXIT';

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
  | { type: 'entryResult'; result: EntryConfirmationResultDto }
  | { type: 'exitResult'; result: ExitConfirmationResultDto }
  | { type: 'currentVisitors' };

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

function passTypeLabel(type: 'SINGLE_USE' | 'DAY_PASS'): string {
  return type === 'SINGLE_USE'
    ? dictionary.resident.newInvitation.typeSingleUse
    : dictionary.resident.newInvitation.typeDayPass;
}

export default function SecurityScannerPage() {
  const [gates, setGates] = useState<MyGateDto[] | null>(null);
  const [gateId, setGateId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('ENTRY');
  const [screen, setScreen] = useState<Screen>({ type: 'scan' });
  const [manualMode, setManualMode] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const myGates = await getMyGates();
        setGates(myGates);
        if (myGates.length > 0) setGateId(myGates[0]!.gateId);
      } catch {
        setGates([]);
      }
    })();
  }, []);

  function reset() {
    setError(null);
    setScreen({ type: 'scan' });
  }

  async function handleDecode(rawScan: string) {
    const token = extractPassToken(rawScan);
    if (!gateId || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'ENTRY') {
        const result = await scanGate(gateId, token);
        setScreen({
          type: 'scanResult',
          result,
          rawToken: token,
          idempotencyKey: generateIdempotencyKey(),
        });
      } else {
        const result = await confirmGateExit(gateId, token, generateIdempotencyKey());
        setScreen({ type: 'exitResult', result });
      }
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
      setScreen({ type: 'scan' });
    } finally {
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

  async function handleEntryDecision(
    rawToken: string,
    idempotencyKey: string,
    body: { identityCheck?: ClientIdentityCheck; reject?: true },
  ) {
    if (!gateId || submitting) return;
    setSubmitting(true);
    try {
      const result = await confirmGateEntry(gateId, {
        token: rawToken,
        idempotencyKey,
        ...body,
      });
      setScreen({ type: 'entryResult', result });
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setSubmitting(false);
    }
  }

  if (gates === null) {
    return <LoadingState label={t.common.loading} />;
  }

  if (gates.length === 0) {
    return <p className="mt-8 text-center text-sm text-slate-300">{t.gateSelector.noGates}</p>;
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4">
      {gates.length > 1 && (
        <label className="flex flex-col gap-1 text-sm text-slate-300">
          {t.gateSelector.title}
          <select
            value={gateId ?? ''}
            onChange={(event) => {
              setGateId(event.target.value);
              reset();
            }}
            className="rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-white"
          >
            {gates.map((gate) => (
              <option key={gate.gateId} value={gate.gateId}>
                {gate.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {screen.type === 'scan' && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('ENTRY')}
              aria-pressed={mode === 'ENTRY'}
              className={`flex items-center justify-center gap-2 rounded-md border-2 py-3 text-base font-bold uppercase tracking-wide transition-colors ${
                mode === 'ENTRY'
                  ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              <span aria-hidden="true">↓</span>
              {t.header.modeEntry}
            </button>
            <button
              type="button"
              onClick={() => setMode('EXIT')}
              aria-pressed={mode === 'EXIT'}
              className={`flex items-center justify-center gap-2 rounded-md border-2 py-3 text-base font-bold uppercase tracking-wide transition-colors ${
                mode === 'EXIT'
                  ? 'border-amber-400 bg-amber-500 text-slate-950'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              <span aria-hidden="true">↑</span>
              {t.header.modeExit}
            </button>
          </div>

          <div
            className={`rounded-md border px-3 py-2 text-center text-sm font-semibold uppercase tracking-wide ${
              mode === 'ENTRY'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
            }`}
          >
            {mode === 'ENTRY' ? t.header.modeBannerEntry : t.header.modeBannerExit}
          </div>

          <h1 className="text-center text-lg font-bold text-white">{t.scanner.title}</h1>

          <Button
            type="button"
            variant="secondary"
            onClick={() => setScreen({ type: 'currentVisitors' })}
          >
            {t.header.currentVisitorsButton}
          </Button>

          {error && (
            <p
              role="alert"
              className="rounded-md bg-red-950 px-3 py-2 text-center text-sm text-red-300"
            >
              {error}
            </p>
          )}

          {!manualMode && (
            <CameraQrScanner
              onDecode={(data) => void handleDecode(data)}
              cameraNotAvailableLabel={t.scanner.cameraNotAvailable}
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
              <label className="flex flex-col gap-1 text-sm text-slate-300">
                {t.scanner.manualEntryLabel}
                <input
                  autoFocus
                  value={manualToken}
                  onChange={(event) => setManualToken(event.target.value)}
                  className="rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-white"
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
            <Button type="button" variant="secondary" onClick={() => setManualMode(true)}>
              {t.scanner.manualEntryToggle}
            </Button>
          )}
        </div>
      )}

      {screen.type === 'scanResult' && (
        <EntryScanResultCard
          result={screen.result}
          onConfirm={(body) =>
            void handleEntryDecision(screen.rawToken, screen.idempotencyKey, body)
          }
          onScanAnother={reset}
          submitting={submitting}
        />
      )}

      {screen.type === 'entryResult' && (
        <EntryOutcomeCard result={screen.result} onScanAnother={reset} />
      )}

      {screen.type === 'exitResult' && (
        <ExitOutcomeCard result={screen.result} onScanAnother={reset} />
      )}

      {screen.type === 'currentVisitors' && gateId && (
        <CurrentVisitorsCard gateId={gateId} onBack={reset} />
      )}
    </div>
  );
}

function CurrentVisitorsCard({ gateId, onBack }: { gateId: string; onBack: () => void }) {
  const [visitors, setVisitors] = useState<CurrentVisitorDto[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    getGateCurrentVisitors(gateId)
      .then((result) => {
        if (!cancelled) setVisitors(result);
      })
      .catch(() => {
        if (!cancelled) setVisitors([]);
      });
    return () => {
      cancelled = true;
    };
  }, [gateId]);

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-700 bg-slate-900 p-4">
      <h2 className="text-center text-lg font-bold text-white">{t.currentVisitors.title}</h2>

      {visitors === null && <LoadingState label={t.common.loading} />}
      {visitors !== null && visitors.length === 0 && (
        <p className="text-center text-sm text-slate-400">{t.currentVisitors.empty}</p>
      )}
      {visitors !== null && visitors.length > 0 && (
        <ul className="flex flex-col gap-2 text-sm">
          {visitors.map((visitor) => (
            <li
              key={`${visitor.visitorId}-${visitor.enteredAt}`}
              className="rounded-md bg-slate-800 p-3"
            >
              <p className="font-medium text-white">{visitor.visitorName}</p>
              <p className="text-slate-400">
                {visitor.unitLabel} · {t.currentVisitors.enteredAt}{' '}
                {formatInTimeZone(visitor.enteredAt, visitor.organizationTimezone)}
              </p>
            </li>
          ))}
        </ul>
      )}

      <Button type="button" variant="secondary" onClick={onBack}>
        {t.currentVisitors.backButton}
      </Button>
    </div>
  );
}

/**
 * Every result screen (authorized/entry-confirmed/exit-confirmed/denied)
 * carries this so a guard glancing at it after the fact - not just while
 * choosing the mode beforehand - still knows unambiguously which action
 * it represents. Entry is always emerald, exit is always amber,
 * everywhere in the app; denial stays red regardless (color still means
 * "stop"), with the tag clarifying which action was attempted.
 */
function ModeTag({ mode }: { mode: Mode }) {
  const isEntry = mode === 'ENTRY';
  return (
    <span
      className={`inline-flex items-center gap-1 self-center rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-wide ${
        isEntry
          ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
          : 'border-amber-400 bg-amber-500/15 text-amber-300'
      }`}
    >
      <span aria-hidden="true">{isEntry ? '↓' : '↑'}</span>
      {isEntry ? t.header.modeTagEntry : t.header.modeTagExit}
    </span>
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
      <dt className="text-slate-400">{t.result.validityLabel}</dt>
      <dd className="text-right text-white">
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
        mode="ENTRY"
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
    <div className="flex flex-col gap-4 rounded-lg border-4 border-emerald-500 bg-emerald-950 p-4">
      <ModeTag mode="ENTRY" />
      <p className="text-center text-3xl font-extrabold text-emerald-400">
        ✓ {t.result.authorizedTitle}
      </p>

      <dl className="flex flex-col gap-2 text-sm">
        <div className="flex justify-between">
          <dt className="text-slate-400">{t.result.visitorLabel}</dt>
          <dd className="font-medium text-white">{result.visitor?.name}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-400">{t.result.destinationLabel}</dt>
          <dd className="font-medium text-white">{result.destination?.label}</dd>
        </div>
        {result.pass && (
          <>
            <div className="flex justify-between">
              <dt className="text-slate-400">{t.result.passTypeLabel}</dt>
              <dd className="text-white">{passTypeLabel(result.pass.type)}</dd>
            </div>
            <ValidityLine
              validFrom={result.pass.validFrom}
              validUntil={result.pass.validUntil}
              timezone={result.organizationTimezone ?? 'America/Managua'}
            />
            <div className="flex justify-between">
              <dt className="text-slate-400">{t.result.remainingUsesLabel}</dt>
              <dd className="text-white">
                {result.pass.remainingUses === null
                  ? t.result.remainingUsesUnlimited
                  : result.pass.remainingUses}
              </dd>
            </div>
          </>
        )}
        {result.vehiclePlate && (
          <div className="flex justify-between">
            <dt className="text-slate-400">{t.result.vehiclePlateLabel}</dt>
            <dd className="text-white">{result.vehiclePlate}</dd>
          </div>
        )}
        <div className="flex justify-between">
          <dt className="text-slate-400">{t.result.documentLabel}</dt>
          <dd className="text-right text-white">
            {result.visitor?.document
              ? `${result.visitor.document.type} ••••${result.visitor.document.last4 ?? ''}`
              : t.result.noDocumentNote}
          </dd>
        </div>
      </dl>
      {result.visitor?.document?.verificationStatus === 'SELF_REPORTED' && (
        <p className="text-center text-xs text-amber-300">{t.result.selfReportedNote}</p>
      )}

      {result.identityCheckRequired && (
        <div className="flex flex-col gap-2 border-t border-emerald-800 pt-3">
          <p className="text-center text-sm text-emerald-200">{t.result.identityCheckPrompt}</p>
          <Button
            type="button"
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

      <div className="flex flex-col gap-2 border-t border-emerald-800 pt-3">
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
          <Button type="button" variant="secondary" className="flex-1" onClick={onScanAnother}>
            {t.scanner.scanAnother}
          </Button>
        </div>
      </div>
    </div>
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
        mode="ENTRY"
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
    <div className="flex flex-col gap-4 rounded-lg border-4 border-emerald-500 bg-emerald-950 p-4">
      <ModeTag mode="ENTRY" />
      <p className="text-center text-3xl font-extrabold text-emerald-400">
        ✓ {t.entrySuccess.title}
      </p>
      <dl className="flex flex-col gap-2 text-sm">
        <div className="flex justify-between">
          <dt className="text-slate-400">{t.result.visitorLabel}</dt>
          <dd className="font-medium text-white">{result.visitor?.name}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-400">{t.result.destinationLabel}</dt>
          <dd className="font-medium text-white">{result.destination?.label}</dd>
        </div>
        {result.event && (
          <div className="flex justify-between">
            <dt className="text-slate-400">{t.entrySuccess.timestampLabel}</dt>
            <dd className="text-white">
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
    </div>
  );
}

function ExitOutcomeCard({
  result,
  onScanAnother,
}: {
  result: ExitConfirmationResultDto;
  onScanAnother: () => void;
}) {
  if (result.decision !== 'CONFIRMED') {
    const reasonText =
      result.decision === 'NOT_INSIDE'
        ? t.result.reasonNotInside
        : result.decision === 'WRONG_ORGANIZATION'
          ? t.result.reasonWrongOrganization
          : t.result.reasonInvalidToken;
    return (
      <DenialCard
        mode="EXIT"
        title={t.result.deniedTitle}
        reasonText={reasonText}
        onScanAnother={onScanAnother}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4 rounded-lg border-4 border-amber-500 bg-amber-950 p-4">
      <ModeTag mode="EXIT" />
      <p className="text-center text-3xl font-extrabold text-amber-400">✓ {t.exitSuccess.title}</p>
      <dl className="flex flex-col gap-2 text-sm">
        <div className="flex justify-between">
          <dt className="text-slate-400">{t.result.visitorLabel}</dt>
          <dd className="font-medium text-white">{result.visitor?.name}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-400">{t.result.destinationLabel}</dt>
          <dd className="font-medium text-white">{result.destination?.label}</dd>
        </div>
      </dl>
      <Button type="button" onClick={onScanAnother}>
        {t.exitSuccess.scanNextButton}
      </Button>
    </div>
  );
}

function DenialCard({
  mode,
  title,
  reasonText,
  onScanAnother,
}: {
  mode: Mode;
  title: string;
  reasonText: string;
  onScanAnother: () => void;
}) {
  return (
    <div className="flex flex-col gap-4 rounded-lg border-4 border-red-600 bg-red-950 p-4">
      <ModeTag mode={mode} />
      <p className="text-center text-3xl font-extrabold text-red-400">✕ {title}</p>
      <p className="text-center text-lg text-red-200">{reasonText}</p>
      <Button type="button" onClick={onScanAnother}>
        {t.scanner.scanAnother}
      </Button>
    </div>
  );
}
