-- CreateEnum
CREATE TYPE "AccessEventType" AS ENUM ('ENTRY', 'EXIT', 'DENIED', 'MANUAL_ENTRY', 'MANUAL_EXIT');

-- CreateEnum
CREATE TYPE "AccessDecisionReason" AS ENUM ('IDENTITY_MISMATCH', 'IDENTITY_NOT_PRESENTED', 'PASS_EXPIRED', 'PASS_REVOKED', 'PASS_USED', 'OUTSIDE_VALIDITY', 'VISITOR_BLOCKED', 'GUARD_DENIED', 'OTHER');

-- CreateEnum
CREATE TYPE "IdentityCheckResult" AS ENUM ('NOT_REQUIRED', 'MATCHED', 'MISMATCH', 'NOT_PRESENTED');

-- AlterTable
ALTER TABLE "organization_policies" ADD COLUMN     "requireGateIdentityCheck" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "access_events" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "accessPassId" TEXT,
    "invitationId" TEXT,
    "unitId" TEXT NOT NULL,
    "gateId" TEXT NOT NULL,
    "guardUserId" TEXT,
    "guardMembershipId" TEXT,
    "eventType" "AccessEventType" NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decisionReason" "AccessDecisionReason",
    "identityCheckResult" "IdentityCheckResult",
    "vehiclePlate" TEXT,
    "metadata" JSONB,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "access_events_organizationId_idx" ON "access_events"("organizationId");

-- CreateIndex
CREATE INDEX "access_events_visitorId_idx" ON "access_events"("visitorId");

-- CreateIndex
CREATE INDEX "access_events_accessPassId_idx" ON "access_events"("accessPassId");

-- CreateIndex
CREATE INDEX "access_events_gateId_idx" ON "access_events"("gateId");

-- CreateIndex
CREATE INDEX "access_events_unitId_idx" ON "access_events"("unitId");

-- CreateIndex
CREATE INDEX "access_events_eventType_idx" ON "access_events"("eventType");

-- CreateIndex
CREATE INDEX "access_events_occurredAt_idx" ON "access_events"("occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "access_events_accessPassId_eventType_idempotencyKey_key" ON "access_events"("accessPassId", "eventType", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "visitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_accessPassId_fkey" FOREIGN KEY ("accessPassId") REFERENCES "access_passes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "invitations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_gateId_fkey" FOREIGN KEY ("gateId") REFERENCES "gates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_guardUserId_fkey" FOREIGN KEY ("guardUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_guardMembershipId_fkey" FOREIGN KEY ("guardMembershipId") REFERENCES "organization_memberships"("id") ON DELETE SET NULL ON UPDATE CASCADE;
