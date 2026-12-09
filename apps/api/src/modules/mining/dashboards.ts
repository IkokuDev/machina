import type { FastifyInstance } from "fastify";
import { computeUtilisation } from "@abuja/shared";
import type { AuthContext } from "../../plugins/auth.js";

/**
 * Mining dashboard summaries (brief §16).
 *
 * Each section returns numbers with an explicit unit and a stated time period —
 * a figure is never presented bare. Construction bookings are excluded by the
 * `vertical: "MINING"` filter, so the existing construction dashboards keep
 * working unchanged.
 */

const TERMINAL = ["COMPLETED", "CANCELLED", "REFUNDED", "DECLINED", "EXPIRED"] as const;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 86_400_000);
}

export async function customerMiningDashboard(app: FastifyInstance, auth: AuthContext) {
  const orgIds = auth.organisationIds;
  const projects = await app.prisma.miningProject.findMany({
    where: auth.isPlatformStaff ? { status: { not: "CANCELLED" } } : { customerOrgId: { in: orgIds } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
  });
  const bookings = await app.prisma.booking.findMany({
    where: { vertical: "MINING", ...(auth.isPlatformStaff ? {} : { customerUserId: auth.userId }) },
    include: { miningShiftLogs: true, miningProductionRecords: true, miningDowntimeRecords: true, miningChangeOrders: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
  });
  const bookingIds = bookings.map((b) => b.id);

  const shifts = await app.prisma.miningShiftLog.findMany({
    where: { bookingId: { in: bookingIds }, shiftDate: { gte: daysAgo(0) } },
    orderBy: { shiftDate: "asc" },
    take: 20,
  });
  const production = await app.prisma.miningProductionRecord.findMany({
    where: { bookingId: { in: bookingIds }, productionDate: { gte: daysAgo(30) } },
  });
  const downtime = await app.prisma.miningDowntimeRecord.findMany({
    where: { bookingId: { in: bookingIds } },
  });

  const productionByUnit: Record<string, number> = {};
  for (const r of production) productionByUnit[r.unit] = (productionByUnit[r.unit] ?? 0) + Number(r.quantity);
  const downtimeMinutes = downtime.reduce((sum, d) => sum + (d.durationMinutes ?? 0), 0);

  return {
    periodDays: 30,
    projects: {
      total: projects.length,
      active: projects.filter((p) => p.status === "ACTIVE").length,
      items: projects.map((p) => ({ id: p.id, name: p.name, reference: p.reference, status: p.status, startDate: p.startDate, expectedEndDate: p.expectedEndDate })),
    },
    activeBookings: bookings.filter((b) => !(TERMINAL as readonly string[]).includes(b.status)).length,
    upcomingShifts: shifts.map((s) => ({ id: s.id, bookingId: s.bookingId, shiftDate: s.shiftDate, shiftName: s.shiftName, startAt: s.startAt, endAt: s.endAt })),
    assignments: bookings
      .filter((b) => !(TERMINAL as readonly string[]).includes(b.status))
      .map((b) => ({ bookingId: b.id, reference: b.reference, status: b.status, machineId: b.machineId, operatorProfileId: b.operatorProfileId })),
    openChangeOrders: bookings.flatMap((b) => b.miningChangeOrders.filter((c) => c.status === "AWAITING_CUSTOMER")).map((c) => ({ id: c.id, reference: c.reference, bookingId: c.bookingId, reason: c.reason })),
    openBreakdowns: downtime.filter((d) => d.status !== "RESOLVED").map((d) => ({ id: d.id, bookingId: d.bookingId, status: d.status, faultDescription: d.faultDescription })),
    productionSummary: {
      basis: `Sum of recorded production quantities over the last 30 days, grouped by unit`,
      byUnit: productionByUnit,
    },
    downtimeSummary: {
      basis: `Total recorded downtime duration over the current bookings (minutes)`,
      totalMinutes: downtimeMinutes,
    },
    outstandingApprovals: bookings.flatMap((b) => b.miningChangeOrders.filter((c) => c.status === "AWAITING_CUSTOMER")).length,
    quoteAndPayment: {
      byStatus: bookings.reduce<Record<string, number>>((acc, b) => ({ ...acc, [b.status]: (acc[b.status] ?? 0) + 1 }), {}),
      pipelineMinor: bookings.filter((b) => !(TERMINAL as readonly string[]).includes(b.status)).reduce((s, b) => s + b.customerTotalMinor, 0n).toString(),
    },
  };
}

export async function operationsMiningDashboard(app: FastifyInstance) {
  const bookings = await app.prisma.booking.findMany({
    where: { vertical: "MINING" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
  });
  const sites = await app.prisma.mineSite.findMany({ where: { isActive: true }, take: 200 });
  const downtime = await app.prisma.miningDowntimeRecord.findMany({ take: 200 });
  const openChangeOrders = await app.prisma.miningChangeOrder.findMany({ where: { status: "AWAITING_OPERATIONS" }, take: 100 });
  const blockers = await app.prisma.mineSiteRequirement.findMany({
    where: { isMandatory: true, status: { in: ["PENDING", "REJECTED", "EXPIRED"] } },
    take: 100,
  });

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const shiftsToday = await app.prisma.miningShiftLog.count({ where: { shiftDate: { gte: today } } });
  const activeBookings = bookings.filter((b) => ["DELIVERED", "ACTIVE"].includes(b.status));
  const activeIds = activeBookings.map((b) => b.id);
  const machinesCheckedInToday = await app.prisma.miningShiftLog.findMany({
    where: { bookingId: { in: activeIds }, shiftDate: { gte: today } },
    select: { bookingId: true, machineId: true },
  });
  const checkedIn = new Set(machinesCheckedInToday.map((s) => s.bookingId));
  const missingCheckIns = activeBookings.filter((b) => !checkedIn.has(b.id)).map((b) => ({ bookingId: b.id, reference: b.reference, machineId: b.machineId }));

  return {
    activeSites: sites.length,
    mobilisationsInProgress: bookings.filter((b) => ["DISPATCH_READY", "IN_TRANSIT"].includes(b.status)).map((b) => ({ bookingId: b.id, reference: b.reference, status: b.status })),
    machinesOnSite: activeBookings.length,
    shiftStatus: { shiftsToday, period: "calendar day to now" },
    missingCheckIns,
    breakdowns: downtime.filter((d) => d.status !== "RESOLVED").map((d) => ({ id: d.id, bookingId: d.bookingId, status: d.status, faultDescription: d.faultDescription })),
    openMaintenanceEvents: downtime.filter((d) => d.type === "PLANNED" && d.status !== "RESOLVED").length,
    complianceBlockers: blockers.map((b) => ({ id: b.id, mineSiteId: b.mineSiteId, title: b.title, status: b.status })),
    delayedJobs: bookings.filter((b) => b.status === "PENDING_CONFIRMATION" && b.createdAt < daysAgo(1)).map((b) => ({ bookingId: b.id, reference: b.reference })),
    extensionRequests: openChangeOrders.map((c) => ({ id: c.id, reference: c.reference, bookingId: c.bookingId })),
    completionExceptions: bookings.filter((b) => b.status === "COMPLETION_PENDING").map((b) => ({ bookingId: b.id, reference: b.reference })),
  };
}

export async function financeMiningDashboard(app: FastifyInstance) {
  const bookings = await app.prisma.booking.findMany({ where: { vertical: "MINING" }, take: 500 });
  const shifts = await app.prisma.miningShiftLog.findMany({ take: 2000 });
  const downtime = await app.prisma.miningDowntimeRecord.findMany({ take: 500 });

  let equipmentHireRevenueMinor = 0n;
  let mobilisationRevenueMinor = 0n;
  let standbyRevenueMinor = 0n;
  const byBasis: Record<string, { count: number; grossMinor: string }> = {};
  for (const b of bookings) {
    const snapshot = b.pricingSnapshotJson as { pricingBasis?: string; lines?: { code: string; amountMinor: string }[] } | null;
    for (const line of snapshot?.lines ?? []) {
      if (line.code === "MINING_EQUIPMENT_HIRE" || line.code === "MINING_OUTPUT_CHARGE") equipmentHireRevenueMinor += BigInt(line.amountMinor);
      if (line.code === "MINING_MOBILISATION") mobilisationRevenueMinor += BigInt(line.amountMinor);
      if (line.code === "MINING_STANDBY") standbyRevenueMinor += BigInt(line.amountMinor);
    }
    const basis = snapshot?.pricingBasis ?? "UNKNOWN";
    byBasis[basis] = { count: (byBasis[basis]?.count ?? 0) + 1, grossMinor: ((BigInt(byBasis[basis]?.grossMinor ?? "0") + b.customerTotalMinor)).toString() };
  }

  const operatingHours = shifts.reduce((s, x) => s + Number(x.operatingHours), 0);
  const downtimeMinutesTotal = downtime.reduce((s, d) => s + (d.durationMinutes ?? 0), 0);
  const availableHours = operatingHours + downtimeMinutesTotal / 60;

  return {
    definitions: {
      customerFundsHeld: "Sum of customer totals on mining bookings not yet in a terminal state (minor units)",
      revenueByBasis: "Gross customer total grouped by the booking's recorded pricing basis (minor units)",
      utilisation: "Operating hours ÷ (operating + downtime hours) across recorded mining shifts, percent",
      costPerOperatingHour: "Supplier payout ÷ recorded operating hours (minor units per hour)",
    },
    miningBookings: bookings.length,
    customerFundsHeldMinor: bookings.filter((b) => !(TERMINAL as readonly string[]).includes(b.status)).reduce((s, b) => s + b.customerTotalMinor, 0n).toString(),
    equipmentHireRevenueMinor: equipmentHireRevenueMinor.toString(),
    mobilisationRevenueMinor: mobilisationRevenueMinor.toString(),
    standbyRevenueMinor: standbyRevenueMinor.toString(),
    revenueByPricingBasis: byBasis,
    utilisationPct: Number(computeUtilisation(operatingHours, availableHours).toFixed(2)),
    operatingHours,
    downtimeMinutes: downtimeMinutesTotal,
    costPerOperatingHourMinor: operatingHours > 0 ? (bookings.reduce((s, b) => s + b.supplierPayoutMinor, 0n) / BigInt(Math.round(operatingHours))).toString() : "0",
    costPerShiftMinor: shifts.length > 0 ? (bookings.reduce((s, b) => s + b.supplierPayoutMinor, 0n) / BigInt(shifts.length)).toString() : "0",
  };
}

export async function machineOwnerMiningDashboard(app: FastifyInstance, auth: AuthContext) {
  const suppliers = await app.prisma.supplierProfile.findMany({ where: { organisationId: { in: auth.organisationIds } }, select: { id: true } });
  const supplierIds = suppliers.map((s) => s.id);
  const machines = await app.prisma.machine.findMany({ where: { supplierProfileId: { in: supplierIds }, availableForMining: true }, take: 200 });
  const machineIds = machines.map((m) => m.id);
  const shifts = await app.prisma.miningShiftLog.findMany({ where: { machineId: { in: machineIds } }, take: 1000 });
  const downtime = await app.prisma.miningDowntimeRecord.findMany({ where: { machineId: { in: machineIds } }, take: 500 });
  const assignments = await app.prisma.booking.findMany({ where: { vertical: "MINING", machineId: { in: machineIds }, status: { in: ["DELIVERED", "ACTIVE"] } }, take: 100 });

  const operatingHours = shifts.reduce((s, x) => s + Number(x.operatingHours), 0);
  return {
    miningEligibleMachines: machines.map((m) => ({ id: m.id, title: m.title, status: m.status, availableForMining: m.availableForMining, availableForConstruction: m.availableForConstruction })),
    availability: { eligible: machines.length, published: machines.filter((m) => m.status === "PUBLISHED").length },
    currentSiteAssignments: assignments.map((b) => ({ bookingId: b.id, reference: b.reference, machineId: b.machineId, status: b.status, mineSiteId: b.mineSiteId })),
    operatingHours,
    utilisationPct: Number(computeUtilisation(operatingHours, operatingHours + downtime.reduce((s, d) => s + (d.durationMinutes ?? 0), 0) / 60).toFixed(2)),
    maintenanceDue: downtime.filter((d) => d.type === "PLANNED" && d.status !== "RESOLVED").map((d) => ({ id: d.id, machineId: d.machineId, status: d.status })),
    downtimeMinutes: downtime.reduce((s, d) => s + (d.durationMinutes ?? 0), 0),
    pendingApprovalsOrDocuments: machines.filter((m) => m.status !== "PUBLISHED").length,
  };
}

export async function operatorMiningDashboard(app: FastifyInstance, auth: AuthContext) {
  const profiles = await app.prisma.operatorProfile.findMany({ where: { userId: auth.userId }, select: { id: true } });
  const profileIds = profiles.map((p) => p.id);
  const bookings = await app.prisma.booking.findMany({ where: { vertical: "MINING", operatorProfileId: { in: profileIds } }, take: 200 });
  const bookingIds = bookings.map((b) => b.id);
  const shifts = await app.prisma.miningShiftLog.findMany({ where: { bookingId: { in: bookingIds } }, orderBy: { shiftDate: "asc" }, take: 100 });
  const events = await app.prisma.miningOperationalEvent.findMany({ where: { bookingId: { in: bookingIds } }, orderBy: { occurredAt: "desc" }, take: 50 });

  return {
    eligibleAssignments: bookings.filter((b) => !(TERMINAL as readonly string[]).includes(b.status)).map((b) => ({ bookingId: b.id, reference: b.reference, status: b.status, mineSiteId: b.mineSiteId })),
    upcomingShifts: shifts.filter((s) => s.shiftDate >= new Date()).map((s) => ({ id: s.id, shiftDate: s.shiftDate, shiftName: s.shiftName })),
    checkIns: events.filter((e) => e.type === "SHIFT_START" || e.type === "ARRIVED_MINE_SITE").slice(0, 20).map((e) => ({ id: e.id, type: e.type, occurredAt: e.occurredAt })),
    shiftLogs: shifts.length,
    performanceHistory: { completedAssignments: bookings.filter((b) => b.status === "COMPLETED").length },
  };
}

export async function technicianMiningDashboard(app: FastifyInstance, auth: AuthContext) {
  const profiles = await app.prisma.technicianProfile.findMany({ where: { userId: auth.userId }, select: { id: true } });
  const profileIds = profiles.map((p) => p.id);
  const orders = await app.prisma.pDIOrder.findMany({
    where: { technicianProfileId: { in: profileIds }, booking: { vertical: "MINING" } },
    include: { booking: true },
    take: 100,
  });
  return {
    assignedInspections: orders.map((o) => ({ id: o.id, status: o.status, bookingId: o.bookingId, reference: o.booking.reference, site: o.booking.siteAddress })),
    checklistCompletion: orders.filter((o) => o.status === "PASSED" || o.status === "FAILED").length,
    approvalStatus: orders.reduce<Record<string, number>>((acc, o) => ({ ...acc, [o.status]: (acc[o.status] ?? 0) + 1 }), {}),
  };
}
