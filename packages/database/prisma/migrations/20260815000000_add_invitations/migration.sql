-- CreateEnum
CREATE TYPE "InvitationType" AS ENUM ('SINGLE_USE', 'DAY_PASS', 'MULTI_USE', 'DATE_RANGE', 'RECURRING', 'DELIVERY', 'EVENT', 'SERVICE_WORKER');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING_REGISTRATION', 'REGISTERED', 'REVOKED');

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'America/Managua';

-- CreateTable
CREATE TABLE "organization_policies" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "maxInvitationDurationHours" INTEGER NOT NULL DEFAULT 24,
    "maxFutureInvitationDays" INTEGER NOT NULL DEFAULT 14,
    "allowResidentVehiclePlate" BOOLEAN NOT NULL DEFAULT true,
    "allowDayPass" BOOLEAN NOT NULL DEFAULT true,
    "maxActiveInvitationsPerResident" INTEGER NOT NULL DEFAULT 20,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organization_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "visitorName" TEXT NOT NULL,
    "visitorPhone" TEXT,
    "vehiclePlate" TEXT,
    "type" "InvitationType" NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING_REGISTRATION',
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "maxUses" INTEGER,
    "registrationTokenHash" TEXT NOT NULL,
    "registrationTokenExpiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    "revocationReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organization_policies_organizationId_key" ON "organization_policies"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_registrationTokenHash_key" ON "invitations"("registrationTokenHash");

-- CreateIndex
CREATE INDEX "invitations_organizationId_idx" ON "invitations"("organizationId");

-- CreateIndex
CREATE INDEX "invitations_unitId_idx" ON "invitations"("unitId");

-- CreateIndex
CREATE INDEX "invitations_createdByUserId_idx" ON "invitations"("createdByUserId");

-- CreateIndex
CREATE INDEX "invitations_status_idx" ON "invitations"("status");

-- CreateIndex
CREATE INDEX "invitations_validFrom_idx" ON "invitations"("validFrom");

-- CreateIndex
CREATE INDEX "invitations_validUntil_idx" ON "invitations"("validUntil");

-- CreateIndex
CREATE INDEX "invitations_createdAt_idx" ON "invitations"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_id_organizationId_key" ON "invitations"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "organization_policies" ADD CONSTRAINT "organization_policies_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_revokedByUserId_fkey" FOREIGN KEY ("revokedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
