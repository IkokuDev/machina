-- CreateEnum
CREATE TYPE "OrganisationType" AS ENUM ('INDIVIDUAL', 'CONTRACTOR', 'SUPPLIER', 'PLATFORM');

-- CreateEnum
CREATE TYPE "OrgStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "OrgMembershipStatus" AS ENUM ('INVITED', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "RoleCode" AS ENUM ('SUPER_ADMIN', 'OPERATIONS_AGENT', 'FINANCE_ADMIN', 'COMPLIANCE_ADMIN', 'COMPANY_ADMIN', 'CUSTOMER', 'MACHINE_OWNER', 'OPERATOR', 'LOWBED_PROVIDER', 'PDI_TECHNICIAN');

-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('LOGIN', 'PHONE_VERIFY');

-- CreateEnum
CREATE TYPE "SupplierType" AS ENUM ('MACHINE_OWNER', 'LOWBED_OPERATOR', 'OPERATOR_AGENCY', 'PDI_PROVIDER', 'TURNKEY');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('DRAFT', 'PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "DocumentReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "MachineListingStatus" AS ENUM ('DRAFT', 'PENDING_VERIFICATION', 'PUBLISHED', 'SUSPENDED', 'RETIRED');

-- CreateEnum
CREATE TYPE "OperatorLockRule" AS ENUM ('NONE', 'OWNER_MANDATED', 'PLATFORM_REQUIRED');

-- CreateEnum
CREATE TYPE "AvailabilitySource" AS ENUM ('MANUAL', 'BOOKING_HOLD', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "SpecDataType" AS ENUM ('NUMBER', 'TEXT', 'BOOLEAN', 'ENUM');

-- CreateEnum
CREATE TYPE "DocumentScope" AS ENUM ('SUPPLIER', 'MACHINE', 'OPERATOR', 'LOWBED', 'TECHNICIAN');

-- CreateEnum
CREATE TYPE "ServiceAreaType" AS ENUM ('NEIGHBOURHOOD', 'CORRIDOR_YARD', 'INDUSTRIAL_PARK', 'OTHER');

-- CreateEnum
CREATE TYPE "PolicySetStatus" AS ENUM ('DRAFT', 'ACTIVE', 'RETIRED');

-- CreateEnum
CREATE TYPE "PolicyValueType" AS ENUM ('NUMBER', 'PERCENTAGE', 'BOOLEAN', 'STRING', 'JSON');

-- CreateEnum
CREATE TYPE "AuditSourceChannel" AS ENUM ('WEB', 'WHATSAPP', 'SMS', 'EMAIL', 'API', 'SYSTEM');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('WHATSAPP', 'SMS', 'EMAIL', 'IN_APP');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED', 'DELIVERED');

-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('PHOTO', 'VIDEO', 'DOCUMENT');

-- CreateTable
CREATE TABLE "country" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "defaultTimeZoneCode" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "country_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "currency" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "minorUnits" INTEGER NOT NULL DEFAULT 2,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "currency_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "time_zone" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "utcOffsetMinutes" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "time_zone_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "region" (
    "id" TEXT NOT NULL,
    "countryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "region_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "city" (
    "id" TEXT NOT NULL,
    "regionId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "timeZoneCode" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "city_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_area" (
    "id" TEXT NOT NULL,
    "cityId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ServiceAreaType" NOT NULL DEFAULT 'NEIGHBOURHOOD',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_area_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corridor" (
    "id" TEXT NOT NULL,
    "cityId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "corridor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "distance_zone" (
    "id" TEXT NOT NULL,
    "cityId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "minKm" DECIMAL(8,2),
    "maxKm" DECIMAL(8,2),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "distance_zone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operating_hours" (
    "id" TEXT NOT NULL,
    "cityId" TEXT NOT NULL,
    "serviceAreaId" TEXT,
    "dayOfWeek" INTEGER NOT NULL,
    "openMinute" INTEGER NOT NULL,
    "closeMinute" INTEGER NOT NULL,
    "isClosed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "operating_hours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user" (
    "id" TEXT NOT NULL,
    "phoneE164" TEXT NOT NULL,
    "phoneVerifiedAt" TIMESTAMP(3),
    "email" TEXT,
    "fullName" TEXT NOT NULL,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "defaultOrgId" TEXT,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organisation" (
    "id" TEXT NOT NULL,
    "type" "OrganisationType" NOT NULL,
    "name" TEXT NOT NULL,
    "countryId" TEXT NOT NULL,
    "cityId" TEXT,
    "registrationNumber" TEXT,
    "taxId" TEXT,
    "status" "OrgStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organisation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_membership" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "OrgMembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "title" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "org_membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_assignment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "organisationId" TEXT,
    "role" "RoleCode" NOT NULL,
    "grantedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_challenge" (
    "id" TEXT NOT NULL,
    "phoneE164" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "purpose" "OtpPurpose" NOT NULL DEFAULT 'LOGIN',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_challenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "refreshTokenHash" TEXT NOT NULL,
    "userAgent" TEXT,
    "ip" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_profile" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "type" "SupplierType" NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'DRAFT',
    "primaryCityId" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_document" (
    "id" TEXT NOT NULL,
    "supplierProfileId" TEXT NOT NULL,
    "docCode" TEXT NOT NULL,
    "number" TEXT,
    "issuedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "assetId" TEXT,
    "status" "DocumentReviewStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compliance_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "machine_category" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "machine_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "machine_class" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tonnageMin" DECIMAL(6,2),
    "tonnageMax" DECIMAL(6,2),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "machine_class_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachment_type" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "attachment_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spec_definition" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT,
    "dataType" "SpecDataType" NOT NULL,
    "enumOptions" JSONB,
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "spec_definition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_requirement" (
    "id" TEXT NOT NULL,
    "scope" "DocumentScope" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "appliesToCategoryId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "document_requirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "machine" (
    "id" TEXT NOT NULL,
    "supplierProfileId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "year" INTEGER,
    "serialNumber" TEXT,
    "status" "MachineListingStatus" NOT NULL DEFAULT 'DRAFT',
    "operatorLockRule" "OperatorLockRule" NOT NULL DEFAULT 'NONE',
    "minRentalDays" INTEGER NOT NULL DEFAULT 1,
    "primaryCityId" TEXT,
    "currentServiceAreaId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "machine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "machine_attachment" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "attachmentTypeId" TEXT NOT NULL,
    "surchargePerDayMinor" BIGINT,
    "isIncluded" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "machine_attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "machine_spec_value" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "specDefinitionId" TEXT NOT NULL,
    "valueText" TEXT,
    "valueNumber" DECIMAL(18,4),
    "valueBool" BOOLEAN,

    CONSTRAINT "machine_spec_value_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "machine_photo" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "caption" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "machine_photo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "machine_rate_card" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "dailyRateMinor" BIGINT NOT NULL,
    "weeklyRateMinor" BIGINT,
    "monthlyRateMinor" BIGINT,
    "minRentalDays" INTEGER NOT NULL DEFAULT 1,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "machine_rate_card_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "machine_availability_block" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "source" "AvailabilitySource" NOT NULL DEFAULT 'MANUAL',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "machine_availability_block_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operator_profile" (
    "id" TEXT NOT NULL,
    "supplierProfileId" TEXT,
    "userId" TEXT,
    "fullName" TEXT NOT NULL,
    "phoneE164" TEXT NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'DRAFT',
    "ownerLockedBySupplierId" TEXT,
    "primaryCityId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operator_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operator_credential" (
    "id" TEXT NOT NULL,
    "operatorProfileId" TEXT NOT NULL,
    "credentialType" TEXT NOT NULL,
    "number" TEXT,
    "issuedBy" TEXT,
    "issuedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "assetId" TEXT,
    "status" "DocumentReviewStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operator_credential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operator_service_area" (
    "operatorProfileId" TEXT NOT NULL,
    "serviceAreaId" TEXT NOT NULL,

    CONSTRAINT "operator_service_area_pkey" PRIMARY KEY ("operatorProfileId","serviceAreaId")
);

-- CreateTable
CREATE TABLE "operator_machine_class" (
    "operatorProfileId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,

    CONSTRAINT "operator_machine_class_pkey" PRIMARY KEY ("operatorProfileId","classId")
);

-- CreateTable
CREATE TABLE "operator_rate" (
    "id" TEXT NOT NULL,
    "operatorProfileId" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "dailyRateMinor" BIGINT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operator_rate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lowbed_vehicle" (
    "id" TEXT NOT NULL,
    "supplierProfileId" TEXT NOT NULL,
    "plateNumber" TEXT NOT NULL,
    "payloadTons" DECIMAL(6,2) NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'DRAFT',
    "primaryCityId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lowbed_vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lowbed_availability_block" (
    "id" TEXT NOT NULL,
    "lowbedVehicleId" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "source" "AvailabilitySource" NOT NULL DEFAULT 'MANUAL',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lowbed_availability_block_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lowbed_rate_card" (
    "id" TEXT NOT NULL,
    "cityId" TEXT NOT NULL,
    "lowbedVehicleId" TEXT,
    "fromDistanceZoneId" TEXT,
    "toDistanceZoneId" TEXT,
    "currencyCode" TEXT NOT NULL,
    "baseMinor" BIGINT NOT NULL,
    "perKmMinor" BIGINT,
    "perTonMinor" BIGINT,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lowbed_rate_card_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "technician_profile" (
    "id" TEXT NOT NULL,
    "supplierProfileId" TEXT,
    "userId" TEXT,
    "fullName" TEXT NOT NULL,
    "phoneE164" TEXT NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'DRAFT',
    "primaryCityId" TEXT,
    "pdiFeeMinor" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "technician_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "technician_service_area" (
    "technicianProfileId" TEXT NOT NULL,
    "serviceAreaId" TEXT NOT NULL,

    CONSTRAINT "technician_service_area_pkey" PRIMARY KEY ("technicianProfileId","serviceAreaId")
);

-- CreateTable
CREATE TABLE "policy_key" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "valueType" "PolicyValueType" NOT NULL,
    "description" TEXT,
    "defaultValueJson" JSONB NOT NULL,
    "minJson" JSONB,
    "maxJson" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "policy_key_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_set" (
    "id" TEXT NOT NULL,
    "cityId" TEXT,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "PolicySetStatus" NOT NULL DEFAULT 'DRAFT',
    "currencyCode" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "createdById" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_set_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_rule" (
    "id" TEXT NOT NULL,
    "policySetId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "valueJson" JSONB NOT NULL,
    "description" TEXT,

    CONSTRAINT "policy_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_location" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT,
    "createdById" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "addressLine" TEXT NOT NULL,
    "serviceAreaId" TEXT,
    "cityId" TEXT NOT NULL,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "accessNotes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "site_location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_template" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "notification_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "templateKey" TEXT,
    "toAddress" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'QUEUED',
    "payloadJson" JSONB,
    "relatedType" TEXT,
    "relatedId" TEXT,
    "sentAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_event" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT,
    "organisationId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "beforeJson" JSONB,
    "afterJson" JSONB,
    "reason" TEXT,
    "sourceChannel" "AuditSourceChannel" NOT NULL DEFAULT 'API',
    "requestId" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics_event" (
    "id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "actorUserId" TEXT,
    "organisationId" TEXT,
    "cityId" TEXT,
    "propertiesJson" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "analytics_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_key" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT,
    "responseJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_key_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset" (
    "id" TEXT NOT NULL,
    "kind" "AssetKind" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "checksum" TEXT,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "country_code_key" ON "country"("code");

-- CreateIndex
CREATE UNIQUE INDEX "region_countryId_code_key" ON "region"("countryId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "city_regionId_code_key" ON "city"("regionId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "service_area_cityId_code_key" ON "service_area"("cityId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "corridor_cityId_code_key" ON "corridor"("cityId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "distance_zone_cityId_code_key" ON "distance_zone"("cityId", "code");

-- CreateIndex
CREATE INDEX "operating_hours_cityId_dayOfWeek_idx" ON "operating_hours"("cityId", "dayOfWeek");

-- CreateIndex
CREATE UNIQUE INDEX "user_phoneE164_key" ON "user"("phoneE164");

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE INDEX "organisation_type_idx" ON "organisation"("type");

-- CreateIndex
CREATE UNIQUE INDEX "org_membership_organisationId_userId_key" ON "org_membership"("organisationId", "userId");

-- CreateIndex
CREATE INDEX "role_assignment_userId_idx" ON "role_assignment"("userId");

-- CreateIndex
CREATE INDEX "role_assignment_organisationId_idx" ON "role_assignment"("organisationId");

-- CreateIndex
CREATE INDEX "otp_challenge_phoneE164_createdAt_idx" ON "otp_challenge"("phoneE164", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "auth_session_refreshTokenHash_key" ON "auth_session"("refreshTokenHash");

-- CreateIndex
CREATE INDEX "auth_session_userId_idx" ON "auth_session"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_profile_organisationId_key" ON "supplier_profile"("organisationId");

-- CreateIndex
CREATE INDEX "supplier_profile_status_idx" ON "supplier_profile"("status");

-- CreateIndex
CREATE INDEX "compliance_document_supplierProfileId_status_idx" ON "compliance_document"("supplierProfileId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "machine_category_code_key" ON "machine_category"("code");

-- CreateIndex
CREATE UNIQUE INDEX "machine_class_categoryId_code_key" ON "machine_class"("categoryId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "attachment_type_code_key" ON "attachment_type"("code");

-- CreateIndex
CREATE UNIQUE INDEX "spec_definition_code_key" ON "spec_definition"("code");

-- CreateIndex
CREATE UNIQUE INDEX "document_requirement_scope_code_key" ON "document_requirement"("scope", "code");

-- CreateIndex
CREATE INDEX "machine_status_primaryCityId_idx" ON "machine"("status", "primaryCityId");

-- CreateIndex
CREATE INDEX "machine_categoryId_classId_idx" ON "machine"("categoryId", "classId");

-- CreateIndex
CREATE UNIQUE INDEX "machine_attachment_machineId_attachmentTypeId_key" ON "machine_attachment"("machineId", "attachmentTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "machine_spec_value_machineId_specDefinitionId_key" ON "machine_spec_value"("machineId", "specDefinitionId");

-- CreateIndex
CREATE INDEX "machine_rate_card_machineId_effectiveFrom_idx" ON "machine_rate_card"("machineId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "machine_availability_block_machineId_startAt_endAt_idx" ON "machine_availability_block"("machineId", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "operator_profile_status_idx" ON "operator_profile"("status");

-- CreateIndex
CREATE INDEX "operator_rate_operatorProfileId_effectiveFrom_idx" ON "operator_rate"("operatorProfileId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "lowbed_vehicle_plateNumber_key" ON "lowbed_vehicle"("plateNumber");

-- CreateIndex
CREATE INDEX "lowbed_availability_block_lowbedVehicleId_startAt_endAt_idx" ON "lowbed_availability_block"("lowbedVehicleId", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "lowbed_rate_card_cityId_effectiveFrom_idx" ON "lowbed_rate_card"("cityId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "policy_key_key_key" ON "policy_key"("key");

-- CreateIndex
CREATE INDEX "policy_set_status_idx" ON "policy_set"("status");

-- CreateIndex
CREATE UNIQUE INDEX "policy_set_cityId_name_version_key" ON "policy_set"("cityId", "name", "version");

-- CreateIndex
CREATE UNIQUE INDEX "policy_rule_policySetId_key_key" ON "policy_rule"("policySetId", "key");

-- CreateIndex
CREATE INDEX "site_location_cityId_idx" ON "site_location"("cityId");

-- CreateIndex
CREATE UNIQUE INDEX "notification_template_key_channel_key" ON "notification_template"("key", "channel");

-- CreateIndex
CREATE INDEX "notification_status_createdAt_idx" ON "notification"("status", "createdAt");

-- CreateIndex
CREATE INDEX "notification_relatedType_relatedId_idx" ON "notification"("relatedType", "relatedId");

-- CreateIndex
CREATE INDEX "audit_event_entityType_entityId_idx" ON "audit_event"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "audit_event_actorUserId_createdAt_idx" ON "audit_event"("actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_event_action_createdAt_idx" ON "audit_event"("action", "createdAt");

-- CreateIndex
CREATE INDEX "analytics_event_event_occurredAt_idx" ON "analytics_event"("event", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_key_scope_key_key" ON "idempotency_key"("scope", "key");

-- CreateIndex
CREATE UNIQUE INDEX "asset_storageKey_key" ON "asset"("storageKey");

-- AddForeignKey
ALTER TABLE "region" ADD CONSTRAINT "region_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "city" ADD CONSTRAINT "city_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "region"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "city" ADD CONSTRAINT "city_timeZoneCode_fkey" FOREIGN KEY ("timeZoneCode") REFERENCES "time_zone"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "city" ADD CONSTRAINT "city_currencyCode_fkey" FOREIGN KEY ("currencyCode") REFERENCES "currency"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_area" ADD CONSTRAINT "service_area_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "city"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corridor" ADD CONSTRAINT "corridor_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "city"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "distance_zone" ADD CONSTRAINT "distance_zone_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "city"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operating_hours" ADD CONSTRAINT "operating_hours_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "city"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organisation" ADD CONSTRAINT "organisation_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_membership" ADD CONSTRAINT "org_membership_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_membership" ADD CONSTRAINT "org_membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_assignment" ADD CONSTRAINT "role_assignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_session" ADD CONSTRAINT "auth_session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_profile" ADD CONSTRAINT "supplier_profile_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_document" ADD CONSTRAINT "compliance_document_supplierProfileId_fkey" FOREIGN KEY ("supplierProfileId") REFERENCES "supplier_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_document" ADD CONSTRAINT "compliance_document_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machine_class" ADD CONSTRAINT "machine_class_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "machine_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spec_definition" ADD CONSTRAINT "spec_definition_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "machine_category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machine" ADD CONSTRAINT "machine_supplierProfileId_fkey" FOREIGN KEY ("supplierProfileId") REFERENCES "supplier_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machine" ADD CONSTRAINT "machine_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "machine_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machine" ADD CONSTRAINT "machine_classId_fkey" FOREIGN KEY ("classId") REFERENCES "machine_class"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machine_attachment" ADD CONSTRAINT "machine_attachment_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machine_attachment" ADD CONSTRAINT "machine_attachment_attachmentTypeId_fkey" FOREIGN KEY ("attachmentTypeId") REFERENCES "attachment_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machine_spec_value" ADD CONSTRAINT "machine_spec_value_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machine_spec_value" ADD CONSTRAINT "machine_spec_value_specDefinitionId_fkey" FOREIGN KEY ("specDefinitionId") REFERENCES "spec_definition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machine_photo" ADD CONSTRAINT "machine_photo_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machine_photo" ADD CONSTRAINT "machine_photo_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machine_rate_card" ADD CONSTRAINT "machine_rate_card_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machine_availability_block" ADD CONSTRAINT "machine_availability_block_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_profile" ADD CONSTRAINT "operator_profile_supplierProfileId_fkey" FOREIGN KEY ("supplierProfileId") REFERENCES "supplier_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_credential" ADD CONSTRAINT "operator_credential_operatorProfileId_fkey" FOREIGN KEY ("operatorProfileId") REFERENCES "operator_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_credential" ADD CONSTRAINT "operator_credential_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_service_area" ADD CONSTRAINT "operator_service_area_operatorProfileId_fkey" FOREIGN KEY ("operatorProfileId") REFERENCES "operator_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_service_area" ADD CONSTRAINT "operator_service_area_serviceAreaId_fkey" FOREIGN KEY ("serviceAreaId") REFERENCES "service_area"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_machine_class" ADD CONSTRAINT "operator_machine_class_operatorProfileId_fkey" FOREIGN KEY ("operatorProfileId") REFERENCES "operator_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_machine_class" ADD CONSTRAINT "operator_machine_class_classId_fkey" FOREIGN KEY ("classId") REFERENCES "machine_class"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_rate" ADD CONSTRAINT "operator_rate_operatorProfileId_fkey" FOREIGN KEY ("operatorProfileId") REFERENCES "operator_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lowbed_vehicle" ADD CONSTRAINT "lowbed_vehicle_supplierProfileId_fkey" FOREIGN KEY ("supplierProfileId") REFERENCES "supplier_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lowbed_availability_block" ADD CONSTRAINT "lowbed_availability_block_lowbedVehicleId_fkey" FOREIGN KEY ("lowbedVehicleId") REFERENCES "lowbed_vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lowbed_rate_card" ADD CONSTRAINT "lowbed_rate_card_lowbedVehicleId_fkey" FOREIGN KEY ("lowbedVehicleId") REFERENCES "lowbed_vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technician_profile" ADD CONSTRAINT "technician_profile_supplierProfileId_fkey" FOREIGN KEY ("supplierProfileId") REFERENCES "supplier_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technician_service_area" ADD CONSTRAINT "technician_service_area_technicianProfileId_fkey" FOREIGN KEY ("technicianProfileId") REFERENCES "technician_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technician_service_area" ADD CONSTRAINT "technician_service_area_serviceAreaId_fkey" FOREIGN KEY ("serviceAreaId") REFERENCES "service_area"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_set" ADD CONSTRAINT "policy_set_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "city"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_rule" ADD CONSTRAINT "policy_rule_policySetId_fkey" FOREIGN KEY ("policySetId") REFERENCES "policy_set"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
