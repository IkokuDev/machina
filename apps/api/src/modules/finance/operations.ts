import type { FastifyInstance } from "fastify";
import { badRequest, conflict, notFound } from "@abuja/shared";
import type { AuthContext } from "../../plugins/auth.js";
import { findConflicts } from "../../lib/availability.js";

/**
 * Phase B operational controls (audit-remediation §13–§16).
 *
 * Machine lifecycle, booking resource requirements, mining compliance review,
 * and damage assessment. All additive: the existing construction and mining
 * booking flows are untouched. Nothing here charges a customer or supplier —
 * a damage flag records evidence and an estimate; a dispute/approval decides.
 */

// ---------------------------------------------------------------------------
// Machine lifecycle
// ---------------------------------------------------------------------------

/** Statuses that must never be bookable, regardless of the availability calendar. */
export const NON_BOOKABLE_MACHINE_STATUSES = [
  "DRAFT",
  "PENDING_VERIFICATION",
  "PENDING_INSPECTION",
  "RESERVED",
  "MAINTENANCE_REQUIRED",
  "UNDER_REPAIR",
  "DAMAGED",
  "SUSPENDED",
  "RETIRED",
] as const;

/**
 * Reusable bookability guard. Only a PUBLISHED machine may be booked — a machine
 * under maintenance, damaged, suspended, unverified, retired or already reserved
 * is refused before any hold/booking is created.
 */
export async function assertMachineBookable(app: FastifyInstance, machineId: string) {
  const machine = await app.prisma.machine.findUnique({ where: { id: machineId }, select: { id: true, status: true, title: true } });
  if (!machine) throw notFound("Machine not found");
  if (machine.status !== "PUBLISHED") {
    throw conflict(`Machine is not bookable (status ${machine.status})`, { machineId, status: machine.status });
  }
  return machine;
}

export async function getMachineLifecycle(app: FastifyInstance, machineId: string) {
  const machine = await app.prisma.machine.findUnique({ where: { id: machineId }, select: { id: true, status: true, hourMeterReading: true, insuranceExpiresAt: true, authorityToRentRef: true, ownershipVerifiedAt: true } });
  if (!machine) throw notFound("Machine not found");
  const events = await app.prisma.machineLifecycleEvent.findMany({ where: { machineId }, orderBy: { occurredAt: "desc" }, take: 200 });
  return { machine, events };
}

export interface MachineStatusChangeInput {
  machineId: string;
  toStatus: string;
  eventType?: string;
  reason?: string | null;
  hourMeterReading?: number | null;
}

/**
 * Transition a machine's lifecycle status and append an immutable lifecycle
 * event. A reason is mandatory for the states that take a machine out of
 * service so an operator can always explain why it is unbookable.
 */
export async function changeMachineStatus(app: FastifyInstance, auth: AuthContext, input: MachineStatusChangeInput) {
  const machine = await app.prisma.machine.findUnique({ where: { id: input.machineId }, select: { id: true, status: true } });
  if (!machine) throw notFound("Machine not found");
  const blocking = new Set(["UNDER_REPAIR", "DAMAGED", "SUSPENDED", "RETIRED", "MAINTENANCE_REQUIRED"]);
  if (blocking.has(input.toStatus) && (!input.reason || input.reason.trim().length < 3)) {
    throw badRequest(`A reason is required to move a machine to ${input.toStatus}`);
  }

  const updated = await app.prisma.machine.update({
    where: { id: input.machineId },
    data: {
      status: input.toStatus as never,
      ...(input.hourMeterReading != null ? { hourMeterReading: input.hourMeterReading } : {}),
    },
  });
  const event = await app.prisma.machineLifecycleEvent.create({
    data: {
      machineId: input.machineId,
      fromStatus: machine.status as never,
      toStatus: input.toStatus as never,
      eventType: input.eventType ?? "STATUS_CHANGE",
      reason: input.reason ?? null,
      hourMeterReading: input.hourMeterReading ?? null,
      actorUserId: auth.userId,
    },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    action: "machine.status_changed",
    resourceType: "Machine",
    resourceId: input.machineId,
    before: { status: machine.status },
    after: { status: updated.status },
    reason: input.reason ?? undefined,
  });
  return { machine: updated, event };
}

/**
 * Machines advertised as available but blocked by their status. Feeds the
 * observability board (§21) so a PUBLISHED listing in a non-bookable state is
 * surfaced rather than silently booked.
 */
export async function machinesAdvertisedButBlocked(app: FastifyInstance) {
  return app.prisma.machine.findMany({
    where: { status: { in: [...NON_BOOKABLE_MACHINE_STATUSES].filter((s) => s !== "DRAFT") } },
    select: { id: true, title: true, status: true, supplierProfileId: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
}

// ---------------------------------------------------------------------------
// Booking resource requirements
// ---------------------------------------------------------------------------

export interface ResourceRequirementInput {
  resourceType: string;
  state: string;
  resourceId?: string | null;
  note?: string | null;
}

export async function setResourceRequirements(app: FastifyInstance, auth: AuthContext, bookingId: string, requirements: ResourceRequirementInput[]) {
  const booking = await app.prisma.booking.findUnique({ where: { id: bookingId }, select: { id: true } });
  if (!booking) throw notFound("Booking not found");
  const results = [];
  for (const req of requirements) {
    const row = await app.prisma.bookingResourceRequirement.upsert({
      where: { bookingId_resourceType: { bookingId, resourceType: req.resourceType as never } },
      create: {
        bookingId,
        resourceType: req.resourceType as never,
        state: req.state as never,
        resourceId: req.resourceId ?? null,
        note: req.note ?? null,
      },
      update: { state: req.state as never, resourceId: req.resourceId ?? null, note: req.note ?? null },
    });
    results.push(row);
  }
  await app.audit.record({
    actorUserId: auth.userId,
    action: "booking.resource_requirements_set",
    resourceType: "Booking",
    resourceId: bookingId,
    after: { count: results.length, types: requirements.map((r) => r.resourceType) },
  });
  return results;
}

export async function listResourceRequirements(app: FastifyInstance, bookingId: string) {
  return app.prisma.bookingResourceRequirement.findMany({ where: { bookingId }, orderBy: { resourceType: "asc" } });
}

/**
 * Server-side conflict check for a booking's window. Operator conflicts are a
 * hard constraint (reported, never silently ignored). This is a *read*: it
 * reports conflicts for the control centre without mutating the booking.
 */
export async function checkBookingResourceConflicts(app: FastifyInstance, bookingId: string) {
  const booking = await app.prisma.booking.findUnique({
    where: { id: bookingId },
    select: { id: true, machineId: true, operatorProfileId: true, lowbedVehicleId: true, technicianProfileId: true, startAt: true, endAt: true },
  });
  if (!booking) throw notFound("Booking not found");
  const conflicts = await findConflicts(
    app,
    {
      window: { startAt: booking.startAt, endAt: booking.endAt },
      machineId: booking.machineId,
      operatorProfileId: booking.operatorProfileId,
      lowbedVehicleId: booking.lowbedVehicleId,
      technicianProfileId: booking.technicianProfileId,
    },
    { bookingId: booking.id },
  );
  return { bookingId, window: { startAt: booking.startAt, endAt: booking.endAt }, conflicts, operatorConflictIsHard: true };
}

// ---------------------------------------------------------------------------
// Mining compliance review (records only — never a legal approval)
// ---------------------------------------------------------------------------

export const MINING_COMPLIANCE_DISCLAIMER =
  "Groundline records that a document was submitted, reviewed, approved, rejected or expired. It does NOT grant mineral rights, validate legal title, or approve mining operations on any regulator's behalf.";

export interface CreateComplianceInput {
  type: string;
  title: string;
  organisationId?: string | null;
  miningProjectId?: string | null;
  mineSiteId?: string | null;
  referenceNumber?: string | null;
  issuingAuthority?: string | null;
  expiresAt?: Date | null;
  notes?: string | null;
}

export async function createMiningComplianceRecord(app: FastifyInstance, auth: AuthContext, input: CreateComplianceInput) {
  const row = await app.prisma.miningComplianceRecord.create({
    data: {
      type: input.type as never,
      title: input.title,
      organisationId: input.organisationId ?? null,
      miningProjectId: input.miningProjectId ?? null,
      mineSiteId: input.mineSiteId ?? null,
      referenceNumber: input.referenceNumber ?? null,
      issuingAuthority: input.issuingAuthority ?? null,
      expiresAt: input.expiresAt ?? null,
      status: "SUBMITTED",
      submittedById: auth.userId,
      notes: input.notes ?? null,
    },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    action: "mining_compliance.submitted",
    resourceType: "MiningComplianceRecord",
    resourceId: row.id,
    after: { type: row.type, title: row.title, status: row.status },
  });
  return row;
}

export async function reviewMiningComplianceRecord(
  app: FastifyInstance,
  auth: AuthContext,
  id: string,
  decision: "APPROVED" | "REJECTED" | "EXPIRED",
  reason?: string,
) {
  const row = await app.prisma.miningComplianceRecord.findUnique({ where: { id } });
  if (!row) throw notFound("Mining compliance record not found");
  const updated = await app.prisma.miningComplianceRecord.update({
    where: { id },
    data: { status: decision as never, reviewedById: auth.userId, reviewedAt: new Date(), decisionReason: reason ?? null },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    action: `mining_compliance.${decision.toLowerCase()}`,
    resourceType: "MiningComplianceRecord",
    resourceId: id,
    before: { status: row.status },
    after: { status: updated.status },
    reason,
  });
  return updated;
}

export async function listMiningComplianceRecords(app: FastifyInstance, filters: { type?: string; status?: string; organisationId?: string } = {}) {
  return app.prisma.miningComplianceRecord.findMany({
    where: {
      ...(filters.type ? { type: filters.type as never } : {}),
      ...(filters.status ? { status: filters.status as never } : {}),
      ...(filters.organisationId ? { organisationId: filters.organisationId } : {}),
    },
    orderBy: [{ expiresAt: "asc" }, { createdAt: "desc" }],
    take: 500,
  });
}

/** Mining admin view: incomplete / pending / expired / rejected compliance. */
export async function miningComplianceDashboard(app: FastifyInstance) {
  const now = new Date();
  const [byStatus, byType, expiring] = await Promise.all([
    app.prisma.miningComplianceRecord.groupBy({ by: ["status"], _count: { _all: true } }),
    app.prisma.miningComplianceRecord.groupBy({ by: ["type"], _count: { _all: true } }),
    app.prisma.miningComplianceRecord.findMany({
      where: { expiresAt: { not: null, lte: new Date(now.getTime() + 30 * 86_400_000) }, status: { not: "EXPIRED" } },
      orderBy: { expiresAt: "asc" },
      take: 100,
    }),
  ]);
  // Any record whose expiry has passed is reported as expired even if no sweep
  // has run yet, so the board never shows a lapsed document as current.
  const lapsed = await app.prisma.miningComplianceRecord.findMany({
    where: { expiresAt: { not: null, lt: now }, status: { not: "EXPIRED" } },
    select: { id: true, type: true, title: true, expiresAt: true },
    take: 100,
  });
  return {
    disclaimer: MINING_COMPLIANCE_DISCLAIMER,
    byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
    byType: Object.fromEntries(byType.map((t) => [t.type, t._count._all])),
    expiringSoon: expiring,
    lapsedButNotMarked: lapsed,
  };
}

// ---------------------------------------------------------------------------
// Damage assessments (record + estimate; never an automatic charge)
// ---------------------------------------------------------------------------

export const DAMAGE_DISCLAIMER =
  "A damage assessment records evidence and a repair estimate only. It never charges a customer or supplier on its own — a dispute/approval must decide the final allocation.";

export interface CreateDamageInput {
  machineId: string;
  bookingId?: string | null;
  incidentId?: string | null;
  pdiOrderId?: string | null;
  classification?: string;
  responsibleParty?: string | null;
  description: string;
  repairEstimateMinor?: bigint | null;
  insuranceClaimRef?: string | null;
  evidence?: unknown;
}

export async function createDamageAssessment(app: FastifyInstance, auth: AuthContext, input: CreateDamageInput) {
  const machine = await app.prisma.machine.findUnique({ where: { id: input.machineId }, select: { id: true } });
  if (!machine) throw notFound("Machine not found");
  const row = await app.prisma.damageAssessment.create({
    data: {
      machineId: input.machineId,
      bookingId: input.bookingId ?? null,
      incidentId: input.incidentId ?? null,
      pdiOrderId: input.pdiOrderId ?? null,
      classification: input.classification ?? "NEW_DAMAGE",
      responsibleParty: input.responsibleParty ?? null,
      description: input.description,
      repairEstimateMinor: input.repairEstimateMinor ?? null,
      insuranceClaimRef: input.insuranceClaimRef ?? null,
      status: "REPORTED",
      evidenceJson: (input.evidence ?? undefined) as never,
      assessedById: auth.userId,
    },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    action: "damage_assessment.reported",
    resourceType: "DamageAssessment",
    resourceId: row.id,
    after: { machineId: input.machineId, classification: row.classification, repairEstimateMinor: (input.repairEstimateMinor ?? 0n).toString() },
  });
  return row;
}

export async function listDamageAssessments(app: FastifyInstance, filters: { machineId?: string; bookingId?: string; status?: string } = {}) {
  return app.prisma.damageAssessment.findMany({
    where: {
      ...(filters.machineId ? { machineId: filters.machineId } : {}),
      ...(filters.bookingId ? { bookingId: filters.bookingId } : {}),
      ...(filters.status ? { status: filters.status as never } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
}

export async function updateDamageAssessment(
  app: FastifyInstance,
  auth: AuthContext,
  id: string,
  input: { status?: string; responsibleParty?: string | null; finalCostMinor?: bigint | null; finalCostAllocation?: string | null; insuranceClaimRef?: string | null; decisionReason?: string | null },
) {
  const row = await app.prisma.damageAssessment.findUnique({ where: { id } });
  if (!row) throw notFound("Damage assessment not found");
  const updated = await app.prisma.damageAssessment.update({
    where: { id },
    data: {
      ...(input.status ? { status: input.status as never } : {}),
      ...(input.responsibleParty !== undefined ? { responsibleParty: input.responsibleParty } : {}),
      ...(input.finalCostMinor !== undefined ? { finalCostMinor: input.finalCostMinor } : {}),
      ...(input.finalCostAllocation !== undefined ? { finalCostAllocation: input.finalCostAllocation } : {}),
      ...(input.insuranceClaimRef !== undefined ? { insuranceClaimRef: input.insuranceClaimRef } : {}),
    },
  });
  await app.audit.record({
    actorUserId: auth.userId,
    action: "damage_assessment.updated",
    resourceType: "DamageAssessment",
    resourceId: id,
    before: { status: row.status, finalCostMinor: row.finalCostMinor?.toString() ?? null },
    after: { status: updated.status, finalCostMinor: updated.finalCostMinor?.toString() ?? null },
    reason: input.decisionReason ?? undefined,
  });
  return updated;
}
