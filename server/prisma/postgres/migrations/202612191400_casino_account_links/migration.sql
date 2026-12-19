-- Creator-submitted affiliate account links, verified by staff before performance figures are trusted.
CREATE TABLE "CasinoAccountLink" (
  "id" TEXT NOT NULL,
  "creatorProfileId" TEXT NOT NULL,
  "partnerId" TEXT,
  "opportunityId" TEXT,
  "affiliateId" TEXT NOT NULL,
  "affiliateLink" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewNote" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CasinoAccountLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CasinoAccountLink_creatorProfileId_affiliateId_key" ON "CasinoAccountLink"("creatorProfileId", "affiliateId");
CREATE INDEX "CasinoAccountLink_status_createdAt_idx" ON "CasinoAccountLink"("status", "createdAt");
CREATE INDEX "CasinoAccountLink_partnerId_idx" ON "CasinoAccountLink"("partnerId");

ALTER TABLE "CasinoAccountLink" ADD CONSTRAINT "CasinoAccountLink_creatorProfileId_fkey" FOREIGN KEY ("creatorProfileId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CasinoAccountLink" ADD CONSTRAINT "CasinoAccountLink_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "CasinoPartner"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CasinoAccountLink" ADD CONSTRAINT "CasinoAccountLink_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "SponsorshipOpportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CasinoAccountLink" ADD CONSTRAINT "CasinoAccountLink_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
