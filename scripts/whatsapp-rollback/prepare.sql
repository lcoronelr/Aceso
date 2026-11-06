-- Prepare WhatsApp delivery records for rolling back to a release older
-- than migration 20261107000000_bind_whatsapp_consent_and_outcomes.
-- See docs/operations.md "Rolling back past the WhatsApp outcome migration".
--
-- Run ONLY after WhatsApp dispatch is disabled and drained, in one
-- transaction:  psql "$DATABASE_URL" --single-transaction -f prepare.sql
--
-- Goal, checked against the 38e59e9 worker: it resends a row whose status is
-- PENDING or FAILED with attemptCount < 3 (sweep), and its deliverWhatsApp
-- sends for any status except SENT when attemptCount < 3. Older releases
-- also cannot read the SENDING/ACCEPTED/UNKNOWN/CANCELLED values.

-- 1. Keep every WhatsApp delivery record exactly as it is. Fails if an
--    archive already exists, so a second run cannot overwrite originals.
CREATE TABLE whatsapp_rollback_archive AS
  SELECT * FROM notifications WHERE channel = 'WHATSAPP';

-- 2. Accepted by Meta: SENT is the older code's terminal "done" state.
UPDATE notifications
  SET status = 'SENT', "scheduledAt" = NULL
  WHERE channel = 'WHATSAPP' AND status = 'ACCEPTED';

-- 3. Everything else becomes FAILED with the attempt limit already used,
--    so no older worker will ever (re)send it. The original state is kept
--    in failureCode (e.g. ROLLBACK_CANCELLED:NOT_A_MEMBER).
UPDATE notifications
  SET "failureCode" = 'ROLLBACK_' || status::text || COALESCE(':' || "failureCode", ''),
      status = 'FAILED',
      "attemptCount" = GREATEST("attemptCount", 3),
      "scheduledAt" = NULL
  WHERE channel = 'WHATSAPP'
    AND status IN ('PENDING', 'FAILED', 'SENDING', 'UNKNOWN', 'CANCELLED');
