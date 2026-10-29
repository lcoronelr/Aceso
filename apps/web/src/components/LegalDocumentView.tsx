import Link from 'next/link';
import type { LegalDocument } from '@/legal/types';

export function LegalDocumentView({ document }: { document: LegalDocument }) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      <article className="rounded-card border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-bold text-slate-900">{document.title}</h1>
        <p className="mt-2 text-xs text-slate-500">
          Vigente desde {document.effectiveDate} · Versión {document.version}
        </p>
        <p className="mt-6 text-sm leading-relaxed text-slate-700">{document.intro}</p>
        {document.sections.map((section, index) => (
          <section key={section.heading} className="mt-6">
            <h2 className="text-base font-semibold text-slate-900">
              {index + 1}. {section.heading}
            </h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph} className="mt-2 text-sm leading-relaxed text-slate-700">
                {paragraph}
              </p>
            ))}
            {section.bullets && (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
                {section.bullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
        <nav className="mt-8 flex flex-wrap gap-4 border-t border-slate-100 pt-4 text-sm">
          <Link href="/privacidad" className="text-slate-700 underline">
            Aviso de privacidad
          </Link>
          <Link href="/terminos" className="text-slate-700 underline">
            Términos de servicio
          </Link>
        </nav>
      </article>
    </main>
  );
}
