-- Affiliate performance figures reported by casino operators. No sample metrics are seeded.
CREATE TABLE "AffiliatePerformanceReport" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "opportunityId" TEXT NOT NULL,
  "periodStart" DATETIME NOT NULL,
  "periodEnd" DATETIME NOT NULL,
  "source" TEXT NOT NULL,
  "signups" INTEGER NOT NULL DEFAULT 0,
  "firstTimeDepositors" INTEGER NOT NULL DEFAULT 0,
  "depositsCents" INTEGER NOT NULL DEFAULT 0,
  "wageredCents" INTEGER NOT NULL DEFAULT 0,
  "netRevenueCents" INTEGER NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "notes" TEXT,
  "recordedById" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "AffiliatePerformanceReport_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "SponsorshipOpportunity" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AffiliatePerformanceReport_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AffiliatePerformanceReport_opportunityId_periodStart_periodEnd_key" ON "AffiliatePerformanceReport"("opportunityId", "periodStart", "periodEnd");
CREATE INDEX "AffiliatePerformanceReport_opportunityId_periodEnd_idx" ON "AffiliatePerformanceReport"("opportunityId", "periodEnd");
