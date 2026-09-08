-- AlterEnum
ALTER TYPE "AccessDecisionReason" ADD VALUE 'OUTSIDE_RECURRING_SCHEDULE';

-- AlterTable
ALTER TABLE "access_passes" ADD COLUMN     "recurrenceRuleId" TEXT;

-- AlterTable
ALTER TABLE "invitations" ADD COLUMN     "recurrenceRuleId" TEXT;

-- AlterTable
ALTER TABLE "organization_policies" ADD COLUMN     "allowRecurringAccess" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "maxRecurringDurationDays" INTEGER NOT NULL DEFAULT 90,
ADD COLUMN     "maxRecurringVisitsCap" INTEGER NOT NULL DEFAULT 500;

-- CreateTable
CREATE TABLE "recurrence_rules" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "daysOfWeek" INTEGER[],
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "maxVisits" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recurrence_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recurrence_rules_organizationId_idx" ON "recurrence_rules"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "access_passes_recurrenceRuleId_key" ON "access_passes"("recurrenceRuleId");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_recurrenceRuleId_key" ON "invitations"("recurrenceRuleId");

-- AddForeignKey
ALTER TABLE "recurrence_rules" ADD CONSTRAINT "recurrence_rules_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_recurrenceRuleId_fkey" FOREIGN KEY ("recurrenceRuleId") REFERENCES "recurrence_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_passes" ADD CONSTRAINT "access_passes_recurrenceRuleId_fkey" FOREIGN KEY ("recurrenceRuleId") REFERENCES "recurrence_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

