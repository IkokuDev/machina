import type { FastifyInstance } from "fastify";
import type { LedgerDirection, LedgerEntryType, Prisma } from "@abuja/db";

/**
 * Append-only escrow ledger (brief §5.7, §9). Entries are immutable; corrections
 * are new reversing entries. Money is integer minor units (kobo) throughout.
 *
 * Convention from the platform's escrow perspective:
 *   CREDIT = funds held (money in from the customer)
 *   DEBIT  = funds released (payouts, refunds, adjustments)
 */

export interface LedgerPosting {
  bookingId?: string | null;
  paymentIntentId?: string | null;
  entryType: LedgerEntryType;
  direction: LedgerDirection;
  amountMinor: bigint;
  currencyCode: string;
  description?: string;
  metadata?: Record<string, unknown>;
  actorUserId?: string | null;
  reversesEntryId?: string | null;
}

export async function postLedger(app: FastifyInstance, postings: LedgerPosting[]) {
  if (postings.length === 0) return;
  await app.prisma.escrowLedgerEntry.createMany({
    data: postings.map((p) => ({
      bookingId: p.bookingId ?? null,
      paymentIntentId: p.paymentIntentId ?? null,
      entryType: p.entryType,
      direction: p.direction,
      amountMinor: p.amountMinor,
      currencyCode: p.currencyCode,
      description: p.description,
      metadataJson: (p.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      actorUserId: p.actorUserId ?? null,
      reversesEntryId: p.reversesEntryId ?? null,
    })),
  });
}

/** Net escrow balance for a booking: credits (held) minus debits (released). */
export async function ledgerBalanceMinor(app: FastifyInstance, bookingId: string): Promise<bigint> {
  const entries = await app.prisma.escrowLedgerEntry.groupBy({
    by: ["direction"],
    where: { bookingId },
    _sum: { amountMinor: true },
  });
  let credits = 0n;
  let debits = 0n;
  for (const e of entries) {
    if (e.direction === "CREDIT") credits += e._sum.amountMinor ?? 0n;
    else debits += e._sum.amountMinor ?? 0n;
  }
  return credits - debits;
}
