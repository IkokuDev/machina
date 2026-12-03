import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { badRequest, conflict, forbidden, notFound } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { cursorArgs, cursorPaginationSchema, toCursorPage } from "../../lib/pagination.js";
import { normalisePhone } from "../../lib/crypto.js";
import { assertMachineAccess, assertSupplierAccess } from "../../lib/tenancy.js";
import { createMachine, listVerificationQueue, publishMachine } from "./service.js";
import {
  availabilityBlockSchema,
  complianceDocumentSchema,
  createLowbedSchema,
  createMachineSchema,
  createOperatorSchema,
  createSupplierSchema,
  createTechnicianSchema,
  rateCardSchema,
  reviewDocumentSchema,
  updateLowbedSchema,
  updateMachineSchema,
  updateOperatorSchema,
  verifyOperatorSchema,
  verifySupplierSchema,
  verifyTechnicianSchema,
} from "./schemas.js";

/**
 * Supply & catalogue module (Phase 3). Lets operations onboard verified supply
 * — suppliers, machines, operators, lowbeds and technicians — plus their
 * availability blocks, entirely as data operations.
 */
const verifyQueueStatus = z.enum(["DRAFT", "PENDING_VERIFICATION", "VERIFIED", "REJECTED", "SUSPENDED"]);
const verifyQueueType = z.enum(["MACHINE_OWNER", "LOWBED_OPERATOR", "OPERATOR_AGENCY", "PDI_PROVIDER", "TURNKEY"]);

export async function supplyRoutes(app: FastifyInstance) {
  // -------------------------------------------------------------------------
  // Suppliers
  // -------------------------------------------------------------------------

  app.post(
    "/v1/supply/suppliers",
    { preHandler: app.requirePermission("supplier:manage") },
    async (request, reply) => {
      const auth = request.auth!;
      const input = parseOrThrow(createSupplierSchema, request.body);

      const organisationId = input.organisationId ?? auth.organisationIds[0];
      if (!organisationId) throw badRequest("An organisationId is required");
      if (!auth.isPlatformStaff && !auth.organisationIds.includes(organisationId)) {
        throw forbidden("You do not have access to this organisation");
      }

      const existing = await app.prisma.supplierProfile.findUnique({ where: { organisationId } });
      if (existing) throw conflict("A supplier profile already exists for this organisation");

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
        after: { displayName: profile.displayName, type: profile.type },
      });

      return reply.code(201).send(jsonSafe(profile));
    },
  );

  app.get(
    "/v1/supply/suppliers",
    { preHandler: app.requirePermission("supplier:read") },
    async (request, reply) => {
      const auth = request.auth!;
      const query = parseOrThrow(cursorPaginationSchema, request.query);
      const suppliers = await app.prisma.supplierProfile.findMany({
        where: auth.isPlatformStaff ? undefined : { organisationId: { in: auth.organisationIds } },
        include: {
          organisation: { select: { name: true } },
          _count: { select: { machines: true, operatorProfiles: true, lowbedVehicles: true, technicianProfiles: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...cursorArgs(query),
      });
      const page = toCursorPage(suppliers, query.limit);
      return reply.send(jsonSafe({ items: page.items, nextCursor: page.nextCursor }));
    },
  );

  app.get(
    "/v1/supply/suppliers/:id",
    { preHandler: app.requirePermission("supplier:read") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      await assertSupplierAccess(app, request.auth!, id);
      const supplier = await app.prisma.supplierProfile.findUniqueOrThrow({
        where: { id },
        include: {
          organisation: true,
          documents: { orderBy: { createdAt: "asc" } },
          machines: { include: { rateCards: { orderBy: { effectiveFrom: "desc" }, take: 1 } } },
          operatorProfiles: true,
          lowbedVehicles: true,
          technicianProfiles: true,
        },
      });
      return reply.send(jsonSafe(supplier));
    },
  );

  app.post(
    "/v1/supply/suppliers/:id/submit",
    { preHandler: app.requirePermission("supplier:manage") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const supplier = await assertSupplierAccess(app, request.auth!, id);
      if (supplier.status !== "DRAFT" && supplier.status !== "REJECTED") {
        throw conflict(`Supplier in status ${supplier.status} cannot be submitted`);
      }
      const updated = await app.prisma.supplierProfile.update({
        where: { id },
        data: { status: "PENDING_VERIFICATION" },
      });
      await app.audit.record({
        actorUserId: request.auth!.userId,
        organisationId: supplier.organisationId,
        action: "supplier.submitted",
        entityType: "SupplierProfile",
        entityId: id,
        before: { status: supplier.status },
        after: { status: updated.status },
      });
      return reply.send(jsonSafe(updated));
    },
  );

  app.post(
    "/v1/supply/suppliers/:id/verify",
    { preHandler: app.requirePermission("supplier:verify") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(verifySupplierSchema, request.body);
      const supplier = await app.prisma.supplierProfile.findUnique({ where: { id } });
      if (!supplier) throw notFound("Supplier not found");

      const updated = await app.prisma.supplierProfile.update({
        where: { id },
        data: {
          status: input.decision,
          verifiedAt: input.decision === "VERIFIED" ? new Date() : supplier.verifiedAt,
          verifiedById: request.auth!.userId,
        },
      });

      await app.audit.record({
        actorUserId: request.auth!.userId,
        action: "supplier.verification_decided",
        entityType: "SupplierProfile",
        entityId: id,
        before: { status: supplier.status },
        after: { status: updated.status },
        reason: input.reason,
      });

      return reply.send(jsonSafe(updated));
    },
  );

  app.post(
    "/v1/supply/suppliers/:id/documents",
    { preHandler: app.requirePermission("supplier:manage") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(complianceDocumentSchema, request.body);
      await assertSupplierAccess(app, request.auth!, id);
      const doc = await app.prisma.complianceDocument.create({
        data: {
          supplierProfileId: id,
          docCode: input.docCode,
          number: input.number ?? null,
          issuedAt: input.issuedAt ?? null,
          expiresAt: input.expiresAt ?? null,
          assetId: input.assetId ?? null,
          status: "PENDING",
        },
      });
      await app.audit.record({
        actorUserId: request.auth!.userId,
        action: "supplier.document_uploaded",
        entityType: "ComplianceDocument",
        entityId: doc.id,
        after: { docCode: doc.docCode },
      });
      return reply.code(201).send(jsonSafe(doc));
    },
  );

  app.patch(
    "/v1/supply/documents/:id",
    { preHandler: app.requirePermission("supplier:verify") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(reviewDocumentSchema, request.body);
      const doc = await app.prisma.complianceDocument.findUnique({ where: { id } });
      if (!doc) throw notFound("Document not found");
      const updated = await app.prisma.complianceDocument.update({
        where: { id },
        data: {
          status: input.status,
          rejectionReason: input.status === "REJECTED" ? input.rejectionReason ?? null : null,
          reviewedById: request.auth!.userId,
          reviewedAt: new Date(),
        },
      });
      await app.audit.record({
        actorUserId: request.auth!.userId,
        action: "supplier.document_reviewed",
        entityType: "ComplianceDocument",
        entityId: id,
        before: { status: doc.status },
        after: { status: updated.status },
      });
      return reply.send(jsonSafe(updated));
    },
  );

  app.get(
    "/v1/supply/verification-queue",
    { preHandler: app.requirePermission("supplier:verify") },
    async (request, reply) => {
      const query = parseOrThrow(
        z.object({
          status: verifyQueueStatus.optional(),
          type: verifyQueueType.optional(),
        }),
        request.query,
      );
      const items = await listVerificationQueue(app, query);
      return reply.send(jsonSafe({ items }));
    },
  );

  // -------------------------------------------------------------------------
  // Machines
  // -------------------------------------------------------------------------

  app.post(
    "/v1/supply/machines",
    { preHandler: app.requirePermission("machine:manage") },
    async (request, reply) => {
      const input = parseOrThrow(createMachineSchema, request.body);
      const machine = await createMachine(app, request.auth!, input);
      return reply.code(201).send(jsonSafe(machine));
    },
  );

  app.get(
    "/v1/supply/machines",
    { preHandler: app.requirePermission("machine:read") },
    async (request, reply) => {
      const auth = request.auth!;
      const query = parseOrThrow(cursorPaginationSchema, request.query);
      const machines = await app.prisma.machine.findMany({
        where: auth.isPlatformStaff ? undefined : { supplierProfile: { organisationId: { in: auth.organisationIds } } },
        include: {
          category: { select: { code: true, name: true } },
          class: { select: { code: true, name: true } },
          rateCards: { orderBy: { effectiveFrom: "desc" }, take: 1 },
          _count: { select: { availabilityBlocks: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...cursorArgs(query),
      });
      const page = toCursorPage(machines, query.limit);
      return reply.send(jsonSafe({ items: page.items, nextCursor: page.nextCursor }));
    },
  );

  app.get(
    "/v1/supply/machines/:id",
    { preHandler: app.requirePermission("machine:read") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      await assertMachineAccess(app, request.auth!, id);
      const machine = await app.prisma.machine.findUniqueOrThrow({
        where: { id },
        include: {
          category: true,
          class: true,
          attachments: { include: { attachmentType: true } },
          specValues: { include: { specDefinition: true } },
          rateCards: { orderBy: { effectiveFrom: "desc" } },
          availabilityBlocks: { orderBy: { startAt: "asc" } },
        },
      });
      return reply.send(jsonSafe(machine));
    },
  );

  app.patch(
    "/v1/supply/machines/:id",
    { preHandler: app.requirePermission("machine:manage") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(updateMachineSchema, request.body);
      const machine = await assertMachineAccess(app, request.auth!, id);
      const updated = await app.prisma.machine.update({ where: { id }, data: input });
      await app.audit.record({
        actorUserId: request.auth!.userId,
        organisationId: machine.supplierProfile.organisationId,
        action: "machine.updated",
        entityType: "Machine",
        entityId: id,
        before: { status: machine.status, title: machine.title },
        after: { status: updated.status, title: updated.title },
      });
      return reply.send(jsonSafe(updated));
    },
  );

  app.post(
    "/v1/supply/machines/:id/publish",
    { preHandler: app.requirePermission("machine:manage") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const machine = await publishMachine(app, request.auth!, id);
      return reply.send(jsonSafe(machine));
    },
  );

  app.post(
    "/v1/supply/machines/:id/rate-cards",
    { preHandler: app.requirePermission("machine:manage") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(rateCardSchema, request.body);
      const machine = await assertMachineAccess(app, request.auth!, id);
      if (input.dailyRateMinor <= 0n) throw badRequest("Daily rate must be greater than zero");

      // Close the currently effective card, then add the new one.
      await app.prisma.machineRateCard.updateMany({
        where: { machineId: id, effectiveTo: null },
        data: { effectiveTo: new Date() },
      });
      const card = await app.prisma.machineRateCard.create({
        data: {
          machineId: id,
          currencyCode: "NGN",
          dailyRateMinor: input.dailyRateMinor,
          weeklyRateMinor: input.weeklyRateMinor ?? null,
          monthlyRateMinor: input.monthlyRateMinor ?? null,
          minRentalDays: input.minRentalDays ?? machine.minRentalDays,
          effectiveFrom: input.effectiveFrom ?? new Date(),
          createdById: request.auth!.userId,
        },
      });
      await app.audit.record({
        actorUserId: request.auth!.userId,
        organisationId: machine.supplierProfile.organisationId,
        action: "machine.rate_card_created",
        entityType: "MachineRateCard",
        entityId: card.id,
        after: { dailyRateMinor: card.dailyRateMinor.toString() },
      });
      return reply.code(201).send(jsonSafe(card));
    },
  );

  app.post(
    "/v1/supply/machines/:id/blocks",
    { preHandler: app.requirePermission("availability:manage") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(availabilityBlockSchema, request.body);
      const machine = await assertMachineAccess(app, request.auth!, id);
      if (input.endAt.getTime() <= input.startAt.getTime()) throw badRequest("Block end must be after start");
      const block = await app.prisma.machineAvailabilityBlock.create({
        data: {
          machineId: id,
          startAt: input.startAt,
          endAt: input.endAt,
          reason: input.reason ?? null,
          source: input.source ?? "MANUAL",
          createdById: request.auth!.userId,
        },
      });
      await app.audit.record({
        actorUserId: request.auth!.userId,
        organisationId: machine.supplierProfile.organisationId,
        action: "machine.block_created",
        entityType: "MachineAvailabilityBlock",
        entityId: block.id,
        after: { startAt: block.startAt, endAt: block.endAt, reason: block.reason },
      });
      return reply.code(201).send(jsonSafe(block));
    },
  );

  app.get(
    "/v1/supply/machines/:id/blocks",
    { preHandler: app.requirePermission("availability:read") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      await assertMachineAccess(app, request.auth!, id);
      const blocks = await app.prisma.machineAvailabilityBlock.findMany({
        where: { machineId: id },
        orderBy: { startAt: "asc" },
      });
      return reply.send(jsonSafe({ items: blocks }));
    },
  );

  app.delete(
    "/v1/supply/machines/:id/blocks/:blockId",
    { preHandler: app.requirePermission("availability:manage") },
    async (request, reply) => {
      const { id, blockId } = request.params as { id: string; blockId: string };
      await assertMachineAccess(app, request.auth!, id);
      const block = await app.prisma.machineAvailabilityBlock.findFirst({ where: { id: blockId, machineId: id } });
      if (!block) throw notFound("Availability block not found");
      await app.prisma.machineAvailabilityBlock.delete({ where: { id: blockId } });
      await app.audit.record({
        actorUserId: request.auth!.userId,
        action: "machine.block_removed",
        entityType: "MachineAvailabilityBlock",
        entityId: blockId,
      });
      return reply.send({ ok: true });
    },
  );

  // -------------------------------------------------------------------------
  // Operators
  // -------------------------------------------------------------------------

  app.post(
    "/v1/supply/operators",
    { preHandler: app.requirePermission("operator:manage") },
    async (request, reply) => {
      const input = parseOrThrow(createOperatorSchema, request.body);
      if (input.supplierProfileId) await assertSupplierAccess(app, request.auth!, input.supplierProfileId);
      const phone = normalisePhone(input.phone);

      const operator = await app.prisma.operatorProfile.create({
        data: {
          supplierProfileId: input.supplierProfileId ?? null,
          fullName: input.fullName,
          phoneE164: phone,
          status: "PENDING_VERIFICATION",
          primaryCityId: input.primaryCityId ?? null,
          rates: input.dailyRateMinor
            ? {
                create: {
                  currencyCode: "NGN",
                  dailyRateMinor: input.dailyRateMinor,
                  effectiveFrom: new Date(),
                  createdById: request.auth!.userId,
                },
              }
            : undefined,
        },
      });

      if (input.classCodes?.length) {
        for (const code of input.classCodes) {
          const cls = await app.prisma.machineClass.findFirst({ where: { code } });
          if (!cls) continue;
          await app.prisma.operatorMachineClass.create({
            data: { operatorProfileId: operator.id, classId: cls.id },
          });
        }
      }
      if (input.serviceAreaCodes?.length) {
        for (const code of input.serviceAreaCodes) {
          const area = await app.prisma.serviceArea.findFirst({ where: { code } });
          if (!area) continue;
          await app.prisma.operatorServiceArea.create({
            data: { operatorProfileId: operator.id, serviceAreaId: area.id },
          });
        }
      }

      await app.audit.record({
        actorUserId: request.auth!.userId,
        action: "operator.created",
        entityType: "OperatorProfile",
        entityId: operator.id,
        after: { fullName: operator.fullName },
      });
      return reply.code(201).send(jsonSafe(operator));
    },
  );

  app.get(
    "/v1/supply/operators",
    { preHandler: app.requirePermission("operator:read") },
    async (request, reply) => {
      const auth = request.auth!;
      const query = parseOrThrow(cursorPaginationSchema, request.query);
      const operators = await app.prisma.operatorProfile.findMany({
        where: auth.isPlatformStaff
          ? undefined
          : { supplierProfile: { organisationId: { in: auth.organisationIds } } },
        include: {
          rates: { orderBy: { effectiveFrom: "desc" }, take: 1 },
          competencies: { include: { class: { select: { code: true, name: true } } } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...cursorArgs(query),
      });
      const page = toCursorPage(operators, query.limit);
      return reply.send(jsonSafe({ items: page.items, nextCursor: page.nextCursor }));
    },
  );

  app.patch(
    "/v1/supply/operators/:id",
    { preHandler: app.requirePermission("operator:manage") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(updateOperatorSchema, request.body);
      const operator = await app.prisma.operatorProfile.findUnique({ where: { id } });
      if (!operator) throw notFound("Operator not found");
      if (operator.supplierProfileId) {
        await assertSupplierAccess(app, request.auth!, operator.supplierProfileId);
      } else if (!request.auth!.isPlatformStaff) {
        throw forbidden("You do not have access to this operator");
      }

      const { dailyRateMinor, ...scalar } = input;
      const updated = await app.prisma.operatorProfile.update({ where: { id }, data: scalar });
      if (dailyRateMinor) {
        await app.prisma.operatorRate.updateMany({ where: { operatorProfileId: id, effectiveTo: null }, data: { effectiveTo: new Date() } });
        await app.prisma.operatorRate.create({
          data: {
            operatorProfileId: id,
            currencyCode: "NGN",
            dailyRateMinor,
            effectiveFrom: new Date(),
            createdById: request.auth!.userId,
          },
        });
      }
      return reply.send(jsonSafe(updated));
    },
  );

  /**
   * Platform-staff verification decision on an operator profile (UX correction
   * §5.4, §6). Sets the verification timestamp and records admin-only notes.
   * The customer-safe directory view only ever exposes VERIFIED, published
   * operators, and never returns `adminNotes`.
   */
  app.post(
    "/v1/supply/operators/:id/verify",
    { preHandler: app.requirePermission("supplier:verify") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(verifyOperatorSchema, request.body);
      const operator = await app.prisma.operatorProfile.findUnique({ where: { id } });
      if (!operator) throw notFound("Operator not found");

      const updated = await app.prisma.operatorProfile.update({
        where: { id },
        data: {
          status: input.decision,
          verifiedAt: input.decision === "VERIFIED" ? new Date() : operator.verifiedAt,
          adminNotes: input.adminNotes ?? operator.adminNotes,
        },
      });

      await app.audit.record({
        actorUserId: request.auth!.userId,
        action: "operator.verification_decided",
        entityType: "OperatorProfile",
        entityId: id,
        before: { status: operator.status },
        after: { status: updated.status },
        reason: input.reason,
      });

      return reply.send(jsonSafe(updated));
    },
  );

  // -------------------------------------------------------------------------
  // Lowbeds
  // -------------------------------------------------------------------------

  app.post(
    "/v1/supply/lowbeds",
    { preHandler: app.requirePermission("lowbed:manage") },
    async (request, reply) => {
      const input = parseOrThrow(createLowbedSchema, request.body);
      const supplier = await assertSupplierAccess(app, request.auth!, input.supplierProfileId);
      const existing = await app.prisma.lowbedVehicle.findUnique({ where: { plateNumber: input.plateNumber } });
      if (existing) throw conflict("A lowbed with that plate number already exists");

      const lowbed = await app.prisma.lowbedVehicle.create({
        data: {
          supplierProfileId: supplier.id,
          plateNumber: input.plateNumber,
          payloadTons: input.payloadTons,
          primaryCityId: input.primaryCityId ?? supplier.primaryCityId ?? null,
          status: "PENDING_VERIFICATION",
        },
      });
      if (input.baseMinor) {
        const city = lowbed.primaryCityId ?? (await app.prisma.city.findFirstOrThrow()).id;
        await app.prisma.lowbedRateCard.create({
          data: {
            cityId: city,
            lowbedVehicleId: lowbed.id,
            currencyCode: "NGN",
            baseMinor: input.baseMinor,
            perKmMinor: input.perKmMinor ?? null,
            perTonMinor: input.perTonMinor ?? null,
            effectiveFrom: new Date(),
            createdById: request.auth!.userId,
          },
        });
      }
      await app.audit.record({
        actorUserId: request.auth!.userId,
        organisationId: supplier.organisationId,
        action: "lowbed.created",
        entityType: "LowbedVehicle",
        entityId: lowbed.id,
        after: { plateNumber: lowbed.plateNumber },
      });
      return reply.code(201).send(jsonSafe(lowbed));
    },
  );

  app.get(
    "/v1/supply/lowbeds",
    { preHandler: app.requirePermission("lowbed:read") },
    async (request, reply) => {
      const auth = request.auth!;
      const query = parseOrThrow(cursorPaginationSchema, request.query);
      const lowbeds = await app.prisma.lowbedVehicle.findMany({
        where: auth.isPlatformStaff ? undefined : { supplierProfile: { organisationId: { in: auth.organisationIds } } },
        include: { rates: { orderBy: { effectiveFrom: "desc" }, take: 1 } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...cursorArgs(query),
      });
      const page = toCursorPage(lowbeds, query.limit);
      return reply.send(jsonSafe({ items: page.items, nextCursor: page.nextCursor }));
    },
  );

  app.patch(
    "/v1/supply/lowbeds/:id",
    { preHandler: app.requirePermission("lowbed:manage") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(updateLowbedSchema, request.body);
      const lowbed = await app.prisma.lowbedVehicle.findUnique({ where: { id } });
      if (!lowbed) throw notFound("Lowbed not found");
      await assertSupplierAccess(app, request.auth!, lowbed.supplierProfileId);
      const updated = await app.prisma.lowbedVehicle.update({ where: { id }, data: input });
      return reply.send(jsonSafe(updated));
    },
  );

  app.post(
    "/v1/supply/lowbeds/:id/blocks",
    { preHandler: app.requirePermission("availability:manage") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(availabilityBlockSchema, request.body);
      const lowbed = await app.prisma.lowbedVehicle.findUnique({ where: { id } });
      if (!lowbed) throw notFound("Lowbed not found");
      await assertSupplierAccess(app, request.auth!, lowbed.supplierProfileId);
      if (input.endAt.getTime() <= input.startAt.getTime()) throw badRequest("Block end must be after start");
      const block = await app.prisma.lowbedAvailabilityBlock.create({
        data: {
          lowbedVehicleId: id,
          startAt: input.startAt,
          endAt: input.endAt,
          reason: input.reason ?? null,
          source: input.source ?? "MANUAL",
          createdById: request.auth!.userId,
        },
      });
      return reply.code(201).send(jsonSafe(block));
    },
  );

  app.delete(
    "/v1/supply/lowbeds/:id/blocks/:blockId",
    { preHandler: app.requirePermission("availability:manage") },
    async (request, reply) => {
      const { id, blockId } = request.params as { id: string; blockId: string };
      const lowbed = await app.prisma.lowbedVehicle.findUnique({ where: { id } });
      if (!lowbed) throw notFound("Lowbed not found");
      await assertSupplierAccess(app, request.auth!, lowbed.supplierProfileId);
      await app.prisma.lowbedAvailabilityBlock.deleteMany({ where: { id: blockId, lowbedVehicleId: id } });
      return reply.send({ ok: true });
    },
  );

  // -------------------------------------------------------------------------
  // Technicians
  // -------------------------------------------------------------------------

  app.post(
    "/v1/supply/technicians",
    { preHandler: app.requirePermission("technician:manage") },
    async (request, reply) => {
      const input = parseOrThrow(createTechnicianSchema, request.body);
      if (input.supplierProfileId) await assertSupplierAccess(app, request.auth!, input.supplierProfileId);
      const technician = await app.prisma.technicianProfile.create({
        data: {
          supplierProfileId: input.supplierProfileId ?? null,
          fullName: input.fullName,
          phoneE164: normalisePhone(input.phone),
          status: "PENDING_VERIFICATION",
          primaryCityId: input.primaryCityId ?? null,
          pdiFeeMinor: input.pdiFeeMinor ?? null,
        },
      });
      await app.audit.record({
        actorUserId: request.auth!.userId,
        action: "technician.created",
        entityType: "TechnicianProfile",
        entityId: technician.id,
        after: { fullName: technician.fullName },
      });
      return reply.code(201).send(jsonSafe(technician));
    },
  );

  app.get(
    "/v1/supply/technicians",
    { preHandler: app.requirePermission("technician:read") },
    async (request, reply) => {
      const auth = request.auth!;
      const query = parseOrThrow(cursorPaginationSchema.extend({ status: verifyQueueStatus.optional() }), request.query);
      const technicians = await app.prisma.technicianProfile.findMany({
        where: {
          ...(auth.isPlatformStaff ? {} : { supplierProfile: { organisationId: { in: auth.organisationIds } } }),
          ...(query.status ? { status: query.status } : {}),
        },
        include: {
          credentials: { orderBy: { createdAt: "asc" } },
          serviceAreas: { include: { serviceArea: { select: { code: true, name: true } } } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...cursorArgs(query),
      });
      const page = toCursorPage(technicians, query.limit);
      return reply.send(jsonSafe({ items: page.items, nextCursor: page.nextCursor }));
    },
  );

  /**
   * Platform-staff verification decision on a PDI technician profile (pilot
   * hardening, Part 3 §8). Verifying sets `status = VERIFIED`, which is exactly
   * the condition the technician eligibility gate reads — so this decision is
   * what makes (or unmakes) a technician assignable to inspections. Reject /
   * suspend both remove the technician from selectable inventory without
   * deleting their history.
   */
  app.post(
    "/v1/supply/technicians/:id/verify",
    { preHandler: app.requirePermission("technician:manage") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(verifyTechnicianSchema, request.body);
      const technician = await app.prisma.technicianProfile.findUnique({ where: { id } });
      if (!technician) throw notFound("Technician not found");

      const updated = await app.prisma.technicianProfile.update({
        where: { id },
        data: { status: input.decision },
      });

      await app.audit.record({
        actorUserId: request.auth!.userId,
        action: "technician.verification_decided",
        entityType: "TechnicianProfile",
        entityId: id,
        before: { status: technician.status },
        after: { status: updated.status },
        reason: input.reason,
      });

      return reply.send(jsonSafe(updated));
    },
  );
}
