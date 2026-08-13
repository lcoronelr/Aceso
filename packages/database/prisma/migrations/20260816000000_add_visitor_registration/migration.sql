-- CreateEnum
CREATE TYPE "VisitorStatus" AS ENUM ('ACTIVE', 'BLOCKED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('CEDULA', 'PASSPORT', 'RESIDENCY_DOCUMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('SELF_REPORTED', 'DOCUMENT_PRESENTED_AT_GATE', 'DOCUMENT_IMAGE_SUBMITTED', 'DOCUMENT_VERIFIED', 'EXTERNAL_VERIFICATION');

-- CreateEnum
CREATE TYPE "ConsentType" AS ENUM ('PRIVACY_NOTICE', 'DATA_PROCESSING');

-- CreateEnum
CREATE TYPE "AccessPassStatus" AS ENUM ('ACTIVE', 'REVOKED', 'USED');

-- AlterTable
ALTER TABLE "invitations" ADD COLUMN     "registeredAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "organization_policies" ADD COLUMN     "requireVisitorDateOfBirth" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "requireVisitorDocument" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "requireVisitorPhone" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "visitors" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "status" "VisitorStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visitors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visitor_identities" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "documentType" "DocumentType" NOT NULL,
    "documentNumberLast4" TEXT,
    "documentLookupHash" TEXT,
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'SELF_REPORTED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visitor_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "invitationId" TEXT NOT NULL,
    "consentType" "ConsentType" NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_passes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invitationId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "status" "AccessPassStatus" NOT NULL DEFAULT 'ACTIVE',
    "tokenHash" TEXT NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "maxUses" INTEGER,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "vehiclePlate" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    "revocationReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "access_passes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "visitors_organizationId_idx" ON "visitors"("organizationId");

-- CreateIndex
CREATE INDEX "visitor_identities_organizationId_idx" ON "visitor_identities"("organizationId");

-- CreateIndex
CREATE INDEX "visitor_identities_visitorId_idx" ON "visitor_identities"("visitorId");

-- CreateIndex
CREATE UNIQUE INDEX "visitor_identities_organizationId_documentLookupHash_key" ON "visitor_identities"("organizationId", "documentLookupHash");

-- CreateIndex
CREATE INDEX "consent_records_organizationId_idx" ON "consent_records"("organizationId");

-- CreateIndex
CREATE INDEX "consent_records_visitorId_idx" ON "consent_records"("visitorId");

-- CreateIndex
CREATE INDEX "consent_records_invitationId_idx" ON "consent_records"("invitationId");

-- CreateIndex
CREATE UNIQUE INDEX "access_passes_invitationId_key" ON "access_passes"("invitationId");

-- CreateIndex
CREATE UNIQUE INDEX "access_passes_tokenHash_key" ON "access_passes"("tokenHash");

-- CreateIndex
CREATE INDEX "access_passes_organizationId_idx" ON "access_passes"("organizationId");

-- CreateIndex
CREATE INDEX "access_passes_visitorId_idx" ON "access_passes"("visitorId");

-- CreateIndex
CREATE INDEX "access_passes_unitId_idx" ON "access_passes"("unitId");

-- CreateIndex
CREATE INDEX "access_passes_status_idx" ON "access_passes"("status");

-- CreateIndex
CREATE INDEX "access_passes_validUntil_idx" ON "access_passes"("validUntil");

-- CreateIndex
CREATE UNIQUE INDEX "access_passes_id_organizationId_key" ON "access_passes"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "visitors" ADD CONSTRAINT "visitors_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visitor_identities" ADD CONSTRAINT "visitor_identities_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visitor_identities" ADD CONSTRAINT "visitor_identities_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "visitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "visitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_passes" ADD CONSTRAINT "access_passes_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_passes" ADD CONSTRAINT "access_passes_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_passes" ADD CONSTRAINT "access_passes_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "visitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_passes" ADD CONSTRAINT "access_passes_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_passes" ADD CONSTRAINT "access_passes_revokedByUserId_fkey" FOREIGN KEY ("revokedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
