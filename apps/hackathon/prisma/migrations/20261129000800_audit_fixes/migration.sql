-- AlterTable: explicit marker for fictional seeded accounts.
ALTER TABLE "User" ADD COLUMN     "isDemo" BOOLEAN NOT NULL DEFAULT false;

-- Every account the seed has ever created uses the reserved .test TLD, which no real mailbox can use.
UPDATE "User" SET "isDemo" = true WHERE "email" LIKE '%.test';

-- CreateIndex: lets the expired-draft purge find rows without a scan.
CREATE INDEX "UploadDraft_expiresAt_idx" ON "UploadDraft"("expiresAt");

-- CreateTable: shared fixed-window rate limiter.
CREATE TABLE "RateLimitWindow" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "resetAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitWindow_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "RateLimitWindow_resetAt_idx" ON "RateLimitWindow"("resetAt");

-- Normalize identifiers stored before normalization was applied everywhere, so exact-value
-- blacklist lookups find them: phones keep their last 10 digits, document hashes lose "sha256:".
UPDATE "BlacklistEntry" SET "subjectRef" = right(regexp_replace("subjectRef", '\D', '', 'g'), 10)
WHERE "subjectType" = 'PHONE' AND "subjectRef" ~ '\D';
UPDATE "Investigation" SET "subjectRef" = right(regexp_replace("subjectRef", '\D', '', 'g'), 10)
WHERE "subjectType" = 'PHONE' AND "subjectRef" ~ '\D';
UPDATE "BlacklistEntry" SET "subjectRef" = substr("subjectRef", 8)
WHERE "subjectType" = 'DOCUMENT' AND "subjectRef" LIKE 'sha256:%';
UPDATE "Investigation" SET "subjectRef" = substr("subjectRef", 8)
WHERE "subjectType" = 'DOCUMENT' AND "subjectRef" LIKE 'sha256:%';
