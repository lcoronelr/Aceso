/**
 * Identifiers recorded with every acceptance (ConsentRecord.policyVersion,
 * USER_ACTIVATED audit metadata), so an acceptance can always be traced to
 * the exact wording shown — Decreto 36-2012 Art. 11 puts the burden of
 * proving consent on us. Bump on any wording change, and keep in sync with
 * the version shown in apps/web/src/legal/*.ts.
 */
export const VISITOR_PRIVACY_NOTICE_VERSION = 'aviso-privacidad-2026-10-v1';
export const TERMS_OF_SERVICE_VERSION = 'terminos-servicio-2026-10-v1';
