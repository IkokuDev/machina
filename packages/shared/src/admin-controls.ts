/**
 * Admin-control primitives shared by the API and its tests.
 *
 * This module is deliberately pure and dependency-free (no Prisma, no Fastify).
 * It holds the *policy* for the admin-controls hardening phase — the rules that
 * the API enforces and that unit tests pin:
 *
 *   * PII masking policy (what a masked value looks like).
 *   * The maker-checker approval state machine + action registry.
 *   * The internal financial ledger account catalogue + posting rules.
 *   * Deterministic reconciliation matching + ageing.
 *   * Deterministic suspicious-action rules.
 *
 * Nothing here is a bank, a regulated escrow account or a safeguarded client
 * money account. The labels are intentionally neutral (internal financial
 * ledger, payment/settlement records, suspense items).
 */

import type { Permission } from "./rbac.js";

// ===========================================================================
// PII masking policy
// ===========================================================================

/**
 * Mask a value while preserving enough shape to be operationally useful:
 * the operator can recognise the record and confirm it matches what the
 * customer/party read out, without the complete value ever leaving the server
 * by default. Revealing the full value is a separate, audited action.
 */

const BULLET = "•";

function digits(value: string): string {
  return value.replace(/\D+/g, "");
}

/**
 * Phone: keep the country code and the last 2–4 digits, mask the middle.
 * `+2348012345678` -> `+234•••••5678`. Falls back to a generic mask when the
 * shape is unrecognised so a partial value is never leaked by accident.
 */
export function maskPhone(value: string | null | undefined, visibleTail = 4): string | null {
  if (!value) return value ?? null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return "";
  const plus = trimmed.startsWith("+");
  const d = digits(trimmed);
  if (d.length < visibleTail + 3) return BULLET.repeat(Math.max(trimmed.length, 4));
  const country = plus && d.length > 10 ? `+${d.slice(0, d.length - 10)}` : "";
  const national = country ? d.slice(country.length - 1) : d;
  const tail = national.slice(-visibleTail);
  const masked = BULLET.repeat(Math.max(national.length - visibleTail, 1));
  return `${country}${masked}${tail}`;
}

/**
 * Email: keep the first character of the local part and the full domain
 * (`ada.okafor@example.com` -> `a•••••••••@example.com`). A malformed value is
 * masked wholesale rather than half-revealed.
 */
export function maskEmail(value: string | null | undefined): string | null {
  if (!value) return value ?? null;
  const trimmed = value.trim();
  const at = trimmed.indexOf("@");
  if (at <= 0) return BULLET.repeat(Math.max(trimmed.length, 4));
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at);
  const head = local.slice(0, 1);
  return `${head}${BULLET.repeat(Math.max(local.length - 1, 1))}${domain}`;
}

/**
 * National ID / passport / driver licence: keep only the final characters.
 * `A01234567` -> `•••••4567`.
 */
export function maskIdNumber(value: string | null | undefined, visibleTail = 4): string | null {
  if (!value) return value ?? null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return "";
  const tail = trimmed.slice(-visibleTail);
  return `${BULLET.repeat(Math.max(trimmed.length - visibleTail, 1))}${tail}`;
}

/** Bank account number: keep only the final digits. */
export function maskBankAccount(value: string | null | undefined, visibleTail = 4): string | null {
  if (!value) return value ?? null;
  const d = digits(value);
  if (d.length === 0) return BULLET.repeat(Math.max(value.trim().length, 4));
  const tail = d.slice(-visibleTail);
  return `${BULLET.repeat(Math.max(d.length - visibleTail, 1))}${tail}`;
}

/** Address: keep the city/region, mask the street-level detail. */
export function maskAddress(value: string | null | undefined): string | null {
  if (!value) return value ?? null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return "";
  // Keep the last comma-separated segment (usually city/region); mask the rest.
  const parts = trimmed.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) return BULLET.repeat(Math.max(trimmed.length, 4));
  const locality = parts[parts.length - 1]!;
  return `${BULLET.repeat(6)}, ${locality}`;
}

export type PiiField = "phone" | "email" | "idNumber" | "bankAccount" | "address";

const MASKERS: Record<PiiField, (value: string | null | undefined) => string | null> = {
  phone: maskPhone,
  email: maskEmail,
  idNumber: maskIdNumber,
  bankAccount: maskBankAccount,
  address: maskAddress,
};

/** Apply the masking policy for a single field. */
export function maskPii(field: PiiField, value: string | null | undefined): string | null {
  return MASKERS[field](value);
}

/**
 * Mask every field of a record according to a field→PII-type map. Unknown
 * fields are passed through untouched. Used to build the "default masked"
 * representation returned to a caller who lacks `pii:reveal`.
 */
export function maskRecord<T extends Record<string, unknown>>(
  record: T,
  spec: Partial<Record<keyof T & string, PiiField>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...record };
  for (const [field, type] of Object.entries(spec) as [string, PiiField][]) {
    const value = out[field];
    out[field] = typeof value === "string" || value === null || value === undefined ? maskPii(type, value as string | null) : value;
  }
  return out;
}

// ===========================================================================
// Maker-checker approval workflow
// ===========================================================================

export const APPROVAL_STATUSES = ["PENDING", "APPROVED", "REJECTED", "CANCELLED", "EXPIRED"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

/** Only a PENDING request can be decided; terminal states are immutable. */
export const APPROVAL_TRANSITIONS: Record<ApprovalStatus, ApprovalStatus[]> = {
  PENDING: ["APPROVED", "REJECTED", "CANCELLED", "EXPIRED"],
  APPROVED: [],
  REJECTED: [],
  CANCELLED: [],
  EXPIRED: [],
};

export function isTerminalApproval(status: ApprovalStatus): boolean {
  return status !== "PENDING";
}

export const APPROVAL_RISKS = ["low", "medium", "high"] as const;
export type ApprovalRisk = (typeof APPROVAL_RISKS)[number];

/**
 * The registry of maker-checker actions. Each action names the permission
 * required to initiate it and the (separate) permission required to approve it,
 * so the permission matrix — not the action name — decides who may do what.
 */
export interface ApprovalActionSpec {
  /** The Prisma-ish resource the action operates on, e.g. "Payout". */
  resourceType: string;
  /** Human label for the queue. */
  label: string;
  /** Permission required to raise the request. */
  initiate: Permission;
  /** Permission required to approve/reject it. */
  approve: Permission;
  /** Risk classification shown in the queue. */
  risk: ApprovalRisk;
}

export const APPROVAL_ACTIONS = {
  "payout.release": {
    resourceType: "Payout",
    label: "Payout release",
    initiate: "payout:initiate",
    approve: "payout:approve",
    risk: "high",
  },
  "refund.process": {
    resourceType: "Refund",
    label: "Refund release",
    initiate: "refund:initiate",
    approve: "refund:approve",
    risk: "high",
  },
  "kyc.approve": {
    resourceType: "ComplianceDocument",
    label: "KYC / document verification",
    initiate: "kyc:approve",
    approve: "kyc:approve",
    risk: "high",
  },
  "supplier.approve": {
    resourceType: "SupplierProfile",
    label: "Supplier approval",
    initiate: "supplier:verify",
    approve: "supplier:verify",
    risk: "medium",
  },
  "config.change": {
    resourceType: "PolicyRule",
    label: "Configuration / fee change",
    initiate: "config:manage",
    approve: "config:manage",
    risk: "medium",
  },
  "booking.change": {
    resourceType: "Booking",
    label: "Manual booking change",
    initiate: "booking:manage",
    approve: "override:execute",
    risk: "high",
  },
  "user.suspend": {
    resourceType: "User",
    label: "User suspension",
    initiate: "user:suspend",
    approve: "user:reinstate",
    risk: "medium",
  },
  "user.reinstate": {
    resourceType: "User",
    label: "User reinstatement",
    initiate: "user:reinstate",
    approve: "user:suspend",
    risk: "medium",
  },
  "ledger.adjust": {
    resourceType: "LedgerTransaction",
    label: "Manual ledger adjustment",
    initiate: "ledger:adjust",
    approve: "ledger:adjust",
    risk: "high",
  },
} as const satisfies Record<string, ApprovalActionSpec>;

export type ApprovalActionType = keyof typeof APPROVAL_ACTIONS;

export function isApprovalActionType(value: string): value is ApprovalActionType {
  return Object.prototype.hasOwnProperty.call(APPROVAL_ACTIONS, value);
}

export function approvalActionSpec(type: string): ApprovalActionSpec | null {
  return isApprovalActionType(type) ? APPROVAL_ACTIONS[type] : null;
}

/**
 * The maker-checker separation rule: a user may never decide their own request.
 * Enforced server-side; this pure helper is the single source of truth for it.
 */
export function isSelfApproval(requestedByUserId: string | null | undefined, decidingUserId: string): boolean {
  return Boolean(requestedByUserId) && requestedByUserId === decidingUserId;
}

/** Should a request that has passed `expiresAt` be treated as expired? */
export function isExpired(expiresAt: Date | string | null | undefined, now: Date = new Date()): boolean {
  if (!expiresAt) return false;
  const at = typeof expiresAt === "string" ? new Date(expiresAt) : expiresAt;
  return at.getTime() <= now.getTime();
}

/** Age in minutes, floored at zero. */
export function approvalAgeMinutes(requestedAt: Date | string, now: Date = new Date()): number {
  const at = typeof requestedAt === "string" ? new Date(requestedAt) : requestedAt;
  return Math.max(0, Math.floor((now.getTime() - at.getTime()) / 60_000));
}

// ===========================================================================
// Internal financial ledger
// ===========================================================================

/**
 * Account categories the ledger must be able to distinguish. Labels are
 * intentionally neutral and must never imply a regulated bank account.
 */
export const LEDGER_ACCOUNT_CATEGORIES = [
  "CUSTOMER_FUNDS_RECORDED",
  "SUPPLIER_PAYABLE",
  "OPERATOR_PAYABLE",
  "LOWBED_PAYABLE",
  "TECHNICIAN_PAYABLE",
  "GROUNDLINE_REVENUE",
  "PAYMENT_PROVIDER_FEES",
  "REFUND_LIABILITY",
  "CHARGEBACK_RESERVE",
  "TAX_LIABILITY",
  "RECONCILIATION_SUSPENSE",
  "EXTERNAL_SETTLEMENT_CLEARING",
] as const;
export type LedgerAccountCategory = (typeof LEDGER_ACCOUNT_CATEGORIES)[number];

export const LEDGER_DIRECTIONS = ["DEBIT", "CREDIT"] as const;
export type LedgerDirection = (typeof LEDGER_DIRECTIONS)[number];

export interface LedgerAccountDefinition {
  code: string;
  name: string;
  category: LedgerAccountCategory;
  /** Which side increases the balance — informational, not enforced. */
  normalBalance: LedgerDirection;
}

/**
 * The seeded chart of accounts. Codes are stable and grouped by convention
 * (1xxx clearing/assets, 2xxx liabilities/payables, 4xxx revenue, 5xxx costs,
 * 9xxx suspense). Owners (supplier/operator/etc.) are modelled as payable
 * accounts plus an owner reference on the entry, not as one account per party.
 */
export const DEFAULT_LEDGER_ACCOUNTS: LedgerAccountDefinition[] = [
  { code: "1100", name: "External settlement clearing", category: "EXTERNAL_SETTLEMENT_CLEARING", normalBalance: "DEBIT" },
  { code: "1000", name: "Customer funds recorded in workflow", category: "CUSTOMER_FUNDS_RECORDED", normalBalance: "CREDIT" },
  { code: "2000", name: "Supplier payable", category: "SUPPLIER_PAYABLE", normalBalance: "CREDIT" },
  { code: "2010", name: "Operator payable", category: "OPERATOR_PAYABLE", normalBalance: "CREDIT" },
  { code: "2020", name: "Lowbed payable", category: "LOWBED_PAYABLE", normalBalance: "CREDIT" },
  { code: "2030", name: "Technician payable", category: "TECHNICIAN_PAYABLE", normalBalance: "CREDIT" },
  { code: "2100", name: "Refund liability", category: "REFUND_LIABILITY", normalBalance: "CREDIT" },
  { code: "2200", name: "Chargeback reserve", category: "CHARGEBACK_RESERVE", normalBalance: "CREDIT" },
  { code: "2300", name: "Tax liability", category: "TAX_LIABILITY", normalBalance: "CREDIT" },
  { code: "4000", name: "Groundline revenue", category: "GROUNDLINE_REVENUE", normalBalance: "CREDIT" },
  { code: "5000", name: "Payment-provider fees", category: "PAYMENT_PROVIDER_FEES", normalBalance: "DEBIT" },
  { code: "9000", name: "Reconciliation suspense", category: "RECONCILIATION_SUSPENSE", normalBalance: "DEBIT" },
];

/** The payable account for a payout payee type. */
export function payableAccountForPayee(payeeType: string): string {
  switch (payeeType) {
    case "SUPPLIER":
      return "2000";
    case "OPERATOR":
      return "2010";
    case "LOWBED":
      return "2020";
    case "TECHNICIAN":
      return "2030";
    default:
      return "2000";
  }
}

export const LEDGER_TRANSACTION_TYPES = [
  "PAYMENT_CONFIRMED",
  "PAYMENT_PROVIDER_FEE",
  "GROUNDLINE_FEE",
  "TAX_RECORDED",
  "PAYOUT_COMPLETED",
  "REFUND_COMPLETED",
  "CHARGEBACK_RECEIVED",
  "MANUAL_CORRECTION",
  "REVERSAL",
] as const;
export type LedgerTransactionType = (typeof LEDGER_TRANSACTION_TYPES)[number];

export interface PostingLegTemplate {
  accountCode: string | "<payee_payable>";
  direction: LedgerDirection;
  /** Which context amount this leg posts, for documentation/tests. */
  amountFrom: string;
  description: string;
}

export interface PostingRule {
  description: string;
  legs: PostingLegTemplate[];
}

/**
 * Documented posting rules. Every rule is a balanced double-entry template: the
 * sum of the debit legs equals the sum of the credit legs. The integration
 * service materialises these against real amounts; this catalogue is the
 * contract the ledger docs and tests reference.
 */
export const POSTING_RULES: Record<LedgerTransactionType, PostingRule> = {
  PAYMENT_CONFIRMED: {
    description: "Customer payment confirmed into the platform workflow.",
    legs: [
      { accountCode: "1100", direction: "DEBIT", amountFrom: "amountMinor", description: "Funds received at settlement clearing" },
      { accountCode: "1000", direction: "CREDIT", amountFrom: "amountMinor", description: "Customer funds recorded in workflow" },
    ],
  },
  PAYMENT_PROVIDER_FEE: {
    description: "Payment-provider fee recorded against settled customer funds.",
    legs: [
      { accountCode: "5000", direction: "DEBIT", amountFrom: "feeMinor", description: "Provider fee incurred" },
      { accountCode: "1000", direction: "CREDIT", amountFrom: "feeMinor", description: "Customer funds reduced by fee" },
    ],
  },
  GROUNDLINE_FEE: {
    description: "Groundline platform fee recognised as revenue.",
    legs: [
      { accountCode: "1000", direction: "DEBIT", amountFrom: "amountMinor", description: "Customer funds applied to platform fee" },
      { accountCode: "4000", direction: "CREDIT", amountFrom: "amountMinor", description: "Groundline revenue recognised" },
    ],
  },
  TAX_RECORDED: {
    description: "Tax amount recorded as a liability.",
    legs: [
      { accountCode: "1000", direction: "DEBIT", amountFrom: "amountMinor", description: "Customer funds applied to tax" },
      { accountCode: "2300", direction: "CREDIT", amountFrom: "amountMinor", description: "Tax liability recorded" },
    ],
  },
  PAYOUT_COMPLETED: {
    description: "Payout released to a supplier/operator/lowbed/technician.",
    legs: [
      { accountCode: "<payee_payable>", direction: "DEBIT", amountFrom: "amountMinor", description: "Payable settled" },
      { accountCode: "1100", direction: "CREDIT", amountFrom: "amountMinor", description: "Paid out of settlement clearing" },
    ],
  },
  REFUND_COMPLETED: {
    description: "Refund returned to the customer.",
    legs: [
      { accountCode: "2100", direction: "DEBIT", amountFrom: "amountMinor", description: "Refund liability settled" },
      { accountCode: "1100", direction: "CREDIT", amountFrom: "amountMinor", description: "Refunded out of settlement clearing" },
    ],
  },
  CHARGEBACK_RECEIVED: {
    description: "Chargeback received from the payment provider.",
    legs: [
      { accountCode: "2200", direction: "DEBIT", amountFrom: "amountMinor", description: "Chargeback reserved" },
      { accountCode: "1100", direction: "CREDIT", amountFrom: "amountMinor", description: "Clawed back from settlement clearing" },
    ],
  },
  MANUAL_CORRECTION: {
    description: "Approved manual correction between two accounts.",
    legs: [
      { accountCode: "<debit_account>", direction: "DEBIT", amountFrom: "amountMinor", description: "Correction debit" },
      { accountCode: "<credit_account>", direction: "CREDIT", amountFrom: "amountMinor", description: "Correction credit" },
    ],
  },
  REVERSAL: {
    description: "Reversal of a previously posted transaction (mirror of the original).",
    legs: [
      { accountCode: "<original_credit>", direction: "DEBIT", amountFrom: "amountMinor", description: "Reverse original credit" },
      { accountCode: "<original_debit>", direction: "CREDIT", amountFrom: "amountMinor", description: "Reverse original debit" },
    ],
  },
};

export interface LedgerLeg {
  direction: LedgerDirection;
  amountMinor: bigint;
}

/**
 * A balanced transaction must have at least one debit leg, at least one credit
 * leg, and equal totals. This is the invariant the ledger service enforces so a
 * one-sided posting can never be written.
 */
export function isBalanced(legs: LedgerLeg[]): boolean {
  if (legs.length < 2) return false;
  let debit = 0n;
  let credit = 0n;
  let debits = 0;
  let credits = 0;
  for (const leg of legs) {
    if (leg.amountMinor <= 0n) return false;
    if (leg.direction === "DEBIT") {
      debit += leg.amountMinor;
      debits += 1;
    } else {
      credit += leg.amountMinor;
      credits += 1;
    }
  }
  return debits > 0 && credits > 0 && debit === credit;
}

/** Compute the signed balance of a set of legs (debits positive). */
export function signedBalanceMinor(legs: LedgerLeg[]): bigint {
  return legs.reduce((acc, leg) => (leg.direction === "DEBIT" ? acc + leg.amountMinor : acc - leg.amountMinor), 0n);
}

// ===========================================================================
// Reconciliation
// ===========================================================================

export const RECONCILIATION_SOURCE_TYPES = [
  "INTERNAL_LEDGER",
  "PAYMENT_PROVIDER",
  "BANK_STATEMENT",
  "PAYOUT_PROVIDER",
  "REFUND_PROVIDER",
  "TAX_RECORD",
] as const;
export type ReconciliationSourceType = (typeof RECONCILIATION_SOURCE_TYPES)[number];

export const RECONCILIATION_STATUSES = [
  "UNMATCHED",
  "MATCHED",
  "PARTIAL",
  "EXCEPTION",
  "RESOLVED",
  "WAIVED",
] as const;
export type ReconciliationStatus = (typeof RECONCILIATION_STATUSES)[number];

export const RECONCILIATION_EXCEPTION_TYPES = [
  "AMOUNT_MISMATCH",
  "MISSING_INTERNAL",
  "MISSING_EXTERNAL",
  "DUPLICATE",
  "CURRENCY_MISMATCH",
  "AMBIGUOUS_MATCH",
  "AGEING",
  "MANUAL_REVIEW",
] as const;
export type ReconciliationExceptionType = (typeof RECONCILIATION_EXCEPTION_TYPES)[number];

export const AGEING_BUCKETS = ["CURRENT", "D1_3", "D4_7", "D8_30", "D31_90", "D90_PLUS"] as const;
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];

export function ageingDays(transactionDate: Date | string | null | undefined, now: Date = new Date()): number {
  if (!transactionDate) return 0;
  const at = typeof transactionDate === "string" ? new Date(transactionDate) : transactionDate;
  return Math.max(0, Math.floor((now.getTime() - at.getTime()) / 86_400_000));
}

export function ageingBucket(days: number): AgeingBucket {
  if (days <= 0) return "CURRENT";
  if (days <= 3) return "D1_3";
  if (days <= 7) return "D4_7";
  if (days <= 30) return "D8_30";
  if (days <= 90) return "D31_90";
  return "D90_PLUS";
}

export function bucketForDate(transactionDate: Date | string | null | undefined, now: Date = new Date()): AgeingBucket {
  return ageingBucket(ageingDays(transactionDate, now));
}

export interface ReconCandidate {
  externalReference?: string | null;
  internalReference?: string | null;
  bookingId?: string | null;
  amountMinor?: bigint | null;
  currency?: string | null;
  transactionDate?: Date | string | null;
}

export interface ReconRecord extends ReconCandidate {
  id: string;
  /** Where the record came from, for the explanation. */
  kind?: string;
}

export type ReconMatchRule =
  | "external_reference"
  | "internal_reference"
  | "booking_amount_currency"
  | "amount_date_window";

export interface ReconMatchResult {
  status: "MATCHED" | "EXCEPTION" | "UNMATCHED";
  matchedRecordId: string | null;
  rule: ReconMatchRule | null;
  explanation: string;
  /** A review suggestion (never an automatic final match). */
  suggestion: { recordId: string; rule: "amount_date_window" } | null;
}

function filled(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function sameRef(a: string | null | undefined, b: string | null | undefined): boolean {
  return filled(a) && filled(b) && a === b;
}

function sameAmount(a: bigint | null | undefined, b: bigint | null | undefined): boolean {
  return a != null && b != null && a === b;
}

function sameCurrency(a: string | null | undefined, b: string | null | undefined): boolean {
  return filled(a) && filled(b) && a === b;
}

function withinDays(
  a: Date | string | null | undefined,
  b: Date | string | null | undefined,
  windowDays: number,
): boolean {
  if (!a || !b) return false;
  const at = typeof a === "string" ? new Date(a) : a;
  const bt = typeof b === "string" ? new Date(b) : b;
  return Math.abs(at.getTime() - bt.getTime()) <= windowDays * 86_400_000;
}

/**
 * Deterministic matching, in the documented order:
 *   1. exact external provider reference
 *   2. exact internal payment/payout/refund reference
 *   3. booking id + amount + currency
 *   4. amount + currency + date window — a *review suggestion only*, never an
 *      automatic final match.
 *
 * An ambiguous match (more than one candidate at the same rule) is escalated to
 * exception review rather than silently resolved.
 */
export function matchReconciliationItem(
  candidate: ReconCandidate,
  records: ReconRecord[],
  opts: { dateWindowDays?: number } = {},
): ReconMatchResult {
  const windowDays = opts.dateWindowDays ?? 3;

  const byExternal = records.filter((r) => sameRef(candidate.externalReference, r.externalReference));
  if (byExternal.length === 1) {
    return {
      status: "MATCHED",
      matchedRecordId: byExternal[0]!.id,
      rule: "external_reference",
      explanation: `Matched on external reference ${candidate.externalReference}`,
      suggestion: null,
    };
  }
  if (byExternal.length > 1) {
    return {
      status: "EXCEPTION",
      matchedRecordId: null,
      rule: null,
      explanation: `External reference ${candidate.externalReference} matches ${byExternal.length} records; manual review required`,
      suggestion: null,
    };
  }

  const byInternal = records.filter((r) => sameRef(candidate.internalReference, r.internalReference));
  if (byInternal.length === 1) {
    return {
      status: "MATCHED",
      matchedRecordId: byInternal[0]!.id,
      rule: "internal_reference",
      explanation: `Matched on internal reference ${candidate.internalReference}`,
      suggestion: null,
    };
  }
  if (byInternal.length > 1) {
    return {
      status: "EXCEPTION",
      matchedRecordId: null,
      rule: null,
      explanation: `Internal reference ${candidate.internalReference} matches ${byInternal.length} records; manual review required`,
      suggestion: null,
    };
  }

  if (filled(candidate.bookingId) && candidate.amountMinor != null && filled(candidate.currency)) {
    const byBooking = records.filter(
      (r) =>
        sameRef(candidate.bookingId, r.bookingId) &&
        sameAmount(candidate.amountMinor, r.amountMinor) &&
        sameCurrency(candidate.currency, r.currency),
    );
    if (byBooking.length === 1) {
      return {
        status: "MATCHED",
        matchedRecordId: byBooking[0]!.id,
        rule: "booking_amount_currency",
        explanation: `Matched on booking ${candidate.bookingId}, amount and currency`,
        suggestion: null,
      };
    }
    if (byBooking.length > 1) {
      return {
        status: "EXCEPTION",
        matchedRecordId: null,
        rule: null,
        explanation: `Booking ${candidate.bookingId} with that amount matches ${byBooking.length} records; manual review required`,
        suggestion: null,
      };
    }
  }

  const suggestion = records.find(
    (r) => sameAmount(candidate.amountMinor, r.amountMinor) && sameCurrency(candidate.currency, r.currency) &&
      withinDays(candidate.transactionDate, r.transactionDate, windowDays),
  );
  if (suggestion) {
    return {
      status: "UNMATCHED",
      matchedRecordId: null,
      rule: null,
      explanation: "No exact match; a same-amount record exists within the date window and is offered for review only",
      suggestion: { recordId: suggestion.id, rule: "amount_date_window" },
    };
  }

  return {
    status: "UNMATCHED",
    matchedRecordId: null,
    rule: null,
    explanation: "No matching record found on any rule",
    suggestion: null,
  };
}

// ===========================================================================
// Suspicious-action rules (deterministic, not a fraud model)
// ===========================================================================

export const ALERT_SEVERITIES = ["info", "warning", "critical"] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const ALERT_RULES = [
  "repeated_denials",
  "rapid_money_attempts",
  "pii_access_threshold",
  "single_user_sensitive_volume",
  "self_approval_attempt",
  "repeated_provider_failures",
] as const;
export type AlertRuleKey = (typeof ALERT_RULES)[number];

export interface AlertThresholds {
  windowMinutes: number;
  deniedCount: number;
  moneyAttemptCount: number;
  piiAccessCount: number;
  sensitiveVolumeCount: number;
  providerFailureCount: number;
}

export const DEFAULT_ALERT_THRESHOLDS: AlertThresholds = {
  windowMinutes: 30,
  deniedCount: 5,
  moneyAttemptCount: 3,
  piiAccessCount: 10,
  sensitiveVolumeCount: 8,
  providerFailureCount: 3,
};

/** Actions that are considered "money movement" for the rapid-attempt rule. */
export const MONEY_ACTIONS: string[] = [
  "payout.released",
  "payout.approved",
  "refund.requested",
  "refund.processed",
  "refund.approved",
  "ledger.adjust",
];

/** Actions that are considered "sensitive" for the volume rule. */
export const SENSITIVE_ACTIONS: string[] = [
  ...MONEY_ACTIONS,
  "approval.initiated",
  "pii.revealed",
  "pii.downloaded",
  "config.changed",
  "booking.overridden",
  "user.suspended",
  "user.reinstated",
];

export const PII_ACTIONS: string[] = ["pii.revealed", "pii.downloaded"];

export interface AlertEventInput {
  id: string;
  actorUserId?: string | null;
  action: string;
  outcome: "SUCCESS" | "FAILURE" | "DENIED" | "PENDING";
  resourceType?: string | null;
  occurredAt: Date | string;
}

export interface AlertFinding {
  rule: AlertRuleKey;
  severity: AlertSeverity;
  actorUserId: string | null;
  count: number;
  windowMinutes: number;
  message: string;
}

function toTime(value: Date | string): number {
  return (typeof value === "string" ? new Date(value) : value).getTime();
}

/**
 * Evaluate the deterministic suspicious-action rules over a window of recent
 * audit events. Grouped by actor; returns one finding per (rule, actor) that
 * crosses its threshold. No machine learning, no opaque scoring.
 */
export function evaluateAlerts(
  events: AlertEventInput[],
  thresholds: Partial<AlertThresholds> = {},
  now: Date = new Date(),
): AlertFinding[] {
  const t = { ...DEFAULT_ALERT_THRESHOLDS, ...thresholds };
  const windowStart = now.getTime() - t.windowMinutes * 60_000;
  const recent = events.filter((e) => toTime(e.occurredAt) >= windowStart);

  const byActor = new Map<string, AlertEventInput[]>();
  for (const e of recent) {
    const key = e.actorUserId ?? "__system__";
    const list = byActor.get(key) ?? [];
    list.push(e);
    byActor.set(key, list);
  }

  const findings: AlertFinding[] = [];
  const push = (rule: AlertRuleKey, severity: AlertSeverity, actorUserId: string, count: number, message: string) => {
    findings.push({ rule, severity, actorUserId, count, windowMinutes: t.windowMinutes, message });
  };

  for (const [key, list] of byActor) {
    const actorUserId = key === "__system__" ? "" : key;

    const denied = list.filter((e) => e.outcome === "DENIED");
    if (denied.length >= t.deniedCount) {
      push("repeated_denials", "warning", actorUserId, denied.length, `${denied.length} denied actions in ${t.windowMinutes} minutes`);
    }

    const money = list.filter((e) => MONEY_ACTIONS.includes(e.action));
    if (money.length >= t.moneyAttemptCount) {
      push("rapid_money_attempts", "critical", actorUserId, money.length, `${money.length} money-movement actions in ${t.windowMinutes} minutes`);
    }

    const pii = list.filter((e) => PII_ACTIONS.includes(e.action));
    if (pii.length >= t.piiAccessCount) {
      push("pii_access_threshold", "warning", actorUserId, pii.length, `${pii.length} PII reveals/downloads in ${t.windowMinutes} minutes`);
    }

    const sensitive = list.filter((e) => SENSITIVE_ACTIONS.includes(e.action));
    if (sensitive.length >= t.sensitiveVolumeCount) {
      push("single_user_sensitive_volume", "warning", actorUserId, sensitive.length, `${sensitive.length} sensitive actions by one user in ${t.windowMinutes} minutes`);
    }

    const selfApproval = list.filter((e) => e.action === "approval.self_approval_blocked");
    if (selfApproval.length >= 1) {
      push("self_approval_attempt", "critical", actorUserId, selfApproval.length, `Attempted to approve own request`);
    }

    const providerFailures = list.filter(
      (e) => e.outcome === "FAILURE" && (e.resourceType ?? "").toLowerCase().includes("provider"),
    );
    if (providerFailures.length >= t.providerFailureCount) {
      push("repeated_provider_failures", "warning", actorUserId, providerFailures.length, `${providerFailures.length} provider failures in ${t.windowMinutes} minutes`);
    }
  }

  return findings;
}

/** Context-based rule: a reconciliation item above a configured amount. */
export function isHighValueReconciliation(amountMinor: bigint | null | undefined, thresholdMinor: bigint): boolean {
  return amountMinor != null && amountMinor >= thresholdMinor;
}

/** Context-based rule: a change made outside an approved time window. */
export function isOutsideApprovedWindow(
  occurredAt: Date | string,
  window: { startMinute: number; endMinute: number },
  timeZoneOffsetMinutes = 0,
): boolean {
  const at = typeof occurredAt === "string" ? new Date(occurredAt) : occurredAt;
  const localMinutes = (at.getUTCHours() * 60 + at.getUTCMinutes() + timeZoneOffsetMinutes + 1440) % 1440;
  return localMinutes < window.startMinute || localMinutes > window.endMinute;
}
