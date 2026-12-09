-- CreateEnum
CREATE TYPE "OrganisationVerificationStatus" AS ENUM ('UNVERIFIED', 'PENDING', 'VERIFIED');

-- CreateEnum
CREATE TYPE "OrganisationInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OrgMembershipStatus" ADD VALUE 'REMOVED';
ALTER TYPE "OrgMembershipStatus" ADD VALUE 'DECLINED';

-- AlterEnum
ALTER TYPE "OrgStatus" ADD VALUE 'ARCHIVED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RoleCode" ADD VALUE 'ORGANISATION_OWNER';
ALTER TYPE "RoleCode" ADD VALUE 'PROJECT_MANAGER';
ALTER TYPE "RoleCode" ADD VALUE 'SITE_MANAGER';
ALTER TYPE "RoleCode" ADD VALUE 'PROCUREMENT_REQUESTER';
ALTER TYPE "RoleCode" ADD VALUE 'PROCUREMENT_APPROVER';
ALTER TYPE "RoleCode" ADD VALUE 'OPERATIONS_COORDINATOR';
ALTER TYPE "RoleCode" ADD VALUE 'FINANCE_REVIEWER';
ALTER TYPE "RoleCode" ADD VALUE 'READ_ONLY_STAKEHOLDER';

-- AlterTable
ALTER TABLE "auth_session" ADD COLUMN     "activeOrganisationId" TEXT;

-- AlterTable
ALTER TABLE "org_membership" ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "invitedAt" TIMESTAMP(3),
ADD COLUMN     "invitedById" TEXT,
ADD COLUMN     "joinedAt" TIMESTAMP(3),
ADD COLUMN     "removedAt" TIMESTAMP(3),
ADD COLUMN     "role" "RoleCode",
ADD COLUMN     "suspendedAt" TIMESTAMP(3),
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "organisation" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "billingAddress" TEXT,
ADD COLUMN     "billingEmail" TEXT,
ADD COLUMN     "contactEmail" TEXT,
ADD COLUMN     "contactPhone" TEXT,
ADD COLUMN     "region" TEXT,
ADD COLUMN     "verificationStatus" "OrganisationVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED';

-- CreateTable
CREATE TABLE "organisation_invitation" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "invitedUserId" TEXT,
    "role" "RoleCode" NOT NULL,
    "status" "OrganisationInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "tokenHash" TEXT NOT NULL,
    "invitedById" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "declinedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organisation_invitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organisation_invitation_tokenHash_key" ON "organisation_invitation"("tokenHash");

-- CreateIndex
CREATE INDEX "organisation_invitation_organisationId_status_idx" ON "organisation_invitation"("organisationId", "status");

-- CreateIndex
CREATE INDEX "organisation_invitation_email_status_idx" ON "organisation_invitation"("email", "status");

-- CreateIndex
CREATE INDEX "organisation_invitation_expiresAt_idx" ON "organisation_invitation"("expiresAt");

-- CreateIndex
CREATE INDEX "audit_event_organisationId_createdAt_idx" ON "audit_event"("organisationId", "createdAt");

-- CreateIndex
CREATE INDEX "booking_customerOrgId_status_idx" ON "booking"("customerOrgId", "status");

-- CreateIndex
CREATE INDEX "org_membership_userId_idx" ON "org_membership"("userId");

-- CreateIndex
CREATE INDEX "org_membership_organisationId_idx" ON "org_membership"("organisationId");

-- CreateIndex
CREATE INDEX "org_membership_status_idx" ON "org_membership"("status");

-- CreateIndex
CREATE INDEX "organisation_status_idx" ON "organisation"("status");

-- CreateIndex
CREATE INDEX "quote_session_customerOrgId_status_idx" ON "quote_session"("customerOrgId", "status");

-- AddForeignKey
ALTER TABLE "organisation_invitation" ADD CONSTRAINT "organisation_invitation_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
