import type { FastifyInstance } from "fastify";
import { badRequest, conflict, notFound } from "@abuja/shared";
import {
  DEFAULT_LEDGER_ACCOUNTS,
  POSTING_RULES,
  isBalanced,
  payableAccountForPayee,
  type LedgerDirection,
  type LedgerTransactionType,
} from "@abuja/shared";
import type { Prisma } from "@abuja/db";

/**
 * Internal financial ledger.
 *
 * This is an *internal operational ledger* — a formal, balanced, append-only
 * record of the economic meaning of platform transactions. It is NOT a bank
 * ledger, a regulated escrow account, or a safeguarded client-money account.
 *
 * Design:
 *   * Money is integer minor units (kobo) throughout — never floating point.
 *   * Every transaction is balanced (sum of debits == sum of credits).
 *   * Posting is idempotent on `idempotencyKey` and on `externalReference`, so
 *     a replayed webhook/job can never double-post.
 *   * Entries are immutable; a correction is a new reversing transaction.
 *
 * The existing `EscrowLedgerEntry` (the per-booking escrow view) is preserved
 * unchanged; this ledger is an additive, second lens over the same events. It
 * is never a second source of truth for booking *state*.
 */

export interface LedgerLegInput {
  accountCode: string;
  direction: LedgerDirection;
  amountMinor: bigint;
  entryType: string;
  currencyCode?: string;
  bookingId?: string | null;
  paymentId?: string | null;
  payoutId?: string | null;
  refundId?: string | null;
  externalReference?: string | null;
  correlationId?: string | null;
  ownerType?: string | null;
  ownerId?: string | null;
  metadata?: unknown;
}

export interface PostTransactionInput {
  transactionType: LedgerTransactionType | string;
  description: string;
  source?: string;
  idempotencyKey?: string | null;
  externalReference?: string | null;
  bookingId?: string | null;
  actorUserId?: string | null;
  currencyCode: string;
  occurredAt?: Date;
  legs: LedgerLegInput[];
}

export interface PostTransactionResult {
  transactionId: string;
  status: string;
  /** True when an existing transaction satisfied the idempotency key/reference. */
  idempotent: boolean;
}

/**
 * Materialise the seeded chart of accounts. Idempotent on the unique `code`, so
 * it is safe to call on every posting and needs no separate migration step.
 */
export async function ensureLedgerAccounts(app: FastifyInstance): Promise<void> {
  await app.prisma.ledgerAccount.createMany({
    data: DEFAULT_LEDGER_ACCOUNTS.map((a) => ({
      code: a.code,
      name: a.name,
      category: a.category,
      currencyCode: "NGN",
      active: true,
    })),
    skipDuplicates: true,
  });
}

async function assertAccountsActive(app: FastifyInstance, codes: string[]): Promise<void> {
  const unique = [...new Set(codes)];
  const accounts = await app.prisma.ledgerAccount.findMany({ where: { code: { in: unique } } });
  const found = new Map(accounts.map((a) => [a.code, a]));
  for (const code of unique) {
    const account = found.get(code);
    if (!account) throw badRequest(`Unknown ledger account code: ${code}`);
    if (!account.active) throw conflict(`Ledger account ${code} is not active`);
  }
}

/**
 * Post one balanced journal transaction. Rejects a one-sided or unbalanced
 * posting, a currency mismatch, an unknown/inactive account, and a duplicate
 * external reference. Re-posting the same idempotency key returns the original.
 */
export async function postLedgerTransaction(
  app: FastifyInstance,
  input: PostTransactionInput,
): Promise<PostTransactionResult> {
  if (input.legs.length < 2) throw badRequest("A ledger transaction needs at least two legs");
  if (!isBalanced(input.legs.map((l) => ({ direction: l.direction, amountMinor: l.amountMinor })))) {
    throw badRequest("Ledger transaction is not balanced (debits must equal credits)");
  }

  for (const leg of input.legs) {
    if (leg.currencyCode && leg.currencyCode !== input.currencyCode) {
      throw badRequest("Ledger legs must share a single currency");
    }
    if (leg.amountMinor <= 0n) throw badRequest("Ledger leg amounts must be positive");
  }

  if (input.idempotencyKey) {
    const existing = await app.prisma.ledgerTransaction.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) return { transactionId: existing.id, status: existing.status, idempotent: true };
  }
  if (input.externalReference) {
    const existing = await app.prisma.ledgerTransaction.findFirst({
      where: { externalReference: input.externalReference, status: "POSTED" },
    });
    if (existing) return { transactionId: existing.id, status: existing.status, idempotent: true };
  }

  // Materialise the chart of accounts first so a posting never fails merely
  // because the seed has not run (idempotent on the unique account code).
  await ensureLedgerAccounts(app);
  await assertAccountsActive(app, input.legs.map((l) => l.accountCode));

  const occurredAt = input.occurredAt ?? new Date();
  const transaction = await app.prisma.ledgerTransaction.create({
    data: {
      transactionType: input.transactionType,
      status: "POSTED",
      description: input.description,
      source: input.source ?? "SYSTEM",
      idempotencyKey: input.idempotencyKey ?? null,
      externalReference: input.externalReference ?? null,
      bookingId: input.bookingId ?? null,
      actorUserId: input.actorUserId ?? null,
      occurredAt,
      postedAt: occurredAt,
      entries: {
        create: input.legs.map((leg) => ({
          accountCode: leg.accountCode,
          direction: leg.direction,
          amountMinor: leg.amountMinor,
          currencyCode: leg.currencyCode ?? input.currencyCode,
          entryType: leg.entryType,
          bookingId: leg.bookingId ?? input.bookingId ?? null,
          paymentId: leg.paymentId ?? null,
          payoutId: leg.payoutId ?? null,
          refundId: leg.refundId ?? null,
          externalReference: leg.externalReference ?? null,
          correlationId: leg.correlationId ?? null,
          ownerType: leg.ownerType ?? null,
          ownerId: leg.ownerId ?? null,
          occurredAt,
          metadataJson: (leg.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        })),
      },
    },
  });

  return { transactionId: transaction.id, status: transaction.status, idempotent: false };
}

/**
 * Best-effort posting for the *existing* automatic payment/payout/refund flows.
 *
 * The internal ledger is additive: a ledger write must never turn a successful
 * provider settlement into a customer-visible failure, so a posting error here
 * is logged loudly rather than propagated. Posting is still fully idempotent —
 * a replayed webhook or a later retry cannot double-post — so the ledger can be
 * back-filled safely. This trade-off is recorded as a known limitation in
 * docs/ledger-and-reconciliation-model.md.
 */
export async function safePostLedger(
  app: FastifyInstance,
  input: PostTransactionInput,
): Promise<PostTransactionResult | null> {
  try {
    return await postLedgerTransaction(app, input);
  } catch (err) {
    app.log.error(
      { err, transactionType: input.transactionType, idempotencyKey: input.idempotencyKey },
      "internal ledger post failed (non-fatal)",
    );
    return null;
  }
}

/** Reverse a posted transaction by mirroring its legs. Entries are immutable. */
export async function reverseLedgerTransaction(
  app: FastifyInstance,
  transactionId: string,
  opts: { reason: string; actorUserId?: string | null },
): Promise<PostTransactionResult> {
  const original = await app.prisma.ledgerTransaction.findUnique({
    where: { id: transactionId },
    include: { entries: true },
  });
  if (!original) throw notFound("Ledger transaction not found");
  if (original.status !== "POSTED") throw conflict(`Cannot reverse a ${original.status} transaction`);

  const mirror: LedgerLegInput[] = original.entries.map((e) => ({
    accountCode: e.accountCode,
    direction: e.direction === "DEBIT" ? "CREDIT" : "DEBIT",
    amountMinor: e.amountMinor,
    entryType: "REVERSAL",
    currencyCode: e.currencyCode,
    bookingId: e.bookingId,
    paymentId: e.paymentId,
    payoutId: e.payoutId,
    refundId: e.refundId,
    externalReference: e.externalReference,
    correlationId: e.correlationId,
    ownerType: e.ownerType,
    ownerId: e.ownerId,
  }));

  const result = await app.prisma.$transaction(async (tx) => {
    const reversal = await tx.ledgerTransaction.create({
      data: {
        transactionType: "REVERSAL",
        status: "POSTED",
        description: `Reversal of ${original.transactionType}: ${opts.reason}`,
        source: "ADMIN",
        externalReference: original.externalReference ? `reversal:${original.externalReference}` : null,
        bookingId: original.bookingId,
        actorUserId: opts.actorUserId ?? null,
        reversesTransactionId: original.id,
        postedAt: new Date(),
        entries: {
          create: mirror.map((leg) => ({
            accountCode: leg.accountCode,
            direction: leg.direction,
            amountMinor: leg.amountMinor,
            currencyCode: leg.currencyCode ?? original.entries[0]!.currencyCode,
            entryType: "REVERSAL",
            bookingId: leg.bookingId ?? null,
            paymentId: leg.paymentId ?? null,
            payoutId: leg.payoutId ?? null,
            refundId: leg.refundId ?? null,
            externalReference: leg.externalReference ?? null,
            ownerType: leg.ownerType ?? null,
            ownerId: leg.ownerId ?? null,
          })),
        },
      },
    });
    await tx.ledgerTransaction.update({ where: { id: original.id }, data: { status: "REVERSED" } });
    return reversal;
  });

  return { transactionId: result.id, status: result.status, idempotent: false };
}

/** The payable account code for a payout payee type (re-exported for callers). */
export { payableAccountForPayee };

/** Account balances per account code, signed in the account's own convention. */
export async function ledgerAccountBalances(app: FastifyInstance) {
  const grouped = await app.prisma.ledgerEntry.groupBy({
    by: ["accountCode", "direction"],
    _sum: { amountMinor: true },
  });
  const accounts = await app.prisma.ledgerAccount.findMany({ orderBy: { code: "asc" } });
  const byCode = new Map<string, { debitMinor: bigint; creditMinor: bigint }>();
  for (const g of grouped) {
    const entry = byCode.get(g.accountCode) ?? { debitMinor: 0n, creditMinor: 0n };
    if (g.direction === "DEBIT") entry.debitMinor += g._sum.amountMinor ?? 0n;
    else entry.creditMinor += g._sum.amountMinor ?? 0n;
    byCode.set(g.accountCode, entry);
  }
  return accounts.map((a) => {
    const sums = byCode.get(a.code) ?? { debitMinor: 0n, creditMinor: 0n };
    return {
      code: a.code,
      name: a.name,
      category: a.category,
      currencyCode: a.currencyCode,
      debitMinor: sums.debitMinor,
      creditMinor: sums.creditMinor,
      balanceMinor: sums.debitMinor - sums.creditMinor,
    };
  });
}

export async function listLedgerTransactions(
  app: FastifyInstance,
  opts: { transactionType?: string; bookingId?: string; limit: number; cursor?: string },
) {
  return app.prisma.ledgerTransaction.findMany({
    where: {
      ...(opts.transactionType ? { transactionType: opts.transactionType } : {}),
      ...(opts.bookingId ? { bookingId: opts.bookingId } : {}),
    },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: opts.limit + 1,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
    include: { entries: true },
  });
}

export async function getLedgerTransaction(app: FastifyInstance, id: string) {
  const transaction = await app.prisma.ledgerTransaction.findUnique({ where: { id }, include: { entries: true } });
  if (!transaction) throw notFound("Ledger transaction not found");
  return transaction;
}

/** The documented posting-rule catalogue, surfaced to the admin console. */
export function postingRulesCatalogue() {
  return POSTING_RULES;
}
