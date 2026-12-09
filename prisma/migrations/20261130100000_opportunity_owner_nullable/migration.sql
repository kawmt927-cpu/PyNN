-- AlterTable: 商机负责人可空（公海池）
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Opportunity" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "customerId" TEXT,
    "ownerId" TEXT,
    "expectedAmount" DECIMAL NOT NULL,
    "expectedCloseDate" DATETIME NOT NULL,
    "stage" TEXT NOT NULL,
    "grade" TEXT,
    "requirementDesc" TEXT,
    "winProbability" INTEGER,
    "competitor" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NOT_SIGNED',
    "amountLocked" BOOLEAN NOT NULL DEFAULT false,
    "abandonReason" TEXT,
    "abandonNote" TEXT,
    "notes" TEXT,
    "confirmStatus" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "confirmedAt" DATETIME,
    "confirmedById" TEXT,
    "confirmRejectReason" TEXT,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Opportunity_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Opportunity_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Opportunity_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Opportunity_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Opportunity" ("id", "title", "customerId", "ownerId", "expectedAmount", "expectedCloseDate", "stage", "grade", "requirementDesc", "winProbability", "competitor", "status", "amountLocked", "abandonReason", "abandonNote", "notes", "confirmStatus", "confirmedAt", "confirmedById", "confirmRejectReason", "createdById", "createdAt", "updatedAt")
SELECT "id", "title", "customerId", "ownerId", "expectedAmount", "expectedCloseDate", "stage", "grade", "requirementDesc", "winProbability", "competitor", "status", "amountLocked", "abandonReason", "abandonNote", "notes", "confirmStatus", "confirmedAt", "confirmedById", "confirmRejectReason", "createdById", "createdAt", "updatedAt" FROM "Opportunity";
DROP TABLE "Opportunity";
ALTER TABLE "new_Opportunity" RENAME TO "Opportunity";
CREATE INDEX "Opportunity_ownerId_idx" ON "Opportunity"("ownerId");
CREATE INDEX "Opportunity_customerId_idx" ON "Opportunity"("customerId");
CREATE INDEX "Opportunity_status_idx" ON "Opportunity"("status");
CREATE INDEX "Opportunity_stage_idx" ON "Opportunity"("stage");
CREATE INDEX "Opportunity_grade_idx" ON "Opportunity"("grade");
CREATE INDEX "Opportunity_confirmStatus_createdAt_idx" ON "Opportunity"("confirmStatus", "createdAt");
CREATE INDEX "Opportunity_customerId_confirmStatus_idx" ON "Opportunity"("customerId", "confirmStatus");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
