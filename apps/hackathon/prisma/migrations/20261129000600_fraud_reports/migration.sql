-- CreateEnum
CREATE TYPE "ReportSubject" AS ENUM ('COMPANY', 'RECRUITER', 'CANDIDATE', 'DOMAIN', 'EMAIL', 'PHONE', 'UPI', 'DOCUMENT');

-- CreateEnum
CREATE TYPE "ReportCategory" AS ENUM ('FEE_DEMAND', 'IMPERSONATION', 'FORGED_LETTER', 'FAKE_RECRUITER', 'OTHER');

-- CreateEnum
CREATE TYPE "InvestigationStatus" AS ENUM ('SUBMITTED', 'UNDER_INVESTIGATION', 'AWAITING_RESPONSE', 'BLACKLISTED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "BlacklistStatus" AS ENUM ('ACTIVE', 'REVOKED_ON_APPEAL');

-- CreateEnum
CREATE TYPE "AppealStatus" AS ENUM ('PENDING', 'UPHELD', 'OVERTURNED');

-- CreateTable
CREATE TABLE "Investigation" (
    "id" TEXT NOT NULL,
    "subjectType" "ReportSubject" NOT NULL,
    "subjectRef" TEXT NOT NULL,
    "subjectLabel" TEXT NOT NULL,
    "status" "InvestigationStatus" NOT NULL DEFAULT 'SUBMITTED',
    "assignedAdminId" TEXT,
    "responseDueAt" TIMESTAMP(3),
    "responseSkipReason" TEXT,
    "decisionReason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Investigation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FraudReport" (
    "id" TEXT NOT NULL,
    "investigationId" TEXT NOT NULL,
    "reporterId" TEXT,
    "reporterEmail" TEXT,
    "category" "ReportCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "offerId" TEXT,
    "evidenceSha256" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FraudReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubjectResponse" (
    "id" TEXT NOT NULL,
    "investigationId" TEXT NOT NULL,
    "responderId" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubjectResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BlacklistApproval" (
    "id" TEXT NOT NULL,
    "investigationId" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BlacklistApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BlacklistEntry" (
    "id" TEXT NOT NULL,
    "investigationId" TEXT NOT NULL,
    "subjectType" "ReportSubject" NOT NULL,
    "subjectRef" TEXT NOT NULL,
    "publicLabel" TEXT NOT NULL,
    "category" "ReportCategory" NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "BlacklistStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BlacklistEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Appeal" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "appellantId" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "status" "AppealStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decisionReason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Appeal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Investigation_subjectType_subjectRef_status_idx" ON "Investigation"("subjectType", "subjectRef", "status");

-- CreateIndex
CREATE INDEX "Investigation_status_createdAt_idx" ON "Investigation"("status", "createdAt");

-- CreateIndex
CREATE INDEX "FraudReport_investigationId_idx" ON "FraudReport"("investigationId");

-- CreateIndex
CREATE INDEX "FraudReport_reporterId_createdAt_idx" ON "FraudReport"("reporterId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BlacklistApproval_investigationId_adminId_key" ON "BlacklistApproval"("investigationId", "adminId");

-- CreateIndex
CREATE UNIQUE INDEX "BlacklistEntry_investigationId_key" ON "BlacklistEntry"("investigationId");

-- CreateIndex
CREATE INDEX "BlacklistEntry_subjectType_subjectRef_status_idx" ON "BlacklistEntry"("subjectType", "subjectRef", "status");

-- CreateIndex
CREATE INDEX "Appeal_entryId_status_idx" ON "Appeal"("entryId", "status");

-- AddForeignKey
ALTER TABLE "FraudReport" ADD CONSTRAINT "FraudReport_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "Investigation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FraudReport" ADD CONSTRAINT "FraudReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FraudReport" ADD CONSTRAINT "FraudReport_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectResponse" ADD CONSTRAINT "SubjectResponse_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "Investigation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectResponse" ADD CONSTRAINT "SubjectResponse_responderId_fkey" FOREIGN KEY ("responderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlacklistApproval" ADD CONSTRAINT "BlacklistApproval_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "Investigation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlacklistApproval" ADD CONSTRAINT "BlacklistApproval_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlacklistEntry" ADD CONSTRAINT "BlacklistEntry_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "Investigation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appeal" ADD CONSTRAINT "Appeal_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "BlacklistEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appeal" ADD CONSTRAINT "Appeal_appellantId_fkey" FOREIGN KEY ("appellantId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appeal" ADD CONSTRAINT "Appeal_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
