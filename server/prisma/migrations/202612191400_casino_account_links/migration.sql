-- Creator-submitted affiliate account links, verified by staff before performance figures are trusted.
CREATE TABLE "CasinoAccountLink" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "creatorProfileId" TEXT NOT NULL,
  "partnerId" TEXT,
  "opportunityId" TEXT,
  "affiliateId" TEXT NOT NULL,
  "affiliateLink" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewNote" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "CasinoAccountLink_creatorProfileId_fkey" FOREIGN KEY ("creatorProfileId") REFERENCES "CreatorProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CasinoAccountLink_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "CasinoPartner" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CasinoAccountLink_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "SponsorshipOpportunity" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CasinoAccountLink_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CasinoAccountLink_creatorProfileId_affiliateId_key" ON "CasinoAccountLink"("creatorProfileId", "affiliateId");
CREATE INDEX "CasinoAccountLink_status_createdAt_idx" ON "CasinoAccountLink"("status", "createdAt");
CREATE INDEX "CasinoAccountLink_partnerId_idx" ON "CasinoAccountLink"("partnerId");
