import type { FastifyInstance } from "fastify";
import { notFound, maskPii, type PiiField } from "@abuja/shared";

export {
  maskPii,
  maskPhone,
  maskEmail,
  maskIdNumber,
  maskBankAccount,
  maskAddress,
  maskRecord,
  type PiiField,
} from "@abuja/shared";

/**
 * Server-side PII access policy.
 *
 * Lists and detail responses must never contain a complete PII value by
 * default; they carry the *masked* form. Revealing or downloading the full
 * value is a separate, permission-gated, audited action, scoped to a single
 * resource — see the routes in `modules/audit/routes.ts`.
 *
 * This module only reads the fields that already exist on the demo/synthetic
 * records. It does not add or store any new PII, and it never fabricates
 * realistic production identifiers.
 */

export interface PiiFieldDefinition {
  /** The public field name used in the API (e.g. "phone"). */
  field: string;
  /** Which masking rule applies. */
  piiField: PiiField;
  /** Human label for the reveal prompt. */
  label: string;
  /** The stored (raw) value, for the server-side reveal only. */
  value: string | null;
}

export interface PiiResource {
  resourceType: string;
  resourceId: string;
  /** A non-sensitive label so the operator can confirm which record this is. */
  label: string;
  fields: PiiFieldDefinition[];
}

export interface PiiResourceMasked {
  resourceType: string;
  resourceId: string;
  label: string;
  fields: { field: string; label: string; masked: string | null; revealable: boolean }[];
}

/**
 * Load the PII a resource holds, server-side. Returns `null` for an unknown
 * resource type or a missing row, so a reveal can never be fished for a record
 * that does not exist. Deliberately limited to the small set of resources the
 * admin console needs.
 */
export async function loadPiiResource(
  app: FastifyInstance,
  resourceType: string,
  resourceId: string,
): Promise<PiiResource | null> {
  switch (resourceType) {
    case "User": {
      const user = await app.prisma.user.findUnique({ where: { id: resourceId } });
      if (!user) return null;
      return {
        resourceType,
        resourceId,
        label: user.fullName,
        fields: [
          { field: "phone", piiField: "phone", label: "Phone number", value: user.phoneE164 },
          { field: "email", piiField: "email", label: "Email address", value: user.email },
        ],
      };
    }
    case "ComplianceDocument": {
      const doc = await app.prisma.complianceDocument.findUnique({ where: { id: resourceId } });
      if (!doc) return null;
      return {
        resourceType,
        resourceId,
        label: `${doc.docCode}${doc.number ? ` · ${maskPii("idNumber", doc.number)}` : ""}`,
        fields: [{ field: "number", piiField: "idNumber", label: "Document number", value: doc.number }],
      };
    }
    case "Organisation": {
      const org = await app.prisma.organisation.findUnique({ where: { id: resourceId } });
      if (!org) return null;
      return {
        resourceType,
        resourceId,
        label: org.name,
        fields: [
          { field: "registrationNumber", piiField: "idNumber", label: "Registration number", value: org.registrationNumber },
          { field: "taxId", piiField: "idNumber", label: "Tax ID", value: org.taxId },
        ],
      };
    }
    default:
      return null;
  }
}

/** Masked, safe-to-render shape of a resource's PII. */
export function toMaskedPiiView(resource: PiiResource): PiiResourceMasked {
  return {
    resourceType: resource.resourceType,
    resourceId: resource.resourceId,
    label: resource.label,
    fields: resource.fields.map((f) => ({
      field: f.field,
      label: f.label,
      masked: maskPii(f.piiField, f.value),
      revealable: f.value !== null && f.value !== undefined,
    })),
  };
}

/** Derive the masked view directly, or throw NotFound for an unknown record. */
export async function maskedPiiFor(
  app: FastifyInstance,
  resourceType: string,
  resourceId: string,
): Promise<PiiResourceMasked> {
  const resource = await loadPiiResource(app, resourceType, resourceId);
  if (!resource) throw notFound("Resource not found or is not PII-bearing");
  return toMaskedPiiView(resource);
}

/**
 * KYC documents are never previewed inline. A download yields a short-lived,
 * clearly-labelled simulated URL while object storage is not wired up.
 */
export const PII_DOWNLOAD_TTL_SECONDS = 120;

export function simulatedDownloadUrl(resourceType: string, resourceId: string): { url: string; expiresAt: Date } {
  const expiresAt = new Date(Date.now() + PII_DOWNLOAD_TTL_SECONDS * 1000);
  const token = Buffer.from(`${resourceType}:${resourceId}:${expiresAt.getTime()}`).toString("base64url");
  return { url: `https://demo.groundline.local/simulated-download/${token}`, expiresAt };
}
