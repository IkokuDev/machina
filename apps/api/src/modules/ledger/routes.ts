import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { jsonSafe } from "../../lib/json.js";
import { parseOrThrow } from "../../lib/http.js";
import { toCursorPage } from "../../lib/pagination.js";
import {
  ensureLedgerAccounts,
  getLedgerTransaction,
  ledgerAccountBalances,
  listLedgerTransactions,
  postLedgerTransaction,
  postingRulesCatalogue,
  reverseLedgerTransaction,
} from "./service.js";

/** Shared with the web console so every ledger screen carries the same caveat. */
export const LEDGER_DISCLAIMER =
  "Groundline's internal ledger and workflow records do not constitute a regulated escrow, safeguarded client-money account, or bank settlement account.";

const listQuerySchema = z.object({
  transactionType: z.string().min(1).optional(),
  bookingId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).optional(),
});

const adjustSchema = z.object({
  debitAccountCode: z.string().min(1),
  creditAccountCode: z.string().min(1),
  amountMinor: z.union([z.string().regex(/^\d+$/), z.number().int().positive()]).transform((v) => String(v)),
  currencyCode: z.string().min(1).max(8).default("NGN"),
  description: z.string().min(3).max(300),
  bookingId: z.string().nullable().optional(),
});

const reverseSchema = z.object({ reason: z.string().min(3).max(300) });

/**
 * Internal financial ledger console. Read-only views for `ledger:read`; manual
 * adjustments and reversals require `ledger:adjust` and are fully audited. The
 * ledger is an internal operational record — see LEDGER_DISCLAIMER.
 */
export async function ledgerRoutes(app: FastifyInstance) {
  app.get("/v1/admin/ledger/accounts", { preHandler: app.requirePermission("ledger:read") }, async (_request, reply) => {
    await ensureLedgerAccounts(app);
    return reply.send(jsonSafe({ disclaimer: LEDGER_DISCLAIMER, items: await ledgerAccountBalances(app) }));
  });

  app.get("/v1/admin/ledger/posting-rules", { preHandler: app.requirePermission("ledger:read") }, async (_request, reply) => {
    return reply.send(jsonSafe({ disclaimer: LEDGER_DISCLAIMER, rules: postingRulesCatalogue() }));
  });

  app.get("/v1/admin/ledger/transactions", { preHandler: app.requirePermission("ledger:read") }, async (request, reply) => {
    const query = parseOrThrow(listQuerySchema, request.query ?? {});
    const rows = await listLedgerTransactions(app, query);
    const page = toCursorPage(rows, query.limit);
    return reply.send(jsonSafe({ disclaimer: LEDGER_DISCLAIMER, items: page.items, nextCursor: page.nextCursor }));
  });

  app.get("/v1/admin/ledger/transactions/:id", { preHandler: app.requirePermission("ledger:read") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send(jsonSafe({ disclaimer: LEDGER_DISCLAIMER, transaction: await getLedgerTransaction(app, id) }));
  });

  /** Post a balanced manual correction. Reason + audit reference are mandatory. */
  app.post("/v1/admin/ledger/adjust", { preHandler: app.requirePermission("ledger:adjust") }, async (request, reply) => {
    const input = parseOrThrow(adjustSchema, request.body ?? {});
    const result = await postLedgerTransaction(app, {
      transactionType: "MANUAL_CORRECTION",
      description: input.description,
      source: "ADMIN",
      actorUserId: request.auth!.userId,
      currencyCode: input.currencyCode,
      bookingId: input.bookingId ?? null,
      legs: [
        { accountCode: input.debitAccountCode, direction: "DEBIT", amountMinor: BigInt(input.amountMinor), entryType: "MANUAL_CORRECTION" },
        { accountCode: input.creditAccountCode, direction: "CREDIT", amountMinor: BigInt(input.amountMinor), entryType: "MANUAL_CORRECTION" },
      ],
    });
    await app.audit.record({
      actorUserId: request.auth!.userId,
      action: "ledger.adjusted",
      resourceType: "LedgerTransaction",
      resourceId: result.transactionId,
      source: "ADMIN_UI",
      reason: input.description,
      after: { debitAccountCode: input.debitAccountCode, creditAccountCode: input.creditAccountCode, amountMinor: input.amountMinor },
    });
    return reply.code(201).send(jsonSafe({ disclaimer: LEDGER_DISCLAIMER, ...result }));
  });

  app.post("/v1/admin/ledger/transactions/:id/reverse", { preHandler: app.requirePermission("ledger:adjust") }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = parseOrThrow(reverseSchema, request.body ?? {});
    const result = await reverseLedgerTransaction(app, id, { reason: input.reason, actorUserId: request.auth!.userId });
    await app.audit.record({
      actorUserId: request.auth!.userId,
      action: "ledger.reversed",
      resourceType: "LedgerTransaction",
      resourceId: id,
      source: "ADMIN_UI",
      reason: input.reason,
      after: { reversalTransactionId: result.transactionId },
    });
    return reply.send(jsonSafe({ disclaimer: LEDGER_DISCLAIMER, ...result }));
  });
}
