-- Product decision: everyday resident notifications move to WhatsApp
-- (not yet implemented) instead of email. Email remains only for
-- account activation, which never wrote Notification rows in the first
-- place (ProvisioningService calls EmailNotificationProvider directly).
-- Delete any existing EMAIL-channel rows first so the enum swap below
-- never hits a value it no longer has.
DELETE FROM "notifications" WHERE "channel" = 'EMAIL';

-- AlterEnum
BEGIN;
CREATE TYPE "NotificationChannel_new" AS ENUM ('IN_APP', 'WHATSAPP');
ALTER TABLE "notifications" ALTER COLUMN "channel" TYPE "NotificationChannel_new" USING ("channel"::text::"NotificationChannel_new");
ALTER TYPE "NotificationChannel" RENAME TO "NotificationChannel_old";
ALTER TYPE "NotificationChannel_new" RENAME TO "NotificationChannel";
DROP TYPE "public"."NotificationChannel_old";
COMMIT;

-- AlterTable
ALTER TABLE "notification_preferences" DROP COLUMN "emailEnabled";
