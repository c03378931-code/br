-- Staff assignment reasons/auto-assignment, workload availability and follow-up tasks.
ALTER TABLE "StaffAssignment" ADD COLUMN "reason" TEXT;
ALTER TABLE "StaffAssignment" ADD COLUMN "autoAssigned" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "StaffAvailability" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "available" BOOLEAN NOT NULL DEFAULT true,
  "maxActiveWorkload" INTEGER NOT NULL DEFAULT 20,
  "specialisations" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "StaffAvailability_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StaffAvailability_userId_key" ON "StaffAvailability"("userId");

CREATE TABLE "StaffTask" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "assignedToId" TEXT NOT NULL,
  "createdById" TEXT,
  "applicationId" TEXT,
  "opportunityId" TEXT,
  "title" TEXT NOT NULL,
  "notes" TEXT,
  "dueDate" DATETIME NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "completedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL,
  CONSTRAINT "StaffTask_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StaffTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "StaffTask_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StaffTask_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "SponsorshipOpportunity" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "StaffTask_assignedToId_status_dueDate_idx" ON "StaffTask"("assignedToId", "status", "dueDate");
CREATE INDEX "StaffTask_applicationId_idx" ON "StaffTask"("applicationId");
CREATE INDEX "StaffTask_opportunityId_idx" ON "StaffTask"("opportunityId");

-- Exactly one active primary assignee per application. Deactivate any legacy duplicates first.
UPDATE "StaffAssignment" SET "active" = false, "endedAt" = COALESCE("endedAt", CURRENT_TIMESTAMP)
WHERE "active" = true AND "rowid" NOT IN (SELECT MAX("rowid") FROM "StaffAssignment" WHERE "active" = true GROUP BY "applicationId");
CREATE UNIQUE INDEX "StaffAssignment_one_active_per_application" ON "StaffAssignment"("applicationId") WHERE "active" = 1;
