import type { FastifyInstance } from "fastify";

/**
 * Availability intersection (brief §5.2). A booking is confirmable only when
 * every required resource is free for the whole window. There is no ML here —
 * just explicit blocks, active holds and live bookings.
 */

export const HOLD_OCCUPYING = ["ACTIVE", "CONFIRMED"] as const;

export const BOOKING_OCCUPYING = [
  "PENDING_CONFIRMATION",
  "AWAITING_PAYMENT",
  "PAID",
  "PDI_PENDING",
  "DISPATCH_READY",
  "IN_TRANSIT",
  "DELIVERED",
  "ACTIVE",
  "COMPLETION_PENDING",
] as const;

const overlaps = (aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) =>
  aStart.getTime() < bEnd.getTime() && aEnd.getTime() > bStart.getTime();

export interface Window {
  startAt: Date;
  endAt: Date;
}

export interface ConflictExclusions {
  holdId?: string;
  bookingId?: string;
}

export interface ResourceConflict {
  resource: "MACHINE" | "OPERATOR" | "LOWBED" | "TECHNICIAN";
  reason: string;
  refId: string;
}

async function holdConflict(
  app: FastifyInstance,
  where: { machineId?: string; operatorProfileId?: string; lowbedVehicleId?: string; technicianProfileId?: string },
  w: Window,
  exclude?: ConflictExclusions,
): Promise<{ id: string } | null> {
  const existing = await app.prisma.availabilityHold.findFirst({
    where: {
      ...where,
      status: { in: [...HOLD_OCCUPYING] },
      startAt: { lt: w.endAt },
      endAt: { gt: w.startAt },
      ...(exclude?.holdId ? { id: { not: exclude.holdId } } : {}),
    },
    select: { id: true },
  });
  return existing;
}

async function bookingConflict(
  app: FastifyInstance,
  where: { machineId?: string; operatorProfileId?: string; lowbedVehicleId?: string; technicianProfileId?: string },
  w: Window,
  exclude?: ConflictExclusions,
): Promise<{ id: string; reference: string } | null> {
  const existing = await app.prisma.booking.findFirst({
    where: {
      ...where,
      status: { in: [...BOOKING_OCCUPYING] },
      startAt: { lt: w.endAt },
      endAt: { gt: w.startAt },
      ...(exclude?.bookingId ? { id: { not: exclude.bookingId } } : {}),
    },
    select: { id: true, reference: true },
  });
  return existing;
}

/** Returns every conflict across the requested resources (empty => all free). */
export async function findConflicts(
  app: FastifyInstance,
  req: {
    window: Window;
    machineId: string;
    operatorProfileId?: string | null;
    lowbedVehicleId?: string | null;
    technicianProfileId?: string | null;
  },
  exclude?: ConflictExclusions,
): Promise<ResourceConflict[]> {
  const conflicts: ResourceConflict[] = [];
  const w = req.window;

  const machineBlock = await app.prisma.machineAvailabilityBlock.findFirst({
    where: { machineId: req.machineId, startAt: { lt: w.endAt }, endAt: { gt: w.startAt } },
    select: { id: true, reason: true },
  });
  if (machineBlock) {
    conflicts.push({ resource: "MACHINE", reason: machineBlock.reason ?? "Machine blocked", refId: machineBlock.id });
  } else {
    const h = await holdConflict(app, { machineId: req.machineId }, w, exclude);
    if (h) conflicts.push({ resource: "MACHINE", reason: "Machine held for another request", refId: h.id });
    else {
      const b = await bookingConflict(app, { machineId: req.machineId }, w, exclude);
      if (b) conflicts.push({ resource: "MACHINE", reason: `Machine already booked (${b.reference})`, refId: b.id });
    }
  }

  if (req.operatorProfileId) {
    const h = await holdConflict(app, { operatorProfileId: req.operatorProfileId }, w, exclude);
    if (h) conflicts.push({ resource: "OPERATOR", reason: "Operator held", refId: h.id });
    else {
      const b = await bookingConflict(app, { operatorProfileId: req.operatorProfileId }, w, exclude);
      if (b) conflicts.push({ resource: "OPERATOR", reason: `Operator already assigned (${b.reference})`, refId: b.id });
    }
  }

  if (req.lowbedVehicleId) {
    const block = await app.prisma.lowbedAvailabilityBlock.findFirst({
      where: { lowbedVehicleId: req.lowbedVehicleId, startAt: { lt: w.endAt }, endAt: { gt: w.startAt } },
      select: { id: true, reason: true },
    });
    if (block) conflicts.push({ resource: "LOWBED", reason: block.reason ?? "Lowbed blocked", refId: block.id });
    else {
      const h = await holdConflict(app, { lowbedVehicleId: req.lowbedVehicleId }, w, exclude);
      if (h) conflicts.push({ resource: "LOWBED", reason: "Lowbed held", refId: h.id });
      else {
        const b = await bookingConflict(app, { lowbedVehicleId: req.lowbedVehicleId }, w, exclude);
        if (b) conflicts.push({ resource: "LOWBED", reason: `Lowbed already assigned (${b.reference})`, refId: b.id });
      }
    }
  }

  if (req.technicianProfileId) {
    const h = await holdConflict(app, { technicianProfileId: req.technicianProfileId }, w, exclude);
    if (h) conflicts.push({ resource: "TECHNICIAN", reason: "Technician held", refId: h.id });
    else {
      const b = await bookingConflict(app, { technicianProfileId: req.technicianProfileId }, w, exclude);
      if (b) conflicts.push({ resource: "TECHNICIAN", reason: `Technician already assigned (${b.reference})`, refId: b.id });
    }
  }

  return conflicts;
}

/** Number of nights between two dates, inclusive of the start day. */
export function rentalDaysBetween(startAt: Date, endAt: Date): number {
  const ms = endAt.getTime() - startAt.getTime();
  const days = Math.ceil(ms / (24 * 60 * 60 * 1000));
  return Math.max(1, days);
}
