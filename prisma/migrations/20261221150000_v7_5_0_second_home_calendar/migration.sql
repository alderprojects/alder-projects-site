-- v7.5.0 second-home calendar. ADD-ONLY: creates new tables, indexes and
-- foreign keys; alters and drops nothing that exists.
-- Hand-generated from the schema (Prisma engines were unavailable in the
-- build environment). Before applying, confirm an empty diff on a Neon branch:
--   npx prisma migrate diff --from-migrations prisma/migrations \
--     --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_URL" --script

-- CreateTable
CREATE TABLE "Jurisdiction" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "countyFips" TEXT,
    "townGeoid" TEXT,
    "parentId" TEXT,
    "setsTaxCalendar" BOOLEAN NOT NULL DEFAULT true,
    "coastal" BOOLEAN NOT NULL DEFAULT false,
    "seasonalUnits" INTEGER,
    "coverageBin" TEXT,
    "region" TEXT,
    "officeUrl" TEXT,
    "officePhone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Jurisdiction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlaceSource" (
    "id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "retrievedAt" TIMESTAMP(3) NOT NULL,
    "sha256" TEXT,
    "quoteFound" BOOLEAN,
    "checkerStatus" TEXT NOT NULL DEFAULT 'UNCHECKED',
    "lastCheckedAt" TIMESTAMP(3),

    CONSTRAINT "PlaceSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlaceAnswer" (
    "id" TEXT NOT NULL,
    "jurisdictionId" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "value" TEXT,
    "grade" INTEGER NOT NULL,
    "basis" TEXT,
    "confidence" TEXT,
    "sourceId" TEXT,
    "quote" TEXT,
    "checkedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "backlogMethod" TEXT,
    "backlogExpected" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "loadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlaceAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlaceAnswerHistory" (
    "id" TEXT NOT NULL,
    "answerId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "value" TEXT,
    "grade" INTEGER NOT NULL,
    "supersededAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlaceAnswerHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeadlineRule" (
    "id" TEXT NOT NULL,
    "answerId" TEXT NOT NULL,
    "jurisdictionId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "month" INTEGER,
    "day" INTEGER,
    "rrule" TEXT,
    "nthWeekdayJson" JSONB,
    "windowStart" TEXT,
    "windowEnd" TEXT,
    "relativeTo" TEXT,
    "offsetDays" INTEGER,
    "weekendRule" TEXT NOT NULL DEFAULT 'unknown',
    "year" INTEGER,
    "amountOrPercent" TEXT,
    "appliesTo" TEXT NOT NULL DEFAULT 'all owners',
    "sourceWords" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeadlineRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatePack" (
    "state" TEXT NOT NULL,
    "itemsJson" JSONB NOT NULL,
    "retrievedAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StatePack_pkey" PRIMARY KEY ("state")
);

-- CreateTable
CREATE TABLE "ZipJurisdiction" (
    "zip" TEXT NOT NULL,
    "jurisdictionId" TEXT NOT NULL,
    "share" DOUBLE PRECISION,

    CONSTRAINT "ZipJurisdiction_pkey" PRIMARY KEY ("zip", "jurisdictionId")
);

-- CreateTable
CREATE TABLE "SeasonalNorm" (
    "jurisdictionId" TEXT NOT NULL,
    "frostLastSpring" TEXT,
    "frostFirstFall" TEXT,
    "frostRare" BOOLEAN NOT NULL DEFAULT false,
    "stationId" TEXT,
    "stationName" TEXT,
    "distMi" DOUBLE PRECISION,
    "hurricaneSeason" BOOLEAN NOT NULL DEFAULT false,
    "sourceUrl" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeasonalNorm_pkey" PRIMARY KEY ("jurisdictionId")
);

-- CreateTable
CREATE TABLE "TaskTemplate" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "defJson" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeasonCalendarEntry" (
    "id" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "week" INTEGER NOT NULL,
    "entryJson" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "SeasonCalendarEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerOffer" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "region" TEXT,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "disclosure" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecondHome" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "jurisdictionId" TEXT NOT NULL,
    "nickname" TEXT NOT NULL,
    "isPrimaryResidence" BOOLEAN NOT NULL DEFAULT false,
    "features" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "SecondHome_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vendor" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trade" TEXT NOT NULL,
    "phone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HouseLogEntry" (
    "id" TEXT NOT NULL,
    "secondHomeId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "taskVersion" INTEGER NOT NULL DEFAULT 1,
    "choice" TEXT NOT NULL,
    "extraJson" JSONB,
    "vendorId" TEXT,
    "photoBlobUrl" TEXT,
    "occurredOn" TIMESTAMP(3) NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HouseLogEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NightEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "night" TIMESTAMP(3) NOT NULL,
    "secondHomeId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'owner',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NightEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnswerFeedback" (
    "id" TEXT NOT NULL,
    "answerId" TEXT NOT NULL,
    "userId" TEXT,
    "anonId" TEXT,
    "kind" TEXT NOT NULL,
    "reportedDate" TIMESTAMP(3),
    "reportedWhich" TEXT,
    "reportedUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "AnswerFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResearchAnswer" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "anonId" TEXT,
    "jurisdictionId" TEXT,
    "question" TEXT NOT NULL,
    "choice" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResearchAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecondHomeSubscription" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "seats" INTEGER NOT NULL DEFAULT 1,
    "stripeCustomerId" TEXT,
    "stripeSubscriptionId" TEXT,
    "renewsAt" TIMESTAMP(3),
    "renewalNoticeSentAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SecondHomeSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReminderPreference" (
    "userId" TEXT NOT NULL,
    "leadDays" INTEGER[] DEFAULT ARRAY[30, 7, 1]::INTEGER[],
    "weeklyOn" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReminderPreference_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "DigestSend" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "providerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "contentJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "DigestSend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnswerCorrection" (
    "id" TEXT NOT NULL,
    "answerId" TEXT NOT NULL,
    "oldValue" TEXT,
    "newValue" TEXT,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notifiedAt" TIMESTAMP(3),

    CONSTRAINT "AnswerCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "CalendarToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlaceSource_url_key" ON "PlaceSource"("url");

-- CreateIndex
CREATE UNIQUE INDEX "PlaceAnswer_jurisdictionId_slot_key" ON "PlaceAnswer"("jurisdictionId", "slot");

-- CreateIndex
CREATE UNIQUE INDEX "SeasonCalendarEntry_region_week_version_key" ON "SeasonCalendarEntry"("region", "week", "version");

-- CreateIndex
CREATE UNIQUE INDEX "NightEntry_userId_night_kind_key" ON "NightEntry"("userId", "night", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "SecondHomeSubscription_householdId_key" ON "SecondHomeSubscription"("householdId");

-- CreateIndex
CREATE UNIQUE INDEX "SecondHomeSubscription_stripeSubscriptionId_key" ON "SecondHomeSubscription"("stripeSubscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "DigestSend_userId_kind_periodKey_key" ON "DigestSend"("userId", "kind", "periodKey");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarToken_tokenHash_key" ON "CalendarToken"("tokenHash");

-- CreateIndex
CREATE INDEX "Jurisdiction_state_idx" ON "Jurisdiction"("state");

-- CreateIndex
CREATE INDEX "Jurisdiction_parentId_idx" ON "Jurisdiction"("parentId");

-- CreateIndex
CREATE INDEX "Jurisdiction_coverageBin_idx" ON "Jurisdiction"("coverageBin");

-- CreateIndex
CREATE INDEX "PlaceAnswer_grade_idx" ON "PlaceAnswer"("grade");

-- CreateIndex
CREATE INDEX "PlaceAnswer_expiresAt_idx" ON "PlaceAnswer"("expiresAt");

-- CreateIndex
CREATE INDEX "PlaceAnswerHistory_answerId_version_idx" ON "PlaceAnswerHistory"("answerId", "version");

-- CreateIndex
CREATE INDEX "DeadlineRule_jurisdictionId_idx" ON "DeadlineRule"("jurisdictionId");

-- CreateIndex
CREATE INDEX "DeadlineRule_answerId_idx" ON "DeadlineRule"("answerId");

-- CreateIndex
CREATE INDEX "DeadlineRule_kind_idx" ON "DeadlineRule"("kind");

-- CreateIndex
CREATE INDEX "ZipJurisdiction_jurisdictionId_idx" ON "ZipJurisdiction"("jurisdictionId");

-- CreateIndex
CREATE INDEX "PartnerOffer_category_region_active_idx" ON "PartnerOffer"("category", "region", "active");

-- CreateIndex
CREATE INDEX "SecondHome_householdId_idx" ON "SecondHome"("householdId");

-- CreateIndex
CREATE INDEX "SecondHome_jurisdictionId_idx" ON "SecondHome"("jurisdictionId");

-- CreateIndex
CREATE INDEX "Vendor_householdId_idx" ON "Vendor"("householdId");

-- CreateIndex
CREATE INDEX "HouseLogEntry_secondHomeId_occurredOn_idx" ON "HouseLogEntry"("secondHomeId", "occurredOn");

-- CreateIndex
CREATE INDEX "HouseLogEntry_taskId_idx" ON "HouseLogEntry"("taskId");

-- CreateIndex
CREATE INDEX "NightEntry_householdId_state_night_idx" ON "NightEntry"("householdId", "state", "night");

-- CreateIndex
CREATE INDEX "AnswerFeedback_answerId_kind_idx" ON "AnswerFeedback"("answerId", "kind");

-- CreateIndex
CREATE INDEX "AnswerFeedback_status_createdAt_idx" ON "AnswerFeedback"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ResearchAnswer_question_createdAt_idx" ON "ResearchAnswer"("question", "createdAt");

-- CreateIndex
CREATE INDEX "DigestSend_status_createdAt_idx" ON "DigestSend"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AnswerCorrection_notifiedAt_idx" ON "AnswerCorrection"("notifiedAt");

-- CreateIndex
CREATE INDEX "CalendarToken_userId_idx" ON "CalendarToken"("userId");

-- AddForeignKey
ALTER TABLE "PlaceAnswer" ADD CONSTRAINT "PlaceAnswer_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaceAnswer" ADD CONSTRAINT "PlaceAnswer_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "PlaceSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaceAnswerHistory" ADD CONSTRAINT "PlaceAnswerHistory_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "PlaceAnswer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeadlineRule" ADD CONSTRAINT "DeadlineRule_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "PlaceAnswer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeadlineRule" ADD CONSTRAINT "DeadlineRule_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZipJurisdiction" ADD CONSTRAINT "ZipJurisdiction_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonalNorm" ADD CONSTRAINT "SeasonalNorm_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecondHome" ADD CONSTRAINT "SecondHome_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecondHome" ADD CONSTRAINT "SecondHome_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseLogEntry" ADD CONSTRAINT "HouseLogEntry_secondHomeId_fkey" FOREIGN KEY ("secondHomeId") REFERENCES "SecondHome"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HouseLogEntry" ADD CONSTRAINT "HouseLogEntry_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NightEntry" ADD CONSTRAINT "NightEntry_secondHomeId_fkey" FOREIGN KEY ("secondHomeId") REFERENCES "SecondHome"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnswerFeedback" ADD CONSTRAINT "AnswerFeedback_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "PlaceAnswer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecondHomeSubscription" ADD CONSTRAINT "SecondHomeSubscription_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;
