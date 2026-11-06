-- Optional, after rolling FORWARD again to a release that includes
-- 20261107000000_bind_whatsapp_consent_and_outcomes, with WhatsApp still
-- disabled. Restores the original outcome labels for operator visibility
-- without making anything sendable again:
-- - ACCEPTED, UNKNOWN, CANCELLED come back as they were (none is ever sent);
-- - an attempt that was in flight (SENDING) becomes UNKNOWN;
-- - rows that were PENDING/FAILED stay FAILED with the attempt limit used.
--   psql "$DATABASE_URL" --single-transaction -f restore-after-roll-forward.sql

UPDATE notifications n
  SET status = CASE WHEN a.status = 'SENDING' THEN 'UNKNOWN'::"NotificationStatus" ELSE a.status END,
      "failureCode" = CASE WHEN a.status = 'SENDING' THEN 'OUTCOME_NOT_RECORDED' ELSE a."failureCode" END,
      "scheduledAt" = NULL
  FROM whatsapp_rollback_archive a
  WHERE n.id = a.id AND a.status IN ('ACCEPTED', 'UNKNOWN', 'CANCELLED', 'SENDING');
