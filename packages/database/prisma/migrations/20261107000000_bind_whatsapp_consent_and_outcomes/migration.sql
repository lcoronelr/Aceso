-- WhatsApp delivery outcomes: honest states for in-flight, accepted (not
-- delivered), ambiguous, and cancelled attempts.
ALTER TYPE "NotificationStatus" ADD VALUE 'SENDING';
ALTER TYPE "NotificationStatus" ADD VALUE 'ACCEPTED';
ALTER TYPE "NotificationStatus" ADD VALUE 'UNKNOWN';
ALTER TYPE "NotificationStatus" ADD VALUE 'CANCELLED';

ALTER TABLE "notifications" ADD COLUMN "providerMessageId" TEXT,
ADD COLUMN "destinationConsentAt" TIMESTAMP(3);

-- Consent is now bound to the number it was given for.
ALTER TABLE "notification_preferences" ADD COLUMN "whatsappConsentPhoneE164" TEXT;

-- Existing opt-ins cannot prove which number they consented to (a
-- phone-only update used to keep the old consent), so they must
-- reconfirm. WhatsApp has never been enabled in a deployment, so this is
-- expected to affect no rows; it is here so that stays true.
UPDATE "notification_preferences" SET "whatsappEnabled" = false WHERE "whatsappEnabled" = true;
