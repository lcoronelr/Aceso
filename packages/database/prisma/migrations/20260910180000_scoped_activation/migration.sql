ALTER TABLE "activation_tokens" ADD COLUMN "membershipId" TEXT,
ADD COLUMN "revokedAt" TIMESTAMP(3),
ADD COLUMN "deliveryStatus" TEXT NOT NULL DEFAULT 'PENDING',
ADD COLUMN "deliveryError" TEXT,
ADD COLUMN "sentAt" TIMESTAMP(3);
ALTER TABLE "activation_tokens" ADD CONSTRAINT "activation_tokens_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "organization_memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "activation_tokens_membershipId_createdAt_idx" ON "activation_tokens"("membershipId", "createdAt");
-- Unscoped links must be reissued by the original community after migration.
UPDATE "activation_tokens" SET "revokedAt" = CURRENT_TIMESTAMP WHERE "usedAt" IS NULL;
