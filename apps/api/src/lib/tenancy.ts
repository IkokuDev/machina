import type { FastifyInstance } from "fastify";
import { forbidden, notFound, type Permission } from "@abuja/shared";
import type { AuthContext } from "../plugins/auth.js";

/**
 * Organisation-level tenancy guard. Every resource that belongs to an
 * organisation (supplier, machine, operator, lowbed, technician, project, site,
 * booking, quote) must be filtered through one of these before it can be read
 * or mutated. Platform staff bypass tenancy by design (brief §3).
 */

export async function assertSupplierAccess(
  app: FastifyInstance,
  auth: AuthContext,
  supplierProfileId: string,
) {
  const profile = await app.prisma.supplierProfile.findUnique({ where: { id: supplierProfileId } });
  if (!profile) throw notFound("Supplier profile not found");
  if (!auth.isPlatformStaff && !auth.organisationIds.includes(profile.organisationId)) {
    throw forbidden("You do not have access to this supplier");
  }
  return profile;
}

/** Confirm a machine belongs to a supplier the caller may manage. */
export async function assertMachineAccess(app: FastifyInstance, auth: AuthContext, machineId: string) {
  const machine = await app.prisma.machine.findUnique({
    where: { id: machineId },
    include: { supplierProfile: true },
  });
  if (!machine) throw notFound("Machine not found");
  if (!auth.isPlatformStaff && !auth.organisationIds.includes(machine.supplierProfile.organisationId)) {
    throw forbidden("You do not have access to this machine");
  }
  return machine;
}

// ---------------------------------------------------------------------------
// Organisation-scope guards (multi-user accounts)
// ---------------------------------------------------------------------------

/**
 * Confirm the caller may act for a specific organisation. A platform staff
 * member may act for any organisation; everyone else must hold a membership in
 * it. This is the guard every organisation-owned route must pass before it
 * touches a record — never a frontend filter.
 */
export function assertOrganisationAccess(auth: AuthContext, organisationId: string): void {
  if (auth.isPlatformStaff) return;
  if (!auth.organisationIds.includes(organisationId)) {
    throw forbidden("You do not have access to this organisation");
  }
}

/**
 * The caller's active organisation, or a hard failure. Used by routes that act
 * on "the current organisation" — the id is always resolved server-side, never
 * read from the request body or query.
 */
export function requireActiveOrganisation(auth: AuthContext): string {
  if (!auth.activeOrganisationId) {
    throw forbidden("You are not currently acting within an organisation");
  }
  return auth.activeOrganisationId;
}

/**
 * Guard for organisation-workspace routes that address an organisation by id.
 * A platform staff member may act on any organisation; everyone else must have
 * *that* organisation active. This is what stops a browser-supplied organisation
 * id from overriding the server-resolved active organisation: a member of two
 * organisations must switch (which re-validates membership and recomputes
 * permissions) before acting on the other, and the org-scoped permissions the
 * auth pipeline granted belong to the active organisation only.
 */
export function assertActiveOrganisationAccess(auth: AuthContext, organisationId: string): void {
  if (auth.isPlatformStaff) return;
  if (auth.activeOrganisationId !== organisationId) {
    throw forbidden("Switch to this organisation before acting on its records");
  }
  if (!auth.organisationIds.includes(organisationId)) {
    throw forbidden("You do not have access to this organisation");
  }
}

/** Service-level permission check, mirroring the route `requirePermission`. */
export function assertPermission(auth: AuthContext, permission: Permission): void {
  if (!auth.permissions.has(permission)) {
    throw forbidden(`Missing required permission: ${permission}`);
  }
}

/**
 * Booking access for the customer side. A caller may read a booking when they
 * are the booking's customer user, an active member of the booking's customer
 * organisation, an invited participant, or platform staff. Provider-side access
 * (machine owner, operator, lowbed, technician) is granted separately once they
 * are assigned to the booking.
 */
export async function assertBookingAccess(app: FastifyInstance, auth: AuthContext, bookingId: string) {
  const booking = await app.prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) throw notFound("Booking not found");
  if (auth.isPlatformStaff) return booking;
  if (booking.customerUserId === auth.userId) return booking;
  if (booking.customerOrgId && auth.organisationIds.includes(booking.customerOrgId)) return booking;
  const participant = await app.prisma.bookingParticipant.findFirst({
    where: { bookingId, userId: auth.userId },
    select: { id: true },
  });
  if (participant) return booking;
  throw forbidden("You do not have access to this booking");
}
