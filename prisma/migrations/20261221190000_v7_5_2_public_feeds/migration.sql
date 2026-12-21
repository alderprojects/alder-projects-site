-- v7.5.2 public data feeds. Add-only: one new table.
-- Depends on 20261221150000_v7_5_0 ("Jurisdiction").
-- Hand-written (Prisma engine download blocked in the build session).
-- Confirm `prisma migrate diff` is empty on a Neon branch before applying.

-- CreateTable
CREATE TABLE "FeedItem" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "jurisdictionId" TEXT,
    "state" TEXT,
    "publishedAt" TIMESTAMP(3),
    "facts" JSONB NOT NULL,
    "url" TEXT,
    "retrievedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeedItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FeedItem_sourceId_key" ON "FeedItem"("sourceId");

-- CreateIndex
CREATE INDEX "FeedItem_source_publishedAt_idx" ON "FeedItem"("source", "publishedAt");

-- CreateIndex
CREATE INDEX "FeedItem_kind_state_idx" ON "FeedItem"("kind", "state");

-- CreateIndex
CREATE INDEX "FeedItem_jurisdictionId_idx" ON "FeedItem"("jurisdictionId");

-- AddForeignKey
ALTER TABLE "FeedItem" ADD CONSTRAINT "FeedItem_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
