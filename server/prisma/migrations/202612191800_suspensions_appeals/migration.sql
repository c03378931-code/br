-- Timed and permanent account suspensions with creator appeals.
ALTER TABLE "User" ADD COLUMN "suspendedUntil" DATETIME;

CREATE TABLE "AccountSuspension" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "permanent" BOOLEAN NOT NULL DEFAULT false,
  "suspendedUntil" DATETIME,
  "suspendedById" TEXT,
  "liftedAt" DATETIME,
  "liftedById" TEXT,
  "appealStatus" TEXT NOT NULL DEFAULT 'NONE',
  "appealMessage" TEXT,
  "appealCreatedAt" DATETIME,
  "appealReviewNote" TEXT,
  "appealReviewedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "AccountSuspension_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AccountSuspension_suspendedById_fkey" FOREIGN KEY ("suspendedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AccountSuspension_liftedById_fkey" FOREIGN KEY ("liftedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "AccountSuspension_userId_liftedAt_idx" ON "AccountSuspension"("userId", "liftedAt");
CREATE INDEX "AccountSuspension_appealStatus_idx" ON "AccountSuspension"("appealStatus");
