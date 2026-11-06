-- Read-only checks after prepare.sql (and before rolling back).
-- Both counts must be 0.

-- Rows the 38e59e9 worker could still send (its sweep and deliverWhatsApp gate).
SELECT count(*) AS sendable_by_older_worker
  FROM notifications
  WHERE channel = 'WHATSAPP' AND status <> 'SENT' AND "attemptCount" < 3;

-- Rows holding status values older releases cannot read.
SELECT count(*) AS unreadable_by_older_release
  FROM notifications
  WHERE status NOT IN ('PENDING', 'SENT', 'FAILED');
