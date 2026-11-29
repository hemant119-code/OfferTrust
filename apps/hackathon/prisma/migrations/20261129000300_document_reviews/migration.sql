-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('OPEN', 'CONFIRMED', 'DENIED');

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "documentSketch" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "fraudScore" INTEGER,
ADD COLUMN     "fraudSignals" JSONB;

-- CreateTable
CREATE TABLE "UploadDraft" (
    "ownerId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "documentBytes" BYTEA NOT NULL,
    "documentSha256" TEXT NOT NULL,
    "documentSketch" INTEGER[],
    "fraudSignals" JSONB NOT NULL,
    "recognizedCompanyId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UploadDraft_pkey" PRIMARY KEY ("ownerId")
);

-- CreateTable
CREATE TABLE "VerificationRequest" (
    "offerId" TEXT NOT NULL,
    "status" "ReviewStatus" NOT NULL DEFAULT 'OPEN',
    "decidedById" TEXT,
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationRequest_pkey" PRIMARY KEY ("offerId")
);

-- CreateTable
CREATE TABLE "FraudCase" (
    "id" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FraudCase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UploadDraft_token_key" ON "UploadDraft"("token");

-- CreateIndex
CREATE UNIQUE INDEX "FraudCase_offerId_key" ON "FraudCase"("offerId");

-- CreateIndex
CREATE INDEX "Offer_documentSha256_idx" ON "Offer"("documentSha256");

-- AddForeignKey
ALTER TABLE "UploadDraft" ADD CONSTRAINT "UploadDraft_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FraudCase" ADD CONSTRAINT "FraudCase_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
