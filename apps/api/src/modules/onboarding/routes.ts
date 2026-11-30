import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { badRequest, conflict, forbidden, notFound } from "@abuja/shared";
import { env } from "../../env.js";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { normalisePhone } from "../../lib/crypto.js";
import { assertSupplierAccess } from "../../lib/tenancy.js";
import { persistUpload, readUpload } from "../../lib/storage.js";
import type { AuthContext } from "../../plugins/auth.js";
import {
  assetUploadSchema,
  machinePhotoSchema,
  onboardingLowbedSchema,
  onboardingMachineSchema,
  onboardingOperatorSchema,
  onboardingSupplierSchema,
  operatorCredentialSchema,
  supplierDocumentSchema,
  updateOnboardingMachineSchema,
  updateOnboardingOperatorSchema,
} from "./schemas.js";

/**
 * Self-service supply onboarding (brief §4.2). A signed-in user — an operator,
 * a machinery owner or a lowbed provider — creates their own profile, lists
 * equipment with photos, attaches KYC documents and submits for verification.
 * Every resource here is guarded by *ownership*, not just permission, so one
 * tenant can never touch another's supply.
 */

type Scope = "SUPPLIER" | "MACHINE" | "OPERATOR" | "LOWBED" | "TECHNICIAN";
const scopeEnum = z.enum(["SUPPLIER", "MACHINE", "OPERATOR", "LOWBED", "TECHNICIAN"]);

// --- Ownership guards ------------------------------------------------------

async function requireOwnOperator(app: FastifyInstance, auth: AuthContext, operatorId: string) {
  const operator = await app.prisma.operatorProfile.findUnique({ where: { id: operatorId } });
  if (!operator) throw notFound("Operator profile not found");
  if (auth.isPlatformStaff || operator.userId === auth.userId) return operator;
  if (operator.supplierProfileId) {
    const supplier = await app.prisma.supplierProfile.findUnique({
      where: { id: operator.supplierProfileId },
    });
    if (supplier && auth.organisationIds.includes(supplier.organisationId)) return operator;
  }
  throw forbidden("You do not have access to this operator profile");
}

async function requireOwnMachine(app: FastifyInstance, auth: AuthContext, machineId: string) {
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

async function requireOwnLowbed(app: FastifyInstance, auth: AuthContext, lowbedId: string) {
  const lowbed = await app.prisma.lowbedVehicle.findUnique({
    where: { id: lowbedId },
    include: { supplierProfile: true },
  });
  if (!lowbed) throw notFound("Lowbed not found");
  if (!auth.isPlatformStaff && !auth.organisationIds.includes(lowbed.supplierProfile.organisationId)) {
    throw forbidden("You do not have access to this lowbed");
  }
  return lowbed;
}

// --- KYC checklist ---------------------------------------------------------

/** Which requirement codes are still outstanding for a scope. */
async function kycForScope(app: FastifyInstance, scope: Scope, providedCodes: string[]) {
  const requirements = await app.prisma.documentRequirement.findMany({
    where: { scope },
    orderBy: { sortOrder: "asc" },
  });
  const provided = new Set(providedCodes);
  const checklist = requirements.map((r) => ({
    code: r.code,
    name: r.name,
    isRequired: r.isRequired,
    provided: provided.has(r.code),
  }));
  const missing = checklist.filter((r) => r.isRequired && !r.provided).map((r) => r.code);
  return { requirements: checklist, missing, complete: missing.length === 0 };
}

export async function onboardingRoutes(app: FastifyInstance) {
  const selfOnly = { preHandler: app.requirePermission("onboarding:self") };

  // -------------------------------------------------------------------------
  // Assets — photo & document upload / retrieval
  // -------------------------------------------------------------------------

  app.post("/v1/assets", { preHandler: app.requirePermission("onboarding:self"), bodyLimit: env.MAX_UPLOAD_BYTES * 2 }, async (request, reply) => {
    const auth = request.auth!;
    const input = parseOrThrow(assetUploadSchema, request.body);
    const persisted = await persistUpload(input.fileName, input.dataBase64);

    const asset = await app.prisma.asset.create({
      data: {
        kind: input.kind,
        storageKey: persisted.storageKey,
        fileName: input.fileName,
        mimeType: input.mimeType,
        sizeBytes: persisted.sizeBytes,
        checksum: persisted.checksum,
        uploadedById: auth.userId,
      },
    });

    return reply.code(201).send(
      jsonSafe({
        id: asset.id,
        kind: asset.kind,
        fileName: asset.fileName,
        mimeType: asset.mimeType,
        url: `/v1/assets/${asset.id}/content`,
      }),
    );
  });

  app.get<{ Params: { id: string } }>("/v1/assets/:id/content", async (request, reply) => {
    const asset = await app.prisma.asset.findUnique({ where: { id: request.params.id } });
    if (!asset) throw notFound("Asset not found");

    // KYC documents are private: only the uploader or platform staff may read them.
    if (asset.kind === "DOCUMENT") {
      const auth = await app.loadAuthContext(request);
      if (!auth.isPlatformStaff && asset.uploadedById !== auth.userId) {
        throw forbidden("You do not have access to this document");
      }
    }

    const bytes = await readUpload(asset.storageKey);
    return reply
      .header("content-type", asset.mimeType)
      .header("cache-control", asset.kind === "DOCUMENT" ? "private, no-store" : "public, max-age=3600")
      .send(bytes);
  });

  // -------------------------------------------------------------------------
  // Overview — everything I own, with KYC status
  // -------------------------------------------------------------------------

  app.get("/v1/onboarding/me", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const orgFilter = auth.isPlatformStaff ? undefined : { organisationId: { in: auth.organisationIds } };

    const suppliers = await app.prisma.supplierProfile.findMany({
      where: orgFilter,
      include: { documents: { orderBy: { createdAt: "asc" } } },
      orderBy: { createdAt: "asc" },
    });
    const supplierIds = suppliers.map((s) => s.id);

    const operators = await app.prisma.operatorProfile.findMany({
      where: auth.isPlatformStaff
        ? undefined
        : {
            OR: [{ userId: auth.userId }, { supplierProfileId: { in: supplierIds } }],
          },
      include: {
        credentials: { orderBy: { createdAt: "asc" } },
        rates: { where: { effectiveTo: null }, orderBy: { effectiveFrom: "desc" }, take: 1 },
        competencies: { include: { class: { select: { code: true, name: true } } } },
        serviceAreas: { include: { serviceArea: { select: { code: true, name: true } } } },
      },
      orderBy: { createdAt: "asc" },
    });

    const machines = await app.prisma.machine.findMany({
      where: auth.isPlatformStaff ? undefined : { supplierProfileId: { in: supplierIds } },
      include: {
        category: { select: { code: true, name: true } },
        class: { select: { code: true, name: true } },
        photos: { orderBy: { sortOrder: "asc" }, include: { asset: true } },
        rateCards: { where: { effectiveTo: null }, orderBy: { effectiveFrom: "desc" }, take: 1 },
        preferredLowbedVehicle: { select: { id: true, plateNumber: true, payloadTons: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    const lowbeds = await app.prisma.lowbedVehicle.findMany({
      where: auth.isPlatformStaff ? undefined : { supplierProfileId: { in: supplierIds } },
      include: { rates: { where: { effectiveTo: null }, orderBy: { effectiveFrom: "desc" }, take: 1 } },
      orderBy: { createdAt: "asc" },
    });

    const supplierKyc = await Promise.all(
      suppliers.map(async (s) => ({
        supplierProfileId: s.id,
        kyc: await kycForScope(app, "SUPPLIER", s.documents.map((d) => d.docCode)),
      })),
    );
    const operatorKyc = await Promise.all(
      operators.map(async (o) => ({
        operatorProfileId: o.id,
        kyc: await kycForScope(app, "OPERATOR", o.credentials.map((c) => c.credentialType)),
      })),
    );

    return reply.send(
      jsonSafe({
        suppliers,
        operators,
        machines: machines.map((m) => ({
          ...m,
          photos: m.photos.map((p) => ({
            id: p.id,
            assetId: p.assetId,
            caption: p.caption,
            sortOrder: p.sortOrder,
            url: `/v1/assets/${p.assetId}/content`,
          })),
        })),
        lowbeds,
        kyc: { suppliers: supplierKyc, operators: operatorKyc },
      }),
    );
  });

  app.get("/v1/onboarding/requirements", selfOnly, async (request, reply) => {
    const query = parseOrThrow(z.object({ scope: scopeEnum }), request.query);
    const requirements = await app.prisma.documentRequirement.findMany({
      where: { scope: query.scope },
      orderBy: { sortOrder: "asc" },
    });
    return reply.send(
      jsonSafe({
        items: requirements.map((r) => ({
          code: r.code,
          name: r.name,
          description: r.description,
          isRequired: r.isRequired,
        })),
      }),
    );
  });

  // -------------------------------------------------------------------------
  // Supplier (machinery owner / lowbed operator) profile + KYC documents
  // -------------------------------------------------------------------------

  app.post("/v1/onboarding/supplier", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const input = parseOrThrow(onboardingSupplierSchema, request.body);

    const organisationId = input.organisationId ?? auth.organisationIds[0];
    if (!organisationId) throw badRequest("You need an organisation before you can onboard supply");
    if (!auth.isPlatformStaff && !auth.organisationIds.includes(organisationId)) {
      throw forbidden("You do not have access to this organisation");
    }

    const existing = await app.prisma.supplierProfile.findUnique({ where: { organisationId } });
    if (existing) throw conflict("A supply profile already exists for this organisation");

    const profile = await app.prisma.supplierProfile.create({
      data: {
        organisationId,
        displayName: input.displayName,
        type: input.type,
        primaryCityId: input.primaryCityId ?? null,
        notes: input.notes ?? null,
        status: "DRAFT",
      },
    });

    await app.audit.record({
      actorUserId: auth.userId,
      organisationId,
      action: "supplier.created",
      entityType: "SupplierProfile",
      entityId: profile.id,
      after: { displayName: profile.displayName, type: profile.type, selfService: true },
    });

    return reply.code(201).send(jsonSafe(profile));
  });

  app.post("/v1/onboarding/suppliers/:id/documents", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    const input = parseOrThrow(supplierDocumentSchema, request.body);
    const supplier = await assertSupplierAccess(app, auth, id);

    const requirement = await app.prisma.documentRequirement.findFirst({ where: { code: input.docCode } });
    if (!requirement) throw badRequest(`Unknown document type ${input.docCode}`);

    const doc = await app.prisma.complianceDocument.create({
      data: {
        supplierProfileId: supplier.id,
        docCode: input.docCode,
        number: input.number ?? null,
        issuedAt: input.issuedAt ?? null,
        expiresAt: input.expiresAt ?? null,
        assetId: input.assetId ?? null,
        status: "PENDING",
      },
    });

    await app.audit.record({
      actorUserId: auth.userId,
      organisationId: supplier.organisationId,
      action: "supplier.document_uploaded",
      entityType: "ComplianceDocument",
      entityId: doc.id,
      after: { docCode: doc.docCode },
    });

    return reply.code(201).send(jsonSafe(doc));
  });

  app.delete("/v1/onboarding/suppliers/:id/documents/:documentId", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const { id, documentId } = request.params as { id: string; documentId: string };
    await assertSupplierAccess(app, auth, id);
    const doc = await app.prisma.complianceDocument.findFirst({ where: { id: documentId, supplierProfileId: id } });
    if (!doc) throw notFound("Document not found");
    if (doc.status === "APPROVED") throw conflict("A reviewed document cannot be removed");
    await app.prisma.complianceDocument.delete({ where: { id: documentId } });
    return reply.send({ ok: true });
  });

  app.post("/v1/onboarding/suppliers/:id/submit", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    const supplier = await assertSupplierAccess(app, auth, id);
    if (supplier.status !== "DRAFT" && supplier.status !== "REJECTED") {
      throw conflict(`Supplier in status ${supplier.status} cannot be submitted`);
    }

    const documents = await app.prisma.complianceDocument.findMany({ where: { supplierProfileId: id } });
    const kyc = await kycForScope(app, "SUPPLIER", documents.map((d) => d.docCode));
    if (!kyc.complete) {
      throw conflict("Complete the required KYC documents before submitting", { missing: kyc.missing });
    }

    const updated = await app.prisma.supplierProfile.update({
      where: { id },
      data: { status: "PENDING_VERIFICATION" },
    });

    await app.audit.record({
      actorUserId: auth.userId,
      organisationId: supplier.organisationId,
      action: "supplier.submitted",
      entityType: "SupplierProfile",
      entityId: id,
      before: { status: supplier.status },
      after: { status: updated.status },
    });

    return reply.send(jsonSafe(updated));
  });

  // -------------------------------------------------------------------------
  // Operator profile + credentials (full KYC)
  // -------------------------------------------------------------------------

  app.post("/v1/onboarding/operators", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const input = parseOrThrow(onboardingOperatorSchema, request.body);

    if (input.supplierProfileId) await assertSupplierAccess(app, auth, input.supplierProfileId);

    const me = await app.prisma.user.findUniqueOrThrow({ where: { id: auth.userId } });
    const phone = normalisePhone(input.phone ?? me.phoneE164);

    const operator = await app.prisma.operatorProfile.create({
      data: {
        supplierProfileId: input.supplierProfileId ?? null,
        userId: auth.userId,
        fullName: input.fullName,
        phoneE164: phone,
        status: "DRAFT",
        ownerLockedBySupplierId: input.supplierProfileId ?? null,
        primaryCityId: input.primaryCityId ?? null,
        rates: input.dailyRateMinor
          ? {
              create: {
                currencyCode: "NGN",
                dailyRateMinor: input.dailyRateMinor,
                effectiveFrom: new Date(),
                createdById: auth.userId,
              },
            }
          : undefined,
      },
    });

    await replaceCompetencies(app, operator.id, input.classCodes);
    await replaceServiceAreas(app, operator.id, input.serviceAreaCodes);

    await app.audit.record({
      actorUserId: auth.userId,
      action: "operator.created",
      entityType: "OperatorProfile",
      entityId: operator.id,
      after: { fullName: operator.fullName, selfService: true },
    });

    return reply.code(201).send(jsonSafe(operator));
  });

  app.get("/v1/onboarding/operators", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const operators = await app.prisma.operatorProfile.findMany({
      where: auth.isPlatformStaff ? undefined : { userId: auth.userId },
      include: {
        credentials: { orderBy: { createdAt: "asc" } },
        rates: { where: { effectiveTo: null }, orderBy: { effectiveFrom: "desc" }, take: 1 },
        competencies: { include: { class: true } },
        serviceAreas: { include: { serviceArea: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    return reply.send(jsonSafe({ items: operators }));
  });

  app.patch("/v1/onboarding/operators/:id", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    const input = parseOrThrow(updateOnboardingOperatorSchema, request.body);
    await requireOwnOperator(app, auth, id);

    const { dailyRateMinor, classCodes, serviceAreaCodes, ...scalar } = input;
    const updated = await app.prisma.operatorProfile.update({ where: { id }, data: scalar });

    if (dailyRateMinor !== undefined) {
      await app.prisma.operatorRate.updateMany({
        where: { operatorProfileId: id, effectiveTo: null },
        data: { effectiveTo: new Date() },
      });
      await app.prisma.operatorRate.create({
        data: {
          operatorProfileId: id,
          currencyCode: "NGN",
          dailyRateMinor,
          effectiveFrom: new Date(),
          createdById: auth.userId,
        },
      });
    }
    if (classCodes) await replaceCompetencies(app, id, classCodes);
    if (serviceAreaCodes) await replaceServiceAreas(app, id, serviceAreaCodes);

    return reply.send(jsonSafe(updated));
  });

  app.post("/v1/onboarding/operators/:id/credentials", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    const input = parseOrThrow(operatorCredentialSchema, request.body);
    await requireOwnOperator(app, auth, id);

    const requirement = await app.prisma.documentRequirement.findFirst({
      where: { scope: "OPERATOR", code: input.credentialType },
    });
    if (!requirement) throw badRequest(`Unknown operator credential type ${input.credentialType}`);

    const credential = await app.prisma.operatorCredential.create({
      data: {
        operatorProfileId: id,
        credentialType: input.credentialType,
        number: input.number ?? null,
        issuedBy: input.issuedBy ?? null,
        issuedAt: input.issuedAt ?? null,
        expiresAt: input.expiresAt ?? null,
        assetId: input.assetId ?? null,
        status: "PENDING",
      },
    });

    await app.audit.record({
      actorUserId: auth.userId,
      action: "operator.credential_uploaded",
      entityType: "OperatorCredential",
      entityId: credential.id,
      after: { credentialType: credential.credentialType },
    });

    return reply.code(201).send(jsonSafe(credential));
  });

  app.delete("/v1/onboarding/operators/:id/credentials/:credentialId", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const { id, credentialId } = request.params as { id: string; credentialId: string };
    await requireOwnOperator(app, auth, id);
    const credential = await app.prisma.operatorCredential.findFirst({
      where: { id: credentialId, operatorProfileId: id },
    });
    if (!credential) throw notFound("Credential not found");
    if (credential.status === "APPROVED") throw conflict("A reviewed credential cannot be removed");
    await app.prisma.operatorCredential.delete({ where: { id: credentialId } });
    return reply.send({ ok: true });
  });

  app.post("/v1/onboarding/operators/:id/submit", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    const operator = await requireOwnOperator(app, auth, id);
    if (operator.status !== "DRAFT" && operator.status !== "REJECTED") {
      throw conflict(`Operator in status ${operator.status} cannot be submitted`);
    }

    const credentials = await app.prisma.operatorCredential.findMany({ where: { operatorProfileId: id } });
    const kyc = await kycForScope(app, "OPERATOR", credentials.map((c) => c.credentialType));
    if (!kyc.complete) {
      throw conflict("Complete the required operator KYC before submitting", { missing: kyc.missing });
    }

    const rate = await app.prisma.operatorRate.findFirst({ where: { operatorProfileId: id, effectiveTo: null } });
    if (!rate) throw conflict("Set a daily rate before submitting your operator profile");

    const updated = await app.prisma.operatorProfile.update({
      where: { id },
      data: { status: "PENDING_VERIFICATION" },
    });

    await app.audit.record({
      actorUserId: auth.userId,
      action: "operator.submitted",
      entityType: "OperatorProfile",
      entityId: id,
      before: { status: operator.status },
      after: { status: updated.status },
    });

    return reply.send(jsonSafe(updated));
  });

  // -------------------------------------------------------------------------
  // Machines (equipment listings) — photos + details + mobilisation lowbed
  // -------------------------------------------------------------------------

  app.post("/v1/onboarding/machines", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const input = parseOrThrow(onboardingMachineSchema, request.body);
    const supplier = await assertSupplierAccess(app, auth, input.supplierProfileId);

    const category = await app.prisma.machineCategory.findUnique({ where: { code: input.categoryCode } });
    if (!category) throw notFound(`Unknown machine category ${input.categoryCode}`);
    const machineClass = await app.prisma.machineClass.findFirst({
      where: { categoryId: category.id, code: input.classCode },
    });
    if (!machineClass) throw notFound(`Unknown ${input.categoryCode} class ${input.classCode}`);
    if (input.dailyRateMinor <= 0n) throw badRequest("Daily rate must be greater than zero");

    if (input.preferredLowbedVehicleId) {
      await requireSelectableLowbed(app, auth, input.preferredLowbedVehicleId);
    }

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
        preferredLowbedVehicleId: input.preferredLowbedVehicleId ?? null,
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

    await app.audit.record({
      actorUserId: auth.userId,
      organisationId: supplier.organisationId,
      action: "machine.created",
      entityType: "Machine",
      entityId: machine.id,
      after: { title: machine.title, selfService: true },
    });

    return reply.code(201).send(jsonSafe(machine));
  });

  app.patch("/v1/onboarding/machines/:id", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    const input = parseOrThrow(updateOnboardingMachineSchema, request.body);
    const machine = await requireOwnMachine(app, auth, id);
    if (machine.status === "PUBLISHED") throw conflict("Unpublish the machine before editing it");

    if (input.preferredLowbedVehicleId) {
      await requireSelectableLowbed(app, auth, input.preferredLowbedVehicleId);
    }

    const updated = await app.prisma.machine.update({ where: { id }, data: input });
    await app.audit.record({
      actorUserId: auth.userId,
      organisationId: machine.supplierProfile.organisationId,
      action: "machine.updated",
      entityType: "Machine",
      entityId: id,
      after: { preferredLowbedVehicleId: updated.preferredLowbedVehicleId },
    });
    return reply.send(jsonSafe(updated));
  });

  app.post("/v1/onboarding/machines/:id/photos", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    const input = parseOrThrow(machinePhotoSchema, request.body);
    await requireOwnMachine(app, auth, id);

    const asset = await app.prisma.asset.findUnique({ where: { id: input.assetId } });
    if (!asset) throw notFound("Uploaded asset not found");

    const photo = await app.prisma.machinePhoto.create({
      data: {
        machineId: id,
        assetId: input.assetId,
        caption: input.caption ?? null,
        sortOrder: input.sortOrder ?? 0,
      },
    });
    return reply.code(201).send(jsonSafe({ ...photo, url: `/v1/assets/${photo.assetId}/content` }));
  });

  app.delete("/v1/onboarding/machines/:id/photos/:photoId", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const { id, photoId } = request.params as { id: string; photoId: string };
    await requireOwnMachine(app, auth, id);
    await app.prisma.machinePhoto.deleteMany({ where: { id: photoId, machineId: id } });
    return reply.send({ ok: true });
  });

  app.post("/v1/onboarding/machines/:id/submit", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const { id } = request.params as { id: string };
    const machine = await requireOwnMachine(app, auth, id);
    if (machine.status !== "DRAFT") {
      throw conflict(`Machine in status ${machine.status} cannot be submitted`);
    }

    const photoCount = await app.prisma.machinePhoto.count({ where: { machineId: id } });
    if (photoCount === 0) throw conflict("Add at least one photo before submitting your equipment");

    const rate = await app.prisma.machineRateCard.findFirst({
      where: { machineId: id, effectiveTo: null },
      orderBy: { effectiveFrom: "desc" },
    });
    if (!rate || rate.dailyRateMinor <= 0n) throw conflict("A positive daily rate is required to submit");

    const updated = await app.prisma.machine.update({
      where: { id },
      data: { status: "PENDING_VERIFICATION" },
    });

    await app.audit.record({
      actorUserId: auth.userId,
      organisationId: machine.supplierProfile.organisationId,
      action: "machine.submitted",
      entityType: "Machine",
      entityId: id,
      before: { status: machine.status },
      after: { status: updated.status },
    });

    return reply.send(jsonSafe(updated));
  });

  // -------------------------------------------------------------------------
  // Lowbeds (flatbed trucks) — registration
  // -------------------------------------------------------------------------

  app.post("/v1/onboarding/lowbeds", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const input = parseOrThrow(onboardingLowbedSchema, request.body);
    const supplier = await assertSupplierAccess(app, auth, input.supplierProfileId);

    const existing = await app.prisma.lowbedVehicle.findUnique({ where: { plateNumber: input.plateNumber } });
    if (existing) throw conflict("A lowbed with that plate number already exists");
    if (input.baseMinor <= 0n) throw badRequest("Base mobilisation rate must be greater than zero");

    const lowbed = await app.prisma.lowbedVehicle.create({
      data: {
        supplierProfileId: supplier.id,
        plateNumber: input.plateNumber,
        payloadTons: input.payloadTons,
        primaryCityId: input.primaryCityId ?? supplier.primaryCityId ?? null,
        status: "PENDING_VERIFICATION",
      },
    });

    const cityId = lowbed.primaryCityId ?? (await app.prisma.city.findFirstOrThrow()).id;
    await app.prisma.lowbedRateCard.create({
      data: {
        cityId,
        lowbedVehicleId: lowbed.id,
        currencyCode: "NGN",
        baseMinor: input.baseMinor,
        perKmMinor: input.perKmMinor ?? null,
        perTonMinor: input.perTonMinor ?? null,
        effectiveFrom: new Date(),
        createdById: auth.userId,
      },
    });

    await app.audit.record({
      actorUserId: auth.userId,
      organisationId: supplier.organisationId,
      action: "lowbed.created",
      entityType: "LowbedVehicle",
      entityId: lowbed.id,
      after: { plateNumber: lowbed.plateNumber, selfService: true },
    });

    return reply.code(201).send(jsonSafe(lowbed));
  });

  app.get("/v1/onboarding/lowbeds", selfOnly, async (request, reply) => {
    const auth = request.auth!;
    const lowbeds = await app.prisma.lowbedVehicle.findMany({
      where: auth.isPlatformStaff
        ? undefined
        : { supplierProfile: { organisationId: { in: auth.organisationIds } } },
      include: { rates: { where: { effectiveTo: null }, orderBy: { effectiveFrom: "desc" }, take: 1 } },
      orderBy: { createdAt: "asc" },
    });
    return reply.send(jsonSafe({ items: lowbeds }));
  });
}

// --- small helpers ---------------------------------------------------------

async function replaceCompetencies(app: FastifyInstance, operatorProfileId: string, classCodes?: string[]) {
  if (!classCodes) return;
  await app.prisma.operatorMachineClass.deleteMany({ where: { operatorProfileId } });
  for (const code of classCodes) {
    const cls = await app.prisma.machineClass.findFirst({ where: { code } });
    if (!cls) continue;
    await app.prisma.operatorMachineClass.create({ data: { operatorProfileId, classId: cls.id } });
  }
}

async function replaceServiceAreas(app: FastifyInstance, operatorProfileId: string, areaCodes?: string[]) {
  if (!areaCodes) return;
  await app.prisma.operatorServiceArea.deleteMany({ where: { operatorProfileId } });
  for (const code of areaCodes) {
    const area = await app.prisma.serviceArea.findFirst({ where: { code } });
    if (!area) continue;
    await app.prisma.operatorServiceArea.create({ data: { operatorProfileId, serviceAreaId: area.id } });
  }
}

/** A lowbed is selectable for mobilisation if it is verified or owned by the caller. */
async function requireSelectableLowbed(app: FastifyInstance, auth: AuthContext, lowbedId: string) {
  const lowbed = await app.prisma.lowbedVehicle.findUnique({
    where: { id: lowbedId },
    include: { supplierProfile: true },
  });
  if (!lowbed) throw notFound("Lowbed not found");
  const owns = auth.organisationIds.includes(lowbed.supplierProfile.organisationId);
  if (auth.isPlatformStaff || owns || lowbed.status === "VERIFIED") return lowbed;
  throw forbidden("That lowbed is not available for selection");
}
