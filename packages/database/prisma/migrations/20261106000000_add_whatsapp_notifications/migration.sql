-- Additive only: new nullable/defaulted columns and an index. Rolling back
-- the application leaves these unused; dropping them is optional.
ALTER TABLE "notification_preferences" ADD COLUMN "whatsappEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "whatsappPhoneE164" TEXT,
ADD COLUMN "whatsappConsentAt" TIMESTAMP(3),
ADD COLUMN "whatsappConsentVersion" TEXT;

CREATE INDEX "notifications_channel_status_scheduledAt_idx" ON "notifications"("channel", "status", "scheduledAt");
