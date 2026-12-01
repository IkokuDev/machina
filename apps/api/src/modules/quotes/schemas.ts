import { z } from "zod";

export const createQuoteSchema = z.object({
  cityId: z.string().min(1).optional(),
  cityCode: z.string().min(1).optional(),
});

const nullableId = z.string().min(1).nullable().optional();

export const updateQuoteSchema = z.object({
  currentStep: z.number().int().min(1).max(5).optional(),

  // Step 1 — Base
  serviceAreaId: nullableId,
  corridorId: nullableId,
  siteLocationId: nullableId,
  siteAddress: z.string().max(400).nullable().optional(),
  // Site pinning + mobilisation distance (Workstream E). Coordinates are pinned
  // from a geocode result; `manualDistanceKm` is an operator override that
  // takes precedence over the provider estimate (send null to clear it).
  siteLatitude: z.number().min(-90).max(90).nullable().optional(),
  siteLongitude: z.number().min(-180).max(180).nullable().optional(),
  manualDistanceKm: z.number().positive().max(5000).nullable().optional(),
  machineCategoryId: nullableId,
  machineClassId: nullableId,
  attachmentTypeIds: z.array(z.string().min(1)).nullable().optional(),
  machineId: nullableId,

  // Step 2 — Operator
  operatorSource: z.enum(["PLATFORM", "OWNER_MANDATED", "CUSTOMER_PROVIDED"]).nullable().optional(),
  operatorProfileId: nullableId,
  customerOperator: z
    .object({
      fullName: z.string().min(2).max(120),
      phone: z.string().min(7).max(20),
      licenceNumber: z.string().max(60).optional(),
    })
    .nullable()
    .optional(),

  // Step 3 — Schedule & fuel
  startAt: z.coerce.date().nullable().optional(),
  endAt: z.coerce.date().nullable().optional(),
  fuelMode: z.enum(["DRY", "WET"]).nullable().optional(),

  // Step 4 — Add-ons
  includeLowbed: z.boolean().optional(),
  lowbedVehicleId: nullableId,
  includePdi: z.boolean().optional(),
  technicianProfileId: nullableId,

  notes: z.string().max(1000).nullable().optional(),
});

export const createHoldSchema = z.object({
  minutes: z.number().int().min(5).max(180).optional(),
});

export const releaseHoldSchema = z.object({
  reason: z.string().max(300).optional(),
});

export type CreateQuoteInput = z.infer<typeof createQuoteSchema>;
export type UpdateQuoteInput = z.infer<typeof updateQuoteSchema>;
