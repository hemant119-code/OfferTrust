CREATE TABLE "RecruiterInvite" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "claimedAt" TIMESTAMP(3),

    CONSTRAINT "RecruiterInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RecruiterInvite_tokenHash_key" ON "RecruiterInvite"("tokenHash");
CREATE UNIQUE INDEX "RecruiterInvite_companyId_email_key" ON "RecruiterInvite"("companyId", "email");

ALTER TABLE "RecruiterInvite" ADD CONSTRAINT "RecruiterInvite_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
