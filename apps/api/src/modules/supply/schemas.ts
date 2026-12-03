import { z } from "zod";

/**
 * Supply & catalogue request contracts (brief §4.2, Phase 3). Everything an
 * operations agent needs to onboard verified supply without engineering support.
 */

const nullableId = z.string().min(1).nullable().optional();

export const createSupplierSchema = z.object({
  organisationId: z.string().min(1).optional(),
  displayName: z.string().min(2).max(160),
  type: z.enum(["MACHINE_OWNER", "LOWBED_OPERATOR", "OPERATOR_AGENCY", "PDI_PROVIDER", "TURNKEY"]),
  primaryCityId: nullableId,
  notes: z.string().max(1000).nullable().optional(),
});

export const verifySupplierSchema = z.object({
  decision: z.enum(["VERIFIED", "REJECTED", "SUSPENDED"]),
  reason: z.string().max(500).optional(),
});

export const complianceDocumentSchema = z.object({
  docCode: z.string().min(1).max(80),
  number: z.string().max(80).nullable().optional(),
  issuedAt: z.coerce.date().nullable().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
  assetId: nullableId,
});

export const reviewDocumentSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED", "EXPIRED"]),
  rejectionReason: z.string().max(400).optional(),
});

export const createMachineSchema = z.object({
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
  dailyRateMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)),
  weeklyRateMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)).nullable().optional(),
  monthlyRateMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)).nullable().optional(),
  attachments: z
    .array(
      z.object({
        attachmentCode: z.string().min(1),
        surchargePerDayMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)).nullable().optional(),
        isIncluded: z.boolean().optional(),
      }),
    )
    .optional(),
});

export const updateMachineSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  description: z.string().max(2000).nullable().optional(),
  operatorLockRule: z.enum(["NONE", "OWNER_MANDATED", "PLATFORM_REQUIRED"]).optional(),
  minRentalDays: z.number().int().min(1).max(365).optional(),
  currentServiceAreaId: nullableId,
  status: z.enum(["DRAFT", "PENDING_VERIFICATION", "PUBLISHED", "SUSPENDED", "RETIRED"]).optional(),
});

export const rateCardSchema = z.object({
  dailyRateMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)),
  weeklyRateMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)).nullable().optional(),
  monthlyRateMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)).nullable().optional(),
  minRentalDays: z.number().int().min(1).max(365).optional(),
  effectiveFrom: z.coerce.date().optional(),
});

export const availabilityBlockSchema = z.object({
  startAt: z.coerce.date(),
  endAt: z.coerce.date(),
  reason: z.string().max(300).optional(),
  source: z.enum(["MANUAL", "MAINTENANCE"]).optional(),
});

export const createOperatorSchema = z.object({
  supplierProfileId: nullableId,
  fullName: z.string().min(2).max(120),
  phone: z.string().min(7).max(20),
  primaryCityId: nullableId,
  dailyRateMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)).optional(),
  classCodes: z.array(z.string().min(1)).optional(),
  serviceAreaCodes: z.array(z.string().min(1)).optional(),
});

export const updateOperatorSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  status: z.enum(["DRAFT", "PENDING_VERIFICATION", "VERIFIED", "REJECTED", "SUSPENDED"]).optional(),
  dailyRateMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)).optional(),
});

/**
 * Platform-staff verification decision for an operator profile (UX correction
 * §5.4, §6). `adminNotes` are compliance notes and are NEVER returned on the
 * customer-safe profile view.
 */
export const verifyOperatorSchema = z.object({
  decision: z.enum(["VERIFIED", "REJECTED", "SUSPENDED"]),
  reason: z.string().max(500).optional(),
  adminNotes: z.string().max(2000).optional(),
});

export const createLowbedSchema = z.object({
  supplierProfileId: z.string().min(1),
  plateNumber: z.string().min(3).max(20),
  payloadTons: z.union([z.string(), z.number()]).transform((v) => Number(v)),
  primaryCityId: nullableId,
  baseMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)).optional(),
  perKmMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)).nullable().optional(),
  perTonMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)).nullable().optional(),
});

export const updateLowbedSchema = z.object({
  payloadTons: z.union([z.string(), z.number()]).transform((v) => Number(v)).optional(),
  status: z.enum(["DRAFT", "PENDING_VERIFICATION", "VERIFIED", "REJECTED", "SUSPENDED"]).optional(),
});

export const createTechnicianSchema = z.object({
  supplierProfileId: nullableId,
  fullName: z.string().min(2).max(120),
  phone: z.string().min(7).max(20),
  primaryCityId: nullableId,
  pdiFeeMinor: z.union([z.string(), z.number()]).transform((v) => BigInt(v)).nullable().optional(),
});

/**
 * Platform-staff verification decision for a PDI technician profile (pilot
 * hardening, Part 3 §8). Publication/selectability is governed by
 * `status === VERIFIED`, which is exactly what the technician eligibility gate
 * reads, so approving here is what makes a technician assignable.
 */
export const verifyTechnicianSchema = z.object({
  decision: z.enum(["VERIFIED", "REJECTED", "SUSPENDED"]),
  reason: z.string().max(500).optional(),
});

export type CreateMachineInput = z.infer<typeof createMachineSchema>;
