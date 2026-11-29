-- CreateEnum
CREATE TYPE "WithdrawalActor" AS ENUM ('CANDIDATE', 'COMPANY');

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "statusReason" TEXT,
ADD COLUMN     "withdrawnBy" "WithdrawalActor";

-- CreateTable
CREATE TABLE "AuditLedgerHead" (
    "id" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL,
    "hash" TEXT NOT NULL,

    CONSTRAINT "AuditLedgerHead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "sequence" INTEGER NOT NULL,
    "actorId" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "metadata" JSONB NOT NULL,
    "prevHash" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("sequence")
);

-- CreateIndex
CREATE INDEX "AuditEvent_entityType_entityId_sequence_idx" ON "AuditEvent"("entityType", "entityId", "sequence");

INSERT INTO "AuditLedgerHead" ("id", "sequence", "hash") VALUES (1, 0, repeat('0', 64));
