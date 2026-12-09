import { z } from "zod";
import {
  MINING_PRICING_BASES,
  MINING_REQUIREMENT_STATUSES,
  MINING_REQUIREMENT_TYPES,
  MINE_SITE_OWNERSHIPS,
  PRODUCTION_UNITS,
  DOWNTIME_TYPES,
  DOWNTIME_STATUSES,
  MINING_EVENT_TYPES,
  MINING_PROJECT_STATUSES,
} from "@abuja/shared";
import { cursorPaginationSchema } from "../../lib/pagination.js";

/** Mining operating vertical — request contracts (brief §4, §5, §9–§15). */

/** Money is always accepted as a string or number of minor units. */
const money = z.union([z.string(), z.number()]).transform((v) => BigInt(v));
const decimal = z.union([z.string(), z.number()]).transform((v) => Number(v));

// --- Projects ---------------------------------------------------------------

export const createMiningProjectSchema = z.object({
  name: z.string().min(2).max(200),
  reference: z.string().min(2).max(60).optional(),
  customerOrgId: z.string().min(1).optional(),
  status: z.enum(MINING_PROJECT_STATUSES).optional(),
  currencyCode: z.string().length(3).optional(),
  startDate: z.coerce.date().optional(),
  expectedEndDate: z.coerce.date().optional(),
  cityId: z.string().min(1).optional(),
  procurementNotes: z.string().max(2000).optional(),
  procApprovalRequired: z.boolean().optional(),
  primaryContactName: z.string().max(160).optional(),
  primaryContactPhone: z.string().max(40).optional(),
  operationalContactName: z.string().max(160).optional(),
  operationalContactPhone: z.string().max(40).optional(),
  billingContactName: z.string().max(160).optional(),
  billingContactPhone: z.string().max(40).optional(),
  notes: z.string().max(4000).optional(),
  constraints: z.string().max(4000).optional(),
});

export const updateMiningProjectSchema = createMiningProjectSchema.partial();

// --- Mine sites -------------------------------------------------------------

export const createMineSiteSchema = z.object({
  name: z.string().min(2).max(200),
  addressLine: z.string().min(2).max(400),
  cityId: z.string().min(1).optional(),
  region: z.string().max(120).optional(),
  countryCode: z.string().length(2).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accessInstructions: z.string().max(2000).optional(),
  restrictedAccess: z.boolean().optional(),
  operatingHours: z.string().max(200).optional(),
  shiftWindows: z.string().max(400).optional(),
  emergencyContactName: z.string().max(160).optional(),
  emergencyContactPhone: z.string().max(40).optional(),
  inductionRequired: z.boolean().optional(),
  ppeRequirements: z.array(z.string().max(80)).max(40).optional(),
  medicalRequirements: z.string().max(1000).optional(),
  permitRequirements: z.string().max(1000).optional(),
  accommodationNotes: z.string().max(1000).optional(),
  transportNotes: z.string().max(1000).optional(),
  connectivityNotes: z.string().max(1000).optional(),
  ownership: z.enum(MINE_SITE_OWNERSHIPS).optional(),
});

export const updateMineSiteSchema = createMineSiteSchema.partial().extend({
  isActive: z.boolean().optional(),
});

// --- Site requirements & compliance ----------------------------------------

export const createRequirementSchema = z.object({
  requirementType: z.enum(MINING_REQUIREMENT_TYPES),
  scope: z.enum(["SITE", "MACHINE", "OPERATOR", "TECHNICIAN"]).optional(),
  title: z.string().min(2).max(200),
  description: z.string().max(2000).optional(),
  isMandatory: z.boolean().optional(),
  expiresAt: z.coerce.date().optional(),
  resourceType: z.string().max(40).optional(),
  resourceId: z.string().max(60).optional(),
});

export const verifyRequirementSchema = z.object({
  status: z.enum(MINING_REQUIREMENT_STATUSES),
  reason: z.string().max(1000).optional(),
});

// --- Shift templates --------------------------------------------------------

export const createShiftTemplateSchema = z.object({
  name: z.string().min(2).max(120),
  projectId: z.string().min(1).optional(),
  startTime: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, "Use HH:MM"),
  endTime: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, "Use HH:MM"),
  breakMinutes: z.number().int().min(0).max(480).optional(),
  isNight: z.boolean().optional(),
  overtimeAfterHours: z.number().int().min(0).max(24).optional(),
  shiftPremiumPct: z.number().min(0).max(200).optional(),
  maxScheduledHours: z.number().int().min(1).max(24).optional(),
});

// --- Mining quote -----------------------------------------------------------

export const miningQuoteSchema = z.object({
  machineId: z.string().min(1).optional(),
  pricingBasis: z.enum(MINING_PRICING_BASES),
  quantity: decimal,
  baseRateMinor: money.optional(),
  machineCount: z.number().int().min(1).max(50).optional(),
  operatorDays: z.number().min(0).max(400).optional(),
  operatorSource: z.enum(["PLATFORM", "OWNER_MANDATED", "CUSTOMER_PROVIDED", "NONE"]).optional(),
  operatorDailyRateMinor: money.nullable().optional(),
  includePdi: z.boolean().optional(),
  pdiFeeMinor: money.nullable().optional(),
  mobilisationMinor: money.nullable().optional(),
  remoteSiteSurchargeMinor: money.nullable().optional(),
  standbyHours: z.number().min(0).max(1000).optional(),
  standbyRateMinorPerHour: money.nullable().optional(),
  overtimeHours: z.number().min(0).max(1000).optional(),
  overtimeRateMinorPerHour: money.nullable().optional(),
  fuelSurchargeMinor: money.nullable().optional(),
  productionUnit: z.enum(PRODUCTION_UNITS).nullable().optional(),
  outputRateMinorPerUnit: money.nullable().optional(),
  cityId: z.string().min(1).optional(),
});

// --- Mining bookings --------------------------------------------------------

export const createMiningBookingSchema = z.object({
  miningProjectId: z.string().min(1).optional(),
  mineSiteId: z.string().min(1).optional(),
  machineId: z.string().min(1),
  operatorSource: z.enum(["PLATFORM", "OWNER_MANDATED", "CUSTOMER_PROVIDED"]).optional(),
  operatorProfileId: z.string().min(1).optional(),
  customerOperatorJson: z.record(z.string(), z.unknown()).optional(),
  lowbedVehicleId: z.string().min(1).optional(),
  technicianProfileId: z.string().min(1).optional(),
  startAt: z.coerce.date(),
  endAt: z.coerce.date(),
  pricingBasis: z.enum(MINING_PRICING_BASES),
  quantity: decimal,
  baseRateMinor: money.optional(),
  machineCount: z.number().int().min(1).max(50).optional(),
  operatorDays: z.number().min(0).max(400).optional(),
  shiftTemplateId: z.string().min(1).optional(),
  shiftsPerDay: z.number().int().min(1).max(4).optional(),
  expectedHoursPerDay: decimal.optional(),
  productionUnit: z.enum(PRODUCTION_UNITS).nullable().optional(),
  outputRateMinorPerUnit: money.nullable().optional(),
  mobilisationMinor: money.nullable().optional(),
  remoteSiteSurchargeMinor: money.nullable().optional(),
  standbyRateMinor: money.nullable().optional(),
  overtimeRateMinorPerHour: money.nullable().optional(),
  fuelSurchargeMinor: money.nullable().optional(),
  includePdi: z.boolean().optional(),
  notes: z.string().max(2000).optional(),
  idempotencyKey: z.string().min(4).max(120).optional(),
});

export type CreateMiningBookingInput = z.infer<typeof createMiningBookingSchema>;

// --- Operations -------------------------------------------------------------

export const createShiftLogSchema = z.object({
  machineId: z.string().min(1).optional(),
  operatorProfileId: z.string().min(1).optional(),
  shiftTemplateId: z.string().min(1).optional(),
  shiftDate: z.coerce.date(),
  shiftName: z.string().min(1).max(60),
  startAt: z.coerce.date(),
  endAt: z.coerce.date(),
  breakMinutes: z.number().int().min(0).max(480).optional(),
  operatingHours: decimal,
  idleHours: decimal.optional(),
  standbyHours: decimal.optional(),
  meterStart: decimal.optional(),
  meterEnd: decimal.optional(),
  fuelIssuedLitres: decimal.optional(),
  fuelConsumedLitres: decimal.optional(),
  workArea: z.string().max(200).optional(),
  weatherCondition: z.string().max(200).optional(),
  delayReason: z.string().max(500).optional(),
  safetyIncident: z.boolean().optional(),
  breakdownFlag: z.boolean().optional(),
  notes: z.string().max(2000).optional(),
});

export const createProductionSchema = z.object({
  shiftLogId: z.string().min(1).optional(),
  machineId: z.string().min(1).optional(),
  productionDate: z.coerce.date(),
  quantity: decimal,
  unit: z.enum(PRODUCTION_UNITS),
  workArea: z.string().max(200).optional(),
  notes: z.string().max(1000).optional(),
});

export const createMiningEventSchema = z.object({
  type: z.enum(MINING_EVENT_TYPES),
  status: z.enum(["PENDING", "DONE", "FAILED"]).optional(),
  occurredAt: z.coerce.date().optional(),
  reason: z.string().max(1000).optional(),
  reference: z.string().max(120).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  machineId: z.string().min(1).optional(),
});

export const createDowntimeSchema = z.object({
  machineId: z.string().min(1).optional(),
  type: z.enum(DOWNTIME_TYPES).optional(),
  faultDescription: z.string().min(3).max(2000),
  severity: z.string().max(40).optional(),
  startedAt: z.coerce.date(),
  replacementDecided: z.boolean().optional(),
  customerNotified: z.boolean().optional(),
});

export const updateDowntimeSchema = z.object({
  status: z.enum(DOWNTIME_STATUSES).optional(),
  endedAt: z.coerce.date().optional(),
  technicianProfileId: z.string().min(1).optional(),
  replacementDecided: z.boolean().optional(),
  customerNotified: z.boolean().optional(),
  resolutionNotes: z.string().max(2000).optional(),
});

// --- Change orders ----------------------------------------------------------

export const createChangeOrderSchema = z.object({
  reason: z.string().min(3).max(1000),
  change: z.record(z.string(), z.unknown()),
});

export const changeOrderDecisionSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  reason: z.string().max(1000).optional(),
});

// --- Filters ----------------------------------------------------------------

export const equipmentFilterSchema = cursorPaginationSchema.extend({
  categoryCode: z.string().max(60).optional(),
  cityId: z.string().min(1).optional(),
  miningOnly: z.coerce.boolean().optional(),
});

export const operatorEligibilityQuerySchema = z.object({
  siteId: z.string().min(1).optional(),
  classId: z.string().min(1).optional(),
  requiredExperienceYears: z.coerce.number().int().min(0).max(60).optional(),
  requiresRemoteSite: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).optional(),
});

export const listQuerySchema = cursorPaginationSchema.extend({
  status: z.string().max(40).optional(),
  projectId: z.string().min(1).optional(),
  machineId: z.string().min(1).optional(),
});
