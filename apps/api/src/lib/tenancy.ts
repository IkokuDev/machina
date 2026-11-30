import type { FastifyInstance } from "fastify";
import { forbidden, notFound } from "@abuja/shared";
import type { AuthContext } from "../plugins/auth.js";

/**
 * Organisation-level tenancy guard. Every resource that belongs to an
 * organisation (supplier, machine, operator, lowbed, technician) must be
 * filtered through one of these before it can be read or mutated. Platform
 * staff bypass tenancy by design (brief §3).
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
