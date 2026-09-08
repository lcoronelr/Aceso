-- CreateTable
CREATE TABLE "vehicles" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "plate" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visitor_vehicles" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visitor_vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resident_vehicles" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resident_vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vehicles_organizationId_idx" ON "vehicles"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_organizationId_plate_key" ON "vehicles"("organizationId", "plate");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_id_organizationId_key" ON "vehicles"("id", "organizationId");

-- CreateIndex
CREATE INDEX "visitor_vehicles_organizationId_idx" ON "visitor_vehicles"("organizationId");

-- CreateIndex
CREATE INDEX "visitor_vehicles_vehicleId_idx" ON "visitor_vehicles"("vehicleId");

-- CreateIndex
CREATE INDEX "visitor_vehicles_visitorId_idx" ON "visitor_vehicles"("visitorId");

-- CreateIndex
CREATE UNIQUE INDEX "visitor_vehicles_vehicleId_visitorId_key" ON "visitor_vehicles"("vehicleId", "visitorId");

-- CreateIndex
CREATE UNIQUE INDEX "visitor_vehicles_id_organizationId_key" ON "visitor_vehicles"("id", "organizationId");

-- CreateIndex
CREATE INDEX "resident_vehicles_organizationId_idx" ON "resident_vehicles"("organizationId");

-- CreateIndex
CREATE INDEX "resident_vehicles_vehicleId_idx" ON "resident_vehicles"("vehicleId");

-- CreateIndex
CREATE INDEX "resident_vehicles_userId_idx" ON "resident_vehicles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "resident_vehicles_vehicleId_userId_key" ON "resident_vehicles"("vehicleId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "resident_vehicles_id_organizationId_key" ON "resident_vehicles"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visitor_vehicles" ADD CONSTRAINT "visitor_vehicles_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visitor_vehicles" ADD CONSTRAINT "visitor_vehicles_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visitor_vehicles" ADD CONSTRAINT "visitor_vehicles_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "visitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resident_vehicles" ADD CONSTRAINT "resident_vehicles_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resident_vehicles" ADD CONSTRAINT "resident_vehicles_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resident_vehicles" ADD CONSTRAINT "resident_vehicles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
