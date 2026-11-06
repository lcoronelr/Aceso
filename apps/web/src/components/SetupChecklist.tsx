'use client';

import Link from 'next/link';
import { CheckCircle2, Circle, ArrowUpRight } from 'lucide-react';
import type { CommunitySetupDto } from '@acceso/types';
import { getDictionary } from '@/i18n/get-dictionary';

const t = getDictionary().admin.setup;

interface Step {
  done: boolean;
  title: string;
  detail: string;
  href: string;
  action: string;
}

/** Steps in order of what a community needs before its first invitation. */
export function setupSteps(setup: CommunitySetupDto): Step[] {
  return [
    {
      done: setup.contactConfigured,
      title: t.settingsTitle,
      detail: t.settingsDetail,
      href: '/admin/settings',
      action: t.settingsAction,
    },
    {
      done: setup.activeGates > 0,
      title: t.gatesTitle,
      detail: t.gatesDetail,
      href: '/admin/gates',
      action: t.gatesAction,
    },
    {
      done: setup.activeUnits > 0,
      title: t.unitsTitle,
      detail: t.unitsDetail,
      href: '/admin/units',
      action: t.unitsAction,
    },
    {
      done: setup.residentsActivated > 0,
      title: t.residentsTitle,
      detail: t.residentsDetail
        .replace('{activated}', String(setup.residentsActivated))
        .replace('{linked}', String(setup.residentsLinked)),
      href: '/admin/residents',
      action: t.residentsAction,
    },
    {
      done: setup.guardsAssigned > 0,
      title: t.guardsTitle,
      detail: t.guardsDetail,
      href: '/admin/guards',
      action: t.guardsAction,
    },
  ];
}

/**
 * Shown on the admin dashboard until the community has its first
 * invitation. Every step is derived from the live configuration
 * (dashboard.setup), so it can never disagree with the setup screens.
 */
export function SetupChecklist({ setup }: { setup: CommunitySetupDto }) {
  const steps = setupSteps(setup);
  const ready = steps.every((step) => step.done);
  if (ready && setup.invitationsCreated > 0) return null;
  const completed = steps.filter((step) => step.done).length;

  return (
    <section
      aria-labelledby="setup-checklist-title"
      className="rounded-card border border-slate-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="setup-checklist-title" className="font-semibold text-slate-900">
          {t.title}
        </h2>
        <p className="text-sm text-slate-500">
          {t.progress.replace('{done}', String(completed)).replace('{total}', String(steps.length))}
        </p>
      </div>
      <ol className="mt-4 divide-y divide-slate-100">
        {steps.map((step) => (
          <li key={step.href} className="flex flex-wrap items-start gap-3 py-3">
            {step.done ? (
              <CheckCircle2 size={20} className="mt-0.5 text-emerald-600" aria-hidden="true" />
            ) : (
              <Circle size={20} className="mt-0.5 text-slate-300" aria-hidden="true" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-900">
                {step.title}
                <span className="sr-only">: {step.done ? t.done : t.pending}</span>
              </p>
              <p className="mt-0.5 text-xs text-slate-500">{step.detail}</p>
            </div>
            {!step.done && (
              <Link
                href={step.href}
                className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-slate-700 hover:text-slate-900"
              >
                {step.action}
                <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            )}
          </li>
        ))}
      </ol>
      <p
        role="status"
        className={`mt-3 rounded-control p-3 text-sm ${ready ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-50 text-slate-600'}`}
      >
        {ready ? t.readyBody : t.notReadyBody}
      </p>
    </section>
  );
}
