import type { FastifyInstance } from "fastify";
import { forbidden, notFound } from "@abuja/shared";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { cursorArgs, cursorPaginationSchema, toCursorPage } from "../../lib/pagination.js";
import type { BookingStatus } from "@abuja/shared";
import { createBookingSchema, cancelBookingSchema, overrideBookingSchema, participantDecisionSchema } from "./schemas.js";
import { createBookingFromQuote, loadBooking, resolveParticipant, transitionBooking } from "./service.js";

/**
 * Booking orchestration module (Phase 5). Creation from a held quote, the
 * ping-to-confirm loop, and the guarded state machine. Confirmation links are
 * public and tokenised — they never carry financial data (brief §5.3).
 */
export async function bookingRoutes(app: FastifyInstance) {
  async function buildView(id: string) {
    const booking = await app.prisma.booking.findUniqueOrThrow({
      where: { id },
      include: {
        machine: { include: { category: true, class: true, supplierProfile: { select: { displayName: true, type: true } } } },
        participants: true,
        milestones: { orderBy: { sortOrder: "asc" } },
        paymentIntents: { orderBy: { createdAt: "desc" } },
        invoices: { orderBy: { issuedAt: "desc" } },
        pdiOrders: { include: { checklist: true } },
        dailyCheckIns: { orderBy: { occurredOn: "desc" } },
        incidents: { orderBy: { occurredAt: "desc" } },
        disputes: { orderBy: { createdAt: "desc" } },
      },
    });
    return {
      id: booking.id,
      reference: booking.reference,
      status: booking.status,
      cityId: booking.cityId,
      customerOrgId: booking.customerOrgId,
      siteAddress: booking.siteAddress,
      startAt: booking.startAt,
      endAt: booking.endAt,
      rentalDays: booking.rentalDays,
      fuelMode: booking.fuelMode,
      operatorSource: booking.operatorSource,
      currencyCode: booking.currencyCode,
      policyVersion: booking.policyVersion,
      pricing: booking.pricingSnapshotJson,
      totals: {
        subtotalMinor: booking.subtotalMinor,
        customerTotalMinor: booking.customerTotalMinor,
        depositMinor: booking.depositMinor,
        platformFeeMinor: booking.platformFeeMinor,
        supplierPayoutMinor: booking.supplierPayoutMinor,
      },
      machine: {
        id: booking.machine.id,
        title: booking.machine.title,
        category: booking.machine.category.name,
        class: booking.machine.class.name,
        supplier: booking.machine.supplierProfile.displayName,
      },
      participants: booking.participants.map((p) => ({
        id: p.id,
        partyType: p.partyType,
        displayName: p.displayName,
        status: p.status,
        respondedAt: p.respondedAt,
        reason: p.reason,
      })),
      milestones: booking.milestones.map((m) => ({
        id: m.id,
        step: m.step,
        status: m.status,
        sortOrder: m.sortOrder,
        completedAt: m.completedAt,
        dueAt: m.dueAt,
        notes: m.notes,
      })),
      paymentIntents: booking.paymentIntents.map((p) => ({
        id: p.id,
        reference: p.reference,
        status: p.status,
        amountMinor: p.amountMinor,
        authorizationUrl: p.authorizationUrl,
      })),
      invoices: booking.invoices.map((i) => ({ id: i.id, number: i.number, status: i.status, totalMinor: i.totalMinor })),
      pdi: booking.pdiOrders.map((o) => ({ id: o.id, status: o.status, summary: o.summary, checklist: o.checklist })),
      checkIns: booking.dailyCheckIns,
      incidents: booking.incidents,
      disputes: booking.disputes,
      timeline: {
        confirmedAt: booking.confirmedAt,
        paidAt: booking.paidAt,
        dispatchedAt: booking.dispatchedAt,
        activatedAt: booking.activatedAt,
        completedAt: booking.completedAt,
        cancelledAt: booking.cancelledAt,
      },
    };
  }

  app.post("/v1/bookings", { preHandler: app.requirePermission("booking:create") }, async (request, reply) => {
    const input = parseOrThrow(createBookingSchema, request.body);
    const { booking, duplicate } = await createBookingFromQuote(app, request.auth!, input);
    return reply.code(duplicate ? 200 : 201).send(jsonSafe({ ...(await buildView(booking.id)), duplicate }));
  });

  app.get("/v1/bookings", { preHandler: app.requirePermission("booking:read") }, async (request, reply) => {
    const auth = request.auth!;
    const query = parseOrThrow(cursorPaginationSchema, request.query);
    const bookings = await app.prisma.booking.findMany({
      where: auth.isPlatformStaff ? undefined : { customerUserId: auth.userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...cursorArgs(query),
    });
    const page = toCursorPage(bookings, query.limit);
    return reply.send(
      jsonSafe({
        items: page.items.map((b) => ({
          id: b.id,
          reference: b.reference,
          status: b.status,
          startAt: b.startAt,
          endAt: b.endAt,
          customerTotalMinor: b.customerTotalMinor,
          createdAt: b.createdAt,
        })),
        nextCursor: page.nextCursor,
      }),
    );
  });

  app.get("/v1/bookings/:id", { preHandler: app.requirePermission("booking:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await loadBooking(app, request.auth!, id);
    return reply.send(jsonSafe(await buildView(id)));
  });

  app.post("/v1/bookings/:id/cancel", { preHandler: app.requirePermission("booking:manage") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(cancelBookingSchema, request.body);
    const booking = await app.prisma.booking.findUnique({ where: { id } });
    if (!booking) throw notFound("Booking not found");
    if (!request.auth!.isPlatformStaff && booking.customerUserId !== request.auth!.userId) {
      throw forbidden("You do not have access to this booking");
    }
    await transitionBooking(app, request.auth!, id, "CANCELLED", { reason: input.reason });
    return reply.send(jsonSafe(await buildView(id)));
  });

  app.post(
    "/v1/bookings/:id/override",
    { preHandler: app.requirePermission("override:execute") },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const input = parseOrThrow(overrideBookingSchema, request.body);
      await transitionBooking(app, request.auth!, id, input.toStatus as BookingStatus, { reason: input.reason, override: true });
      return reply.send(jsonSafe(await buildView(id)));
    },
  );

  // Authenticated participant confirmation (e.g. a logged-in supplier).
  app.post(
    "/v1/bookings/:id/participants/:participantId/confirm",
    { preHandler: app.requirePermission("booking:read") },
    async (request, reply) => {
      const { participantId } = request.params as { id: string; participantId: string };
      const input = parseOrThrow(participantDecisionSchema, request.body);
      const participant = await app.prisma.bookingParticipant.findUnique({ where: { id: participantId } });
      if (!participant) throw notFound("Participant not found");
      await resolveParticipant(app, participant.token, input.decision, input.reason);
      return reply.send(jsonSafe(await buildView(participant.bookingId)));
    },
  );

  // --- Public, tokenised confirmation link ---------------------------------
  app.get("/v1/bookings/confirm/:token", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { token } = request.params as { token: string };
    const participant = await app.prisma.bookingParticipant.findUnique({
      where: { token },
      include: { booking: { include: { machine: true } } },
    });
    if (!participant) throw notFound("Confirmation link is invalid or has expired");
    return reply.send(
      jsonSafe({
        reference: participant.booking.reference,
        machine: participant.booking.machine.title,
        startAt: participant.booking.startAt,
        endAt: participant.booking.endAt,
        partyType: participant.partyType,
        status: participant.status,
        canRespond: participant.status === "PENDING" || participant.status === "NOTIFIED",
      }),
    );
  });

  app.post("/v1/bookings/confirm/:token", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request, reply) => {
    const { token } = request.params as { token: string };
    const input = parseOrThrow(participantDecisionSchema, request.body);
    const result = await resolveParticipant(app, token, input.decision, input.reason);
    return reply.send(jsonSafe({ ok: true, ...result }));
  });
}
