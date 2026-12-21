-- v7.5.3 water gauges. Add-only: one new table. FEMA declarations reuse "FeedItem" (v7.5.2).
-- Hand-written (Prisma engine download blocked). Confirm `prisma migrate diff` is empty on a Neon branch first.

-- CreateTable
CREATE TABLE "WaterGauge" (
    "id" TEXT NOT NULL,
    "jurisdictionId" TEXT NOT NULL,
    "monitoringLocationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parameterCode" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "checkedBy" TEXT,
    "checkedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaterGauge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WaterGauge_place_gauge_param_key" ON "WaterGauge"("jurisdictionId", "monitoringLocationId", "parameterCode");

-- AddForeignKey
ALTER TABLE "WaterGauge" ADD CONSTRAINT "WaterGauge_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
