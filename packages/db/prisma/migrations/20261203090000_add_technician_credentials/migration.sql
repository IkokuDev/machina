-- CreateTable
CREATE TABLE "technician_credential" (
    "id" TEXT NOT NULL,
    "technicianProfileId" TEXT NOT NULL,
    "credentialType" TEXT NOT NULL,
    "number" TEXT,
    "issuedBy" TEXT,
    "issuedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "assetId" TEXT,
    "status" "DocumentReviewStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "technician_credential_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "technician_credential_technicianProfileId_idx" ON "technician_credential"("technicianProfileId");

-- AddForeignKey
ALTER TABLE "technician_credential" ADD CONSTRAINT "technician_credential_technicianProfileId_fkey" FOREIGN KEY ("technicianProfileId") REFERENCES "technician_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
