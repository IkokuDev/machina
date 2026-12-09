import { z } from "zod";
import { ORGANISATION_MEMBER_ROLES } from "@abuja/shared";
import { cursorPaginationSchema } from "../../lib/pagination.js";

/**
 * Organisation workspace request contracts (multi-user accounts).
 *
 * Customer organisations are created through the API (application-level
 * membership, not enterprise SSO). `PLATFORM` is deliberately not a creatable
 * type: platform organisations are seeded by the platform, never self-service.
 */

const creatableOrgType = z.enum(["INDIVIDUAL", "CONTRACTOR", "SUPPLIER"]);

export const createOrganisationSchema = z.object({
  name: z.string().min(2).max(200),
  type: creatableOrgType,
  countryId: z.string().min(1).optional(),
  cityId: z.string().min(1).optional(),
  region: z.string().max(120).optional(),
  registrationNumber: z.string().max(80).optional(),
  taxId: z.string().max(80).optional(),
  contactEmail: z.string().email().max(200).optional(),
  contactPhone: z.string().max(40).optional(),
  billingEmail: z.string().email().max(200).optional(),
  billingAddress: z.string().max(400).optional(),
});

/** Type is immutable after creation (it decides which verticals may apply). */
export const updateOrganisationSchema = createOrganisationSchema.omit({ type: true }).partial();

export const inviteMemberSchema = z.object({
  email: z.string().email().max(200),
  role: z.enum(ORGANISATION_MEMBER_ROLES),
  fullName: z.string().max(160).optional(),
});

export const memberRoleChangeSchema = z.object({
  role: z.enum(ORGANISATION_MEMBER_ROLES),
  reason: z.string().max(500).optional(),
});

export const memberActionSchema = z.object({
  reason: z.string().max(500).optional(),
});

export const archiveOrganisationSchema = z.object({
  reason: z.string().max(500).optional(),
});

export const memberListQuerySchema = cursorPaginationSchema.extend({
  status: z.enum(["INVITED", "ACTIVE", "SUSPENDED", "REMOVED", "DECLINED"]).optional(),
});

export const invitationListQuerySchema = cursorPaginationSchema.extend({
  status: z.enum(["PENDING", "ACCEPTED", "DECLINED", "REVOKED", "EXPIRED"]).optional(),
});

export const orgResourceListQuerySchema = cursorPaginationSchema.extend({
  status: z.string().min(1).max(40).optional(),
});

export type CreateOrganisationInput = z.infer<typeof createOrganisationSchema>;
export type UpdateOrganisationInput = z.infer<typeof updateOrganisationSchema>;
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;
export type MemberRoleChangeInput = z.infer<typeof memberRoleChangeSchema>;
export type MemberActionInput = z.infer<typeof memberActionSchema>;
