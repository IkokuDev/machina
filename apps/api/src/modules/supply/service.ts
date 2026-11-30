import type { FastifyInstance } from "fastify";
import { badRequest, conflict, notFound } from "@abuja/shared";
import type { AuthContext } from "../../plugins/auth.js";
import { assertSupplierAccess } from "../../lib/tenancy.js";
import type { CreateMachineInput } from "./schemas.js";

/**
 * Supply onboarding operations that need more than a single write — resolving
 * data-driven catalogue references, guarding publish rules, and keeping the
 * verification queue in a consistent shape (brief §7.2, Phase 3).
 */

export async function createMachine(app: FastifyInstance, auth: AuthContext, input: CreateMachineInput) {
  const supplier = await assertSupplierAccess(app, auth, input.supplierProfileId);

  const category = await app.prisma.machineCategory.findUnique({ where: { code: input.categoryCode } });
  if (!category) throw notFound(`Unknown machine category ${input.categoryCode}`);
  const machineClass = await app.prisma.machineClass.findFirst({
    where: { categoryId: category.id, code: input.classCode },
  });
  if (!machineClass) throw notFound(`Unknown ${input.categoryCode} class ${input.classCode}`);

  if (input.dailyRateMinor <= 0n) throw badRequest("Daily rate must be greater than zero");

  const machine = await app.prisma.machine.create({
    data: {
      supplierProfileId: supplier.id,
      categoryId: category.id,
      classId: machineClass.id,
      title: input.title,
      description: input.description ?? null,
      year: input.year ?? null,
      serialNumber: input.serialNumber ?? null,
      operatorLockRule: input.operatorLockRule ?? "NONE",
      minRentalDays: input.minRentalDays ?? 1,
      primaryCityId: input.primaryCityId ?? supplier.primaryCityId ?? null,
      currentServiceAreaId: input.currentServiceAreaId ?? null,
      status: "DRAFT",
      rateCards: {
        create: {
          currencyCode: "NGN",
          dailyRateMinor: input.dailyRateMinor,
          weeklyRateMinor: input.weeklyRateMinor ?? null,
          monthlyRateMinor: input.monthlyRateMinor ?? null,
          minRentalDays: input.minRentalDays ?? 1,
          effectiveFrom: new Date(),
          createdById: auth.userId,
        },
      },
    },
  });

  if (input.attachments && input.attachments.length > 0) {
    for (const a of input.attachments) {
      const type = await app.prisma.attachmentType.findUnique({ where: { code: a.attachmentCode } });
      if (!type) throw notFound(`Unknown attachment ${a.attachmentCode}`);
      await app.prisma.machineAttachment.upsert({
        where: { machineId_attachmentTypeId: { machineId: machine.id, attachmentTypeId: type.id } },
        update: { surchargePerDayMinor: a.surchargePerDayMinor ?? null, isIncluded: a.isIncluded ?? false },
        create: {
          machineId: machine.id,
          attachmentTypeId: type.id,
          surchargePerDayMinor: a.surchargePerDayMinor ?? null,
          isIncluded: a.isIncluded ?? false,
        },
      });
    }
  }

  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: supplier.organisationId,
    action: "machine.created",
    entityType: "Machine",
    entityId: machine.id,
    after: { title: machine.title, status: machine.status },
    requestId: undefined,
  });

  return machine;
}

/**
 * Publish a machine to the catalogue. Safeguards (brief §7.2): a machine may
 * only go live when the supplier is verified and a current, positive rate
 * card exists — never a zero, negative or stale rate.
 */
export async function publishMachine(app: FastifyInstance, auth: AuthContext, machineId: string) {
  const machine = await app.prisma.machine.findUnique({
    where: { id: machineId },
    include: { supplierProfile: true, rateCards: { orderBy: { effectiveFrom: "desc" }, take: 1 } },
  });
  if (!machine) throw notFound("Machine not found");
  if (!auth.isPlatformStaff && !auth.organisationIds.includes(machine.supplierProfile.organisationId)) {
    throw notFound("Machine not found");
  }
  if (machine.supplierProfile.status !== "VERIFIED") {
    throw conflict("Supplier must be verified before machines can be published");
  }
  const rate = machine.rateCards[0];
  if (!rate) throw conflict("Cannot publish a machine without a rate card");
  if (rate.dailyRateMinor <= 0n) throw conflict("Cannot publish a machine with a non-positive daily rate");

  const updated = await app.prisma.machine.update({
    where: { id: machineId },
    data: { status: "PUBLISHED", publishedAt: new Date() },
  });

  await app.audit.record({
    actorUserId: auth.userId,
    organisationId: machine.supplierProfile.organisationId,
    action: "machine.published",
    entityType: "Machine",
    entityId: machineId,
    before: { status: machine.status },
    after: { status: updated.status },
  });

  return updated;
}

export interface VerificationQueueFilters {
  status?: "DRAFT" | "PENDING_VERIFICATION" | "VERIFIED" | "REJECTED" | "SUSPENDED";
  type?: "MACHINE_OWNER" | "LOWBED_OPERATOR" | "OPERATOR_AGENCY" | "PDI_PROVIDER" | "TURNKEY";
}

/** Suppliers awaiting compliance review, oldest first. */
export async function listVerificationQueue(app: FastifyInstance, filters: VerificationQueueFilters) {
  const suppliers = await app.prisma.supplierProfile.findMany({
    where: {
      status: filters.status ?? "PENDING_VERIFICATION",
      ...(filters.type ? { type: filters.type } : {}),
    },
    include: {
      organisation: { select: { name: true, registrationNumber: true } },
      documents: { orderBy: { createdAt: "asc" } },
      _count: { select: { machines: true, operatorProfiles: true, lowbedVehicles: true, technicianProfiles: true } },
    },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  return suppliers;
}
