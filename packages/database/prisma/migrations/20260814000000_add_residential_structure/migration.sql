-- CreateEnum
CREATE TYPE "ActiveStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ResidentRelationshipType" AS ENUM ('OWNER', 'TENANT', 'FAMILY_MEMBER', 'AUTHORIZED_OCCUPANT', 'OTHER');

-- AlterTable
ALTER TABLE "users" ALTER COLUMN "passwordHash" DROP NOT NULL;

-- CreateTable
CREATE TABLE "units" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "building" TEXT,
    "floor" TEXT,
    "unitNumber" TEXT,
    "lotNumber" TEXT,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resident_unit_memberships" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "relationshipType" "ResidentRelationshipType" NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "resident_unit_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gates" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guard_gate_assignments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "gateId" TEXT NOT NULL,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guard_gate_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activation_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "activation_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "units_organizationId_idx" ON "units"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "units_organizationId_code_key" ON "units"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "units_id_organizationId_key" ON "units"("id", "organizationId");

-- CreateIndex
CREATE INDEX "resident_unit_memberships_organizationId_idx" ON "resident_unit_memberships"("organizationId");

-- CreateIndex
CREATE INDEX "resident_unit_memberships_unitId_idx" ON "resident_unit_memberships"("unitId");

-- CreateIndex
CREATE INDEX "resident_unit_memberships_userId_idx" ON "resident_unit_memberships"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "resident_unit_memberships_unitId_userId_key" ON "resident_unit_memberships"("unitId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "resident_unit_memberships_id_organizationId_key" ON "resident_unit_memberships"("id", "organizationId");

-- CreateIndex
CREATE INDEX "gates_organizationId_idx" ON "gates"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "gates_organizationId_code_key" ON "gates"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "gates_id_organizationId_key" ON "gates"("id", "organizationId");

-- CreateIndex
CREATE INDEX "guard_gate_assignments_organizationId_idx" ON "guard_gate_assignments"("organizationId");

-- CreateIndex
CREATE INDEX "guard_gate_assignments_gateId_idx" ON "guard_gate_assignments"("gateId");

-- CreateIndex
CREATE INDEX "guard_gate_assignments_membershipId_idx" ON "guard_gate_assignments"("membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "guard_gate_assignments_membershipId_gateId_key" ON "guard_gate_assignments"("membershipId", "gateId");

-- CreateIndex
CREATE UNIQUE INDEX "guard_gate_assignments_id_organizationId_key" ON "guard_gate_assignments"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "activation_tokens_tokenHash_key" ON "activation_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "activation_tokens_userId_idx" ON "activation_tokens"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "organization_memberships_id_organizationId_key" ON "organization_memberships"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "units" ADD CONSTRAINT "units_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resident_unit_memberships" ADD CONSTRAINT "resident_unit_memberships_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resident_unit_memberships" ADD CONSTRAINT "resident_unit_memberships_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resident_unit_memberships" ADD CONSTRAINT "resident_unit_memberships_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gates" ADD CONSTRAINT "gates_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guard_gate_assignments" ADD CONSTRAINT "guard_gate_assignments_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guard_gate_assignments" ADD CONSTRAINT "guard_gate_assignments_gateId_fkey" FOREIGN KEY ("gateId") REFERENCES "gates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guard_gate_assignments" ADD CONSTRAINT "guard_gate_assignments_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "organization_memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activation_tokens" ADD CONSTRAINT "activation_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

