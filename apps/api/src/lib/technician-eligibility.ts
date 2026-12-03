import type { FastifyInstance } from "fastify";
import { BOOKING_OCCUPYING } from "./availability.js";

/**
 * Technician eligibility (pilot hardening, Part 3 §9 and Part 4 §10).
 *
 * A PDI technician may only be selected for a booking or assigned to a
 * pre-delivery inspection when the *server* confirms every required condition.
 * This is the single place that decision is made, so the customer order builder
 * (quote selection), the booking-creation path and the operations assignment
 * path can never disagree — and the web UI is never the only gate.
 *
 * Rules enforced here (the brief's "at minimum" set):
 *  - the technician profile exists;
 *  - the profile is `VERIFIED` (DRAFT / PENDING_VERIFICATION / REJECTED /
 *    SUSPENDED are not selectable);
 *  - no required credential has expired;
 *  - the technician is not already committed to an overlapping booking.
 *
 * Competency (machine/inspection category) and service-area coverage are
 * enforced by the caller against the specific booking where that data exists.
 */

export interface TechnicianEligibilityIssue {
  code: string;
  message: string;
}

export interface TechnicianEligibilityResult {
  eligible: boolean;
  issues: TechnicianEligibilityIssue[];
}

export interface TechnicianEligibilityOptions {
  /** When set, an overlapping booking other than this one is a conflict. */
  excludeBookingId?: string;
  /** The job window to test for an existing-assignment conflict. */
  window?: { startAt: Date; endAt: Date };
  /** Injectable clock for deterministic tests. */
  now?: Date;
}

export async function technicianEligibility(
  app: FastifyInstance,
  technicianProfileId: string,
  opts: TechnicianEligibilityOptions = {},
): Promise<TechnicianEligibilityResult> {
  const issues: TechnicianEligibilityIssue[] = [];

  const tech = await app.prisma.technicianProfile.findUnique({
    where: { id: technicianProfileId },
    include: { credentials: { select: { credentialType: true, status: true, expiresAt: true } } },
  });
  if (!tech) {
    return { eligible: false, issues: [{ code: "TECHNICIAN_NOT_FOUND", message: "Technician profile not found" }] };
  }

  if (tech.status !== "VERIFIED") {
    issues.push({
      code: "TECHNICIAN_NOT_VERIFIED",
      message: `Technician is ${tech.status} and is not selectable until verified`,
    });
  }

  const now = opts.now ?? new Date();
  const expired = tech.credentials.filter(
    (c) => c.expiresAt !== null && c.expiresAt.getTime() < now.getTime() && c.status !== "REJECTED",
  );
  if (expired.length > 0) {
    issues.push({
      code: "TECHNICIAN_CREDENTIAL_EXPIRED",
      message: `Credential expired: ${expired.map((c) => c.credentialType).join(", ")}`,
    });
  }

  if (opts.window) {
    const clash = await app.prisma.booking.findFirst({
      where: {
        ...(opts.excludeBookingId ? { id: { not: opts.excludeBookingId } } : {}),
        technicianProfileId,
        status: { in: [...BOOKING_OCCUPYING] },
        startAt: { lt: opts.window.endAt },
        endAt: { gt: opts.window.startAt },
      },
      select: { id: true, reference: true },
    });
    if (clash) {
      issues.push({
        code: "TECHNICIAN_UNAVAILABLE",
        message: `Technician is already assigned to booking ${clash.reference}`,
      });
    }
  }

  return { eligible: issues.length === 0, issues };
}
