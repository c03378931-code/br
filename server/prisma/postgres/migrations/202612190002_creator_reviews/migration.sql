-- Creator reviews are private until staff approve them; no fixture testimonials are seeded.
CREATE TABLE "CreatorReview" (
  "id" TEXT NOT NULL,
  "creatorUserId" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "rating" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "moderationNote" TEXT,
  "moderatedById" TEXT,
  "moderatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreatorReview_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CreatorReview_creatorUserId_key" ON "CreatorReview"("creatorUserId");
CREATE INDEX "CreatorReview_status_createdAt_idx" ON "CreatorReview"("status", "createdAt");

ALTER TABLE "CreatorReview" ADD CONSTRAINT "CreatorReview_creatorUserId_fkey" FOREIGN KEY ("creatorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CreatorReview" ADD CONSTRAINT "CreatorReview_moderatedById_fkey" FOREIGN KEY ("moderatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
