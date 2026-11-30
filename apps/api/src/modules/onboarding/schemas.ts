import { z } from "zod";

/**
 * Self-service supply onboarding contracts (brief §4.2). Unlike the operations
 * module, these endpoints are driven by the owner/operator themselves: a
 * signed-in user creates their own profile, lists equipment, uploads photos &
 * KYC documents and submits for verification.
 */

const nullableId = z.string().min(1).nullable().optional();
const money = z.union([z.string(), z.number()]).transform((v) => BigInt(v));

export const onboardingSupplierSchema = z.object({
  organisationId: z.string().min(1).optional(),
  displayName: z.string().min(2).max(160),
  type: z.enum(["MACHINE_OWNER", "LOWBED_OPERATOR", "OPERATOR_AGENCY", "PDI_PROVIDER", "TURNKEY"]),
  primaryCityId: nullableId,
  notes: z.string().max(1000).nullable().optional(),
});

export const supplierDocumentSchema = z.object({
  docCode: z.string().min(1).max(80),
  number: z.string().max(80).nullable().optional(),
  issuedAt: z.coerce.date().nullable().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
  assetId: nullableId,
});

export const onboardingOperatorSchema = z.object({
  fullName: z.string().min(2).max(120),
  phone: z.string().min(7).max(20).optional(),
  supplierProfileId: nullableId,
  primaryCityId: nullableId,
  dailyRateMinor: money.optional(),
  classCodes: z.array(z.string().min(1)).optional(),
  serviceAreaCodes: z.array(z.string().min(1)).optional(),
});

export const updateOnboardingOperatorSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  primaryCityId: nullableId,
  dailyRateMinor: money.optional(),
  classCodes: z.array(z.string().min(1)).optional(),
  serviceAreaCodes: z.array(z.string().min(1)).optional(),
});

export const operatorCredentialSchema = z.object({
  credentialType: z.string().min(1).max(80),
  number: z.string().max(80).nullable().optional(),
  issuedBy: z.string().max(120).nullable().optional(),
  issuedAt: z.coerce.date().nullable().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
  assetId: nullableId,
});

export const onboardingMachineSchema = z.object({
  supplierProfileId: z.string().min(1),
  title: z.string().min(3).max(160),
  description: z.string().max(2000).nullable().optional(),
  year: z.number().int().min(1970).max(2100).nullable().optional(),
  serialNumber: z.string().max(80).nullable().optional(),
  categoryCode: z.string().min(1),
  classCode: z.string().min(1),
  operatorLockRule: z.enum(["NONE", "OWNER_MANDATED", "PLATFORM_REQUIRED"]).optional(),
  minRentalDays: z.number().int().min(1).max(365).optional(),
  primaryCityId: nullableId,
  currentServiceAreaId: nullableId,
  dailyRateMinor: money,
  weeklyRateMinor: money.nullable().optional(),
  monthlyRateMinor: money.nullable().optional(),
  preferredLowbedVehicleId: nullableId,
});

export const updateOnboardingMachineSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  description: z.string().max(2000).nullable().optional(),
  year: z.number().int().min(1970).max(2100).nullable().optional(),
  serialNumber: z.string().max(80).nullable().optional(),
  operatorLockRule: z.enum(["NONE", "OWNER_MANDATED", "PLATFORM_REQUIRED"]).optional(),
  minRentalDays: z.number().int().min(1).max(365).optional(),
  currentServiceAreaId: nullableId,
  preferredLowbedVehicleId: nullableId,
});

export const machinePhotoSchema = z.object({
  assetId: z.string().min(1),
  caption: z.string().max(200).nullable().optional(),
  sortOrder: z.number().int().min(0).max(50).optional(),
});

export const onboardingLowbedSchema = z.object({
  supplierProfileId: z.string().min(1),
  plateNumber: z.string().min(3).max(20),
  payloadTons: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  primaryCityId: nullableId,
  baseMinor: money,
  perKmMinor: money.nullable().optional(),
  perTonMinor: money.nullable().optional(),
});

export const assetUploadSchema = z.object({
  kind: z.enum(["PHOTO", "VIDEO", "DOCUMENT"]),
  fileName: z.string().min(1).max(200),
  mimeType: z.string().min(3).max(120),
  dataBase64: z.string().min(1),
});

export type OnboardingMachineInput = z.infer<typeof onboardingMachineSchema>;
