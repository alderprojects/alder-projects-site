-- v7.5.1 second-home weather. Add-only: two new tables, nothing existing changed.
-- Depends on 20261221150000_v7_5_0_second_home_calendar ("Jurisdiction").
-- Written by hand (the Prisma engine could not be downloaded in the build
-- session). Before applying, run `prisma migrate diff` on a Neon branch and
-- confirm it is empty against schema.prisma.

-- CreateTable
CREATE TABLE "WeatherPoint" (
    "jurisdictionId" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lon" DOUBLE PRECISION NOT NULL,
    "pointBasis" TEXT NOT NULL DEFAULT 'county_centroid',
    "gridId" TEXT,
    "gridX" INTEGER,
    "gridY" INTEGER,
    "forecastZone" TEXT,
    "countyZone" TEXT,
    "timeZone" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "firstFreezeSeason" INTEGER,
    "firstFreezeLowF" INTEGER,
    "firstFreezeDay" TEXT,
    "firstFreezeUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeatherPoint_pkey" PRIMARY KEY ("jurisdictionId")
);

-- CreateTable
CREATE TABLE "WeatherSnapshot" (
    "id" TEXT NOT NULL,
    "jurisdictionId" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issuedAt" TIMESTAMP(3),
    "lowF" INTEGER,
    "highF" INTEGER,
    "watch" JSONB NOT NULL,
    "severeAlertIds" TEXT[],
    "alertEmailSent" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "WeatherSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WeatherSnapshot_jurisdictionId_fetchedAt_idx" ON "WeatherSnapshot"("jurisdictionId", "fetchedAt");

-- AddForeignKey
ALTER TABLE "WeatherPoint" ADD CONSTRAINT "WeatherPoint_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeatherSnapshot" ADD CONSTRAINT "WeatherSnapshot_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
