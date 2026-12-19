-- Timed and permanent account suspensions with creator appeals.
ALTER TABLE "User" ADD COLUMN "suspendedUntil" TIMESTAMP(3);

CREATE TABLE "AccountSuspension" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "permanent" BOOLEAN NOT NULL DEFAULT false,
  "suspendedUntil" TIMESTAMP(3),
  "suspendedById" TEXT,
  "liftedAt" TIMESTAMP(3),
  "liftedById" TEXT,
  "appealStatus" TEXT NOT NULL DEFAULT 'NONE',
  "appealMessage" TEXT,
  "appealCreatedAt" TIMESTAMP(3),
  "appealReviewNote" TEXT,
  "appealReviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AccountSuspension_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AccountSuspension_userId_liftedAt_idx" ON "AccountSuspension"("userId", "liftedAt");
CREATE INDEX "AccountSuspension_appealStatus_idx" ON "AccountSuspension"("appealStatus");

ALTER TABLE "AccountSuspension" ADD CONSTRAINT "AccountSuspension_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AccountSuspension" ADD CONSTRAINT "AccountSuspension_suspendedById_fkey" FOREIGN KEY ("suspendedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AccountSuspension" ADD CONSTRAINT "AccountSuspension_liftedById_fkey" FOREIGN KEY ("liftedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
