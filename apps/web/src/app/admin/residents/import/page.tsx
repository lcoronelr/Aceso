'use client';

import { useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Download } from 'lucide-react';
import { Button } from '@acceso/ui';
import type { ResidentImportResultDto, ResidentImportRowDto } from '@acceso/types';
import { useAdminOrganizationId } from '@/lib/admin-org-context';
import { importResidents } from '@/lib/resources';
import { getErrorMessage } from '@/lib/error-messages';
import { getDictionary } from '@/i18n/get-dictionary';

const dictionary = getDictionary();
const t = dictionary.admin.import;

/** Matches the API's request limit (residentImportSchema). */
const MAX_CSV_LENGTH = 90_000;

function changeLabel(row: ResidentImportRowDto): string {
  const unit =
    row.unitAction === 'CREATE' ? t.unitCreate : row.unitAction === 'EXISTS' ? t.unitExists : '';
  const resident = {
    CREATE: t.residentCreate,
    ADD: t.residentAdd,
    LINK: t.residentLink,
    ALREADY_LINKED: t.residentAlready,
  }[row.residentAction ?? 'CREATE'];
  return [unit, row.residentAction ? resident : ''].filter(Boolean).join(' · ');
}

export default function ResidentImportPage() {
  const organizationId = useAdminOrganizationId();
  const [csv, setCsv] = useState<string | null>(null);
  const [preview, setPreview] = useState<ResidentImportResultDto | null>(null);
  const [result, setResult] = useState<ResidentImportResultDto | null>(null);
  const [sendEmails, setSendEmails] = useState(false);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setPreview(null);
    setResult(null);
    setError(null);
    setCsv(null);
    if (!file) return;
    const text = await file.text();
    if (text.length > MAX_CSV_LENGTH) {
      setError(t.fileTooLarge);
      return;
    }
    setCsv(text);
  }

  async function run(dryRun: boolean) {
    if (!csv) return;
    setBusy(true);
    setError(null);
    try {
      const response = await importResidents(organizationId, {
        csv,
        dryRun,
        sendActivationEmails: !dryRun && sendEmails,
      });
      if (dryRun) {
        setPreview(response);
        setResult(null);
      } else {
        setResult(response);
        setPreview(null);
      }
    } catch (err) {
      setError(getErrorMessage(err, dictionary));
    } finally {
      setBusy(false);
    }
  }

  const shown = result ?? preview;
  const fileError = shown?.fileError
    ? {
        MISSING_COLUMNS: t.fileMissingColumns,
        NO_ROWS: t.fileNoRows,
        TOO_MANY_ROWS: t.fileTooManyRows,
      }[shown.fileError]
    : null;
  const changes = preview
    ? preview.totals.unitsCreated + preview.totals.linksCreated + preview.totals.residentsAdded
    : 0;
  const rows = (shown?.rows ?? []).filter((row) => !onlyErrors || row.status === 'ERROR');

  return (
    <div className="max-w-4xl">
      <Link
        href="/admin/residents"
        className="inline-flex min-h-11 items-center gap-1 text-sm text-slate-500 hover:text-slate-700 hover:underline"
      >
        <ArrowLeft size={16} aria-hidden="true" /> {t.back}
      </Link>
      <h1 className="mt-2 text-2xl font-bold text-slate-900">{t.title}</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">{t.intro}</p>

      <section className="mt-6 space-y-4 rounded-card border border-slate-200 bg-white p-5">
        <div>
          {/* Static file (apps/web/public), also imported by the API's integration test. */}
          <a
            href="/plantilla-residentes.csv"
            download
            className="inline-flex min-h-11 items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
          >
            <Download size={16} aria-hidden="true" />
            {t.templateButton}
          </a>
          <p className="mt-2 text-xs leading-5 text-slate-500">{t.templateHint}</p>
        </div>
        <div>
          <label htmlFor="import-file" className="text-sm font-medium text-slate-700">
            {t.fileLabel}
          </label>
          <input
            id="import-file"
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => void chooseFile(event)}
            className="mt-1 block w-full text-sm text-slate-700 file:mr-3 file:min-h-11 file:rounded-control file:border file:border-slate-300 file:bg-white file:px-4 file:text-sm file:font-medium"
          />
        </div>
        <Button type="button" disabled={!csv || busy} onClick={() => void run(true)}>
          {busy && !preview ? t.previewing : t.previewButton}
        </Button>
        {error && (
          <p role="alert" className="text-sm text-danger-700">
            {error}
          </p>
        )}
      </section>

      {shown && (
        <section
          aria-labelledby="import-summary-title"
          className="mt-6 rounded-card border border-slate-200 bg-white p-5"
        >
          <h2 id="import-summary-title" className="font-semibold text-slate-900">
            {result ? t.resultTitle : t.previewTitle}
          </h2>
          {fileError ? (
            <p role="alert" className="mt-3 text-sm text-danger-700">
              {fileError}
            </p>
          ) : (
            <>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                {(
                  [
                    [t.totalsUnits, shown.totals.unitsCreated],
                    [t.totalsResidents, shown.totals.residentsCreated],
                    [t.totalsAdded, shown.totals.residentsAdded],
                    [t.totalsLinks, shown.totals.linksCreated],
                    [t.totalsUnchanged, shown.totals.unchanged],
                    [t.totalsErrors, shown.totals.errors],
                    ...(shown.totals.notProcessed
                      ? ([[t.totalsNotProcessed, shown.totals.notProcessed]] as const)
                      : []),
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="rounded-control bg-slate-50 p-3">
                    <dt className="text-xs text-slate-500">{label}</dt>
                    <dd
                      className={`mt-1 text-xl font-semibold ${label === t.totalsErrors && value > 0 ? 'text-danger-700' : 'text-slate-900'}`}
                    >
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>

              {shown.stoppedAtLine !== undefined && (
                <p
                  role="alert"
                  className="mt-4 rounded-control bg-danger-50 p-3 text-sm text-danger-700"
                >
                  {t.stopped.replace('{line}', String(shown.stoppedAtLine))}
                </p>
              )}

              {result && (
                <div role="status" className="mt-4 space-y-2 text-sm text-slate-700">
                  {result.totals.activationEmailsSent + result.totals.activationEmailsFailed > 0 ? (
                    <p>
                      {t.emailsSent
                        .replace('{sent}', String(result.totals.activationEmailsSent))
                        .replace('{failed}', String(result.totals.activationEmailsFailed))}
                    </p>
                  ) : (
                    result.totals.activationsNeeded > 0 && (
                      <p>
                        {t.emailsPending.replace(
                          '{count}',
                          String(result.totals.activationsNeeded),
                        )}
                      </p>
                    )
                  )}
                  {result.rows.some((row) => row.activationEmail === 'MANUAL') && (
                    <p>
                      {t.manualPrepared.replace(
                        '{count}',
                        String(
                          result.rows.filter((row) => row.activationEmail === 'MANUAL').length,
                        ),
                      )}
                    </p>
                  )}
                  {result.totals.errors > 0 && <p>{t.retryHint}</p>}
                </div>
              )}

              {preview && (
                <div className="mt-5 space-y-3 border-t border-slate-100 pt-4">
                  {preview.totals.activationsNeeded > 0 && (
                    <label className="flex items-start gap-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={sendEmails}
                        onChange={(event) => setSendEmails(event.target.checked)}
                        className="mt-1"
                      />
                      <span>
                        {t.sendEmails.replace('{count}', String(preview.totals.activationsNeeded))}
                        <span className="mt-1 block text-xs text-slate-500">
                          {t.sendEmailsHint}
                        </span>
                      </span>
                    </label>
                  )}
                  {changes === 0 ? (
                    <p className="text-sm text-slate-500">{t.nothingToApply}</p>
                  ) : (
                    <Button type="button" disabled={busy} onClick={() => void run(false)}>
                      {busy ? t.applying : t.applyButton}
                    </Button>
                  )}
                </div>
              )}

              {shown.totals.errors > 0 && (
                <label className="mt-5 flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={onlyErrors}
                    onChange={(event) => setOnlyErrors(event.target.checked)}
                  />
                  {t.onlyErrors}
                </label>
              )}
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[32rem] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th scope="col" className="py-2 pr-3 font-medium">
                        {t.colLine}
                      </th>
                      <th scope="col" className="py-2 pr-3 font-medium">
                        {t.colUnit}
                      </th>
                      <th scope="col" className="py-2 pr-3 font-medium">
                        {t.colChange}
                      </th>
                      <th scope="col" className="py-2 font-medium">
                        {t.colStatus}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((row) => (
                      <tr key={row.line}>
                        <td className="py-2 pr-3 text-slate-500">{row.line}</td>
                        <td className="py-2 pr-3 font-medium text-slate-900">{row.unitCode}</td>
                        <td className="py-2 pr-3 text-slate-700">
                          {changeLabel(row)}
                          {row.activationEmail === 'FAILED' && (
                            <span className="block text-xs text-danger-700">
                              {t.emailFailedRow}
                            </span>
                          )}
                        </td>
                        <td
                          className={`py-2 ${row.status === 'ERROR' ? 'text-danger-700' : 'text-slate-700'}`}
                        >
                          {row.status === 'ERROR'
                            ? t.errors[row.error ?? 'FAILED']
                            : row.status === 'OK'
                              ? t.statusOk
                              : t.statusUnchanged}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
