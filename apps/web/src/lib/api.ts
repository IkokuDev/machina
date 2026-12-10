const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

const ACCESS_KEY = "abuja.accessToken";
const REFRESH_KEY = "abuja.refreshToken";

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

/** Registration intent — routes a new account to the right onboarding path. */
export type SignupIntent = "CUSTOMER" | "SUPPLIER" | "OPERATOR" | "PDI_TECHNICIAN";

export interface SignupProfile {
  fullName?: string;
  email?: string;
  intent?: SignupIntent;
  companyName?: string;
}

export interface CurrentUser {
  id: string;
  phoneE164: string;
  email: string | null;
  fullName: string;
  status: string;
  defaultOrgId: string | null;
  phoneVerifiedAt: string | null;
  organisations: { id: string; name: string; type: string; title: string | null; status: string }[];
  roles: string[];
  permissions: string[];
}

export interface Machine {
  id: string;
  title: string;
  status: string;
  operatorLockRule: string;
  minRentalDays: number;
  category: { code: string; name: string };
  class: { code: string; name: string };
  supplier: { displayName: string };
  ownerOperator: { id: string; fullName: string } | null;
  rate: { currencyCode: string; dailyRateMinor: string } | null;
}

export interface QuoteLine {
  code: string;
  label: string;
  quantity: number;
  amountMinor: string;
}

export interface QuoteView {
  id: string;
  status: string;
  currentStep: number;
  configuration: {
    machineId: string | null;
    operatorSource: string | null;
    startAt: string | null;
    endAt: string | null;
    rentalDays: number | null;
    fuelMode: string | null;
    siteAddress: string | null;
    siteLatitude: string | null;
    siteLongitude: string | null;
    distanceKm: string | null;
    distanceZoneId: string | null;
    distanceSource: string | null;
  };
  pricing: {
    lines: QuoteLine[];
    rentalDays: number;
    subtotalMinor: string;
    customerFeeMinor: string;
    customerTotalMinor: string;
    depositMinor: string;
  } | null;
  issues: string[];
  hold: { id: string; status: string; expiresAt: string } | null;
  policyVersion: string | null;
}

export interface BookingView {
  id: string;
  reference: string;
  status: string;
  startAt: string;
  endAt: string;
  rentalDays: number;
  currencyCode: string;
  totals: { subtotalMinor: string; customerTotalMinor: string; depositMinor: string; platformFeeMinor: string };
  machine: { id: string; title: string; category: string; class: string; supplier: string };
  participants: { id: string; partyType: string; displayName: string; status: string }[];
  milestones: { id: string; step: string; status: string; sortOrder: number }[];
  paymentIntents: { id: string; reference: string; status: string; amountMinor: string; authorizationUrl: string | null }[];
  invoices: { id: string; number: string; status: string; totalMinor: string }[];
  pdi: { id: string; status: string; summary: string | null }[];
  checkIns: { id: string; occurredOn: string; status: string; hoursWorked: string }[];
  incidents: { id: string; status: string; description: string }[];
  disputes: { id: string; status: string; category: string; description: string }[];
}

export interface BookingSummary {
  id: string;
  reference: string;
  status: string;
  startAt: string;
  endAt: string;
  customerTotalMinor: string;
  createdAt: string;
}

// --- Pre-delivery inspection (technician workspace) -----------------------
// The technician's own view of an inspection. The server decides who may read
// each order (assigned technician, platform oversight, or the booking's own
// customer); the client only renders what it was given.

export interface PdiChecklistItemView {
  id: string;
  code: string;
  label: string;
  passed: boolean | null;
  note: string | null;
  assetId: string | null;
  sortOrder: number;
}

export interface PdiOrderView {
  id: string;
  bookingId: string;
  technicianProfileId: string | null;
  status: string;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  summary: string | null;
  waiverReason: string | null;
  resultJson: unknown;
  booking: {
    id: string;
    reference: string;
    status: string;
    startAt: string;
    endAt: string;
    siteAddress: string | null;
    cityId: string | null;
    pdiRequired: boolean;
    machine: {
      id: string;
      title: string;
      category: { code: string; name: string } | null;
      class: { code: string; name: string } | null;
    } | null;
  };
  checklist: PdiChecklistItemView[];
}

export interface PdiSubmitItemInput {
  code: string;
  label: string;
  passed: boolean;
  note?: string;
  assetId?: string;
}


// --- Supply onboarding (operators, owners, lowbeds) ------------------------

export interface KycRequirement {
  code: string;
  name: string;
  isRequired: boolean;
  provided: boolean;
}

export interface KycResult {
  requirements: KycRequirement[];
  missing: string[];
  complete: boolean;
}

export interface SupplierProfileView {
  id: string;
  organisationId: string;
  displayName: string;
  type: string;
  status: string;
  primaryCityId: string | null;
  documents: {
    id: string;
    docCode: string;
    number: string | null;
    assetId: string | null;
    status: string;
    rejectionReason: string | null;
  }[];
}

export interface MachinePhotoView {
  id: string;
  assetId: string;
  caption: string | null;
  sortOrder: number;
  url: string;
}

export interface MachineListingView {
  id: string;
  title: string;
  description: string | null;
  year: number | null;
  serialNumber: string | null;
  status: string;
  operatorLockRule: string;
  minRentalDays: number;
  category: { code: string; name: string };
  class: { code: string; name: string };
  photos: MachinePhotoView[];
  rateCards: { dailyRateMinor: string; currencyCode: string }[];
  preferredLowbedVehicle: { id: string; plateNumber: string; payloadTons: string } | null;
}

export interface OperatorExperienceView {
  id: string;
  projectType: string;
  role: string;
  startedAt: string | null;
  endedAt: string | null;
  machineClasses: string[];
  description: string | null;
  verified: boolean;
}

export interface OperatorProfileView {
  id: string;
  fullName: string;
  phoneE164: string;
  status: string;
  primaryCityId: string | null;
  headline: string | null;
  summary: string | null;
  photoAssetId: string | null;
  languages: string[];
  yearsExperience: number | null;
  availabilityStatus: string;
  isPublic: boolean;
  verifiedAt: string | null;
  credentials: { id: string; credentialType: string; number: string | null; assetId: string | null; status: string }[];
  rates: { dailyRateMinor: string; currencyCode: string }[];
  competencies: { class: { code: string; name: string } }[];
  serviceAreas: { serviceArea: { code: string; name: string } }[];
  experiences: OperatorExperienceView[];
}

export interface LowbedView {
  id: string;
  plateNumber: string;
  payloadTons: string;
  status: string;
  rates: { baseMinor: string; perTonMinor: string | null; currencyCode: string }[];
}

/** A PDI technician's qualification / inspection credential (Part 2 §5). */
export interface TechnicianCredentialView {
  id: string;
  credentialType: string;
  number: string | null;
  issuedBy: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  assetId: string | null;
  status: string;
  rejectionReason: string | null;
}

/** Self-service PDI technician profile (Part 2 §3–§6). */
export interface TechnicianProfileView {
  id: string;
  supplierProfileId: string | null;
  fullName: string;
  phoneE164: string;
  status: string;
  primaryCityId: string | null;
  pdiFeeMinor: string | null;
  createdAt?: string;
  credentials: TechnicianCredentialView[];
  serviceAreas: { serviceArea: { code: string; name: string } }[];
}

export interface OnboardingOverview {
  suppliers: SupplierProfileView[];
  operators: OperatorProfileView[];
  machines: MachineListingView[];
  lowbeds: LowbedView[];
  technicians: TechnicianProfileView[];
  kyc: {
    suppliers: { supplierProfileId: string; kyc: KycResult }[];
    operators: { operatorProfileId: string; kyc: KycResult }[];
    technicians: { technicianProfileId: string; kyc: KycResult }[];
  };
}

/** Customer-safe operator selection card (§5.3). */
export interface DirectoryOperator {
  id: string;
  fullName: string;
  headline: string | null;
  status: string;
  verified: boolean;
  availabilityStatus: string;
  yearsExperience: number | null;
  photoUrl: string | null;
  supplier: string | null;
  dailyRateMinor: string | null;
  currencyCode: string;
  competencies: { code: string; name: string }[];
  serviceAreas: { code: string; name: string }[];
  rating: number | null;
  ratingLabel: string | null;
  reviewCount: number;
  completedJobs: number;
}

/** Customer-safe full operator profile (§5.2) — never phone, ID docs or admin notes. */
export interface DirectoryOperatorProfile extends DirectoryOperator {
  summary: string | null;
  languages: string[];
  responseMinutes: number | null;
  lastActiveAt: string | null;
  verifiedAt: string | null;
  reliability: { completedJobs: number; reviewCount: number; rating: number | null; ratingLabel: string | null };
  experiences: {
    projectType: string;
    role: string;
    startedAt: string | null;
    endedAt: string | null;
    machineClasses: string[];
    description: string | null;
    verified: boolean;
  }[];
  credentials: { credentialType: string; verified: boolean; expiresAt: string | null; expired: boolean }[];
  reviews: { rating: number; comment: string | null; createdAt: string }[];
}

export interface DirectoryLowbed {
  id: string;
  plateNumber: string;
  payloadTons: string;
  supplier: string;
  baseMinor: string | null;
  perTonMinor: string | null;
  currencyCode: string;
}


export interface BackgroundJobView {
  id: string;
  queue: string;
  type: string;
  status: string;
  priority: number;
  runAt: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  payloadJson: unknown;
  resultJson: unknown;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

// --- Observability board (Workstream H) -----------------------------------

export type SignalSeverity = "ok" | "warning" | "critical";

export interface ObservabilitySignal {
  key: string;
  label: string;
  severity: SignalSeverity;
  value: string;
  detail: string;
  href: string | null;
}

export interface ObservabilityBoard {
  generatedAt: string;
  summary: Record<SignalSeverity, number>;
  signals: ObservabilitySignal[];
  queue: Record<string, number>;
}

// --- Feature flags (Workstream I) -----------------------------------------

export type FlagScopeType = "USER" | "ORGANISATION" | "CITY" | "CORRIDOR";

export interface FlagOverrideView {
  id: string;
  scopeType: FlagScopeType;
  scopeId: string;
  enabled: boolean;
  note: string | null;
  updatedAt: string;
}

export interface FlagView {
  id: string;
  key: string;
  description: string | null;
  enabled: boolean;
  killSwitch: boolean;
  rolloutPct: number;
  environments: string[];
  declared: boolean;
  defaultEnabled: boolean;
  overrides: FlagOverrideView[];
  createdAt: string;
  updatedAt: string;
}

// --- Controlled-pilot console (Workstream K) ------------------------------

export interface PilotConfigRow {
  concurrentBookingCap: number | null;
  requireVerifiedSupplier: boolean;
  pdiRequiredAboveMinor: string | null;
  updatedById: string | null;
  updatedAt: string | null;
}

export interface PilotScorecardItem {
  key: string;
  label: string;
  target: number;
  unit: "count" | "pct";
  comparator: "gte" | "lte";
  actual: number | null;
  met: boolean;
}

export interface PilotScorecard {
  items: PilotScorecardItem[];
  met: number;
  total: number;
  allMet: boolean;
  generatedAt: string;
}

export interface PilotIntervention {
  id: string;
  bookingId: string | null;
  kind: string;
  summary: string;
  detail: string | null;
  actorUserId: string | null;
  createdAt: string;
}

export interface PilotDebrief {
  id: string;
  bookingId: string;
  partyType: "CUSTOMER" | "SUPPLIER";
  rating: number;
  wouldRecommend: boolean | null;
  notes: string | null;
  recordedById: string | null;
  createdAt: string;
}

export interface PilotOverview {
  config: PilotConfigRow;
  scorecard: PilotScorecard;
  debriefCoverage: { completedBookings: number; debriefedBookings: number; outstanding: number };
  interventions: PilotIntervention[];
  debriefs: PilotDebrief[];
}

// --- Admin command centre (Workstream D) ----------------------------------

export type ExceptionSeverity = "critical" | "warning" | "info";

export interface AdminExceptionCount {
  kind: string;
  label: string;
  severity: ExceptionSeverity;
  count: number;
  href: string;
}

export interface AdminExceptionRow {
  kind: string;
  severity: ExceptionSeverity;
  label: string;
  entityType: string;
  entityId: string;
  bookingId: string | null;
  reference: string | null;
  title: string;
  detail: string | null;
  ageMinutes: number;
  href: string;
}

export interface AdminOverview {
  generatedAt: string;
  total: number;
  bySeverity: Record<ExceptionSeverity, number>;
  exceptions: AdminExceptionCount[];
}

export interface AdminFinance {
  escrow: { creditedMinor: string; releasedMinor: string; heldMinor: string };
  payouts: {
    byStatus: { status: string; count: number; amountMinor: string }[];
    awaitingRelease: {
      count: number;
      totalMinor: string;
      items: {
        id: string;
        bookingId: string;
        reference: string;
        payeeType: string;
        status: string;
        amountMinor: string;
        currencyCode: string;
        createdAt: string;
        releasable: boolean;
        releaseBlockCode: string | null;
        releaseBlockReason: string | null;
      }[];
    };
  };
  refunds: {
    byStatus: { status: string; count: number; amountMinor: string }[];
    pending: {
      count: number;
      totalMinor: string;
      items: {
        id: string;
        bookingId: string;
        reference: string;
        status: string;
        amountMinor: string;
        currencyCode: string;
        reason: string | null;
        createdAt: string;
      }[];
    };
  };
  reconciliation: {
    flaggedBookings: number;
    escrowBalanceMinor: string;
    discrepancies: { bookingId: string; reference: string | null; escrowBalanceMinor: string }[];
    findings: { kind: string; severity: string; bookingId: string | null; reference: string | null; detail: string }[];
  };
}

// --- Financial control centre (audit-remediation §5–§9, §18) --------------
// Every metric the server returns carries its definition and its nature
// (actual / estimate / liability / held) so the UI never presents an estimate
// as settled cash, or money held for a supplier as platform revenue.

export type FinanceMetricNature = "ACTUAL" | "ESTIMATE" | "LIABILITY" | "HELD";

export interface FinanceMetricDefinition {
  key: string;
  label: string;
  definition: string;
  nature: FinanceMetricNature;
}

export interface FinanceOverview {
  range: { from: string | null; to: string | null };
  currencyCode: string;
  generatedAt: string;
  bookingCount: number;
  metrics: Record<string, string | number>;
  counts: { refunds: number; openDisputes: number };
  definitions: FinanceMetricDefinition[];
  custody: { status: string; provider: string | null; partnerName: string | null };
  notes: string[];
}

export interface PricingRuleView {
  id: string;
  name: string;
  status: string;
  vertical: string | null;
  equipmentCategoryId: string | null;
  customerType: string | null;
  supplierType: string | null;
  pricingBasis: string | null;
  currencyCode: string;
  customerConvenienceFeePct: number | null;
  supplierCommissionPct: number | null;
  operatorServiceChargePct: number | null;
  pdiChargeMinor: string | null;
  mobilisationChargePct: number | null;
  miningPremiumPct: number | null;
  minPlatformFeeMinor: string | null;
  maxPlatformFeeMinor: string | null;
  taxTreatment: string | null;
  priority: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdById: string | null;
  approvedById: string | null;
  approvedAt: string | null;
  reason: string | null;
  createdAt: string;
}

export interface PricingSnapshotFeeView {
  id: string;
  component: string;
  feeBase: string;
  baseAmountMinor: string;
  valueType: string;
  percentage: number | null;
  fixedAmountMinor: string | null;
  amountMinor: string;
  currencyCode: string;
  ruleId: string | null;
  note: string | null;
}

export interface PricingSnapshotView {
  id: string;
  bookingId: string | null;
  quoteSessionId: string | null;
  vertical: string;
  pricingBasis: string | null;
  currencyCode: string;
  calculationVersion: string;
  source: string;
  subtotalMinor: string;
  customerFeeMinor: string;
  customerTotalMinor: string;
  platformFeeMinor: string;
  supplierPayoutMinor: string;
  totalMinor: string;
  effectiveAt: string;
  createdAt: string;
  fees: PricingSnapshotFeeView[];
}

export interface BookingProfitabilityView {
  id: string;
  bookingId: string;
  vertical: string;
  currencyCode: string;
  status: string;
  platformRevenueMinor: string;
  directCostMinor: string;
  contributionMinor: string;
  contributionMarginBp: number;
  grossBookingValueMinor: string;
  customerFeeMinor: string;
  supplierCommissionMinor: string;
  operatorServiceFeeMinor: string;
  pdiRevenueMinor: string;
  mobilisationRevenueMinor: string;
  miningPremiumMinor: string;
  supplierPayoutMinor: string;
  operatorPayoutMinor: string;
  lowbedPayoutMinor: string;
  pdiTechnicianCostMinor: string;
  paymentGatewayCostMinor: string;
  insuranceCostMinor: string;
  breakdownReserveMinor: string;
  refundExposureMinor: string;
  otherDirectCostMinor: string;
  thresholdBp: number;
  missingInputsJson: string[] | null;
  calculatedAt: string;
  booking?: { id: string; reference: string; status: string; startAt: string; endAt: string } | null;
}

export interface CostAllocationView {
  id: string;
  bookingId: string;
  vertical: string;
  costCategory: string;
  state: string;
  amountMinor: string;
  currencyCode: string;
  providerReference: string | null;
  accountingPeriod: string | null;
  createdById: string | null;
  approvedById: string | null;
  createdAt: string;
}

export interface BookingProfitabilityDetail {
  profitability: BookingProfitabilityView;
  pricingSnapshot: PricingSnapshotView | null;
  costAllocations: CostAllocationView[];
}

export interface PayablesView {
  currencyCode: string;
  generatedAt: string;
  byPayee: { payeeType: string; status: string; count: number; amountMinor: string }[];
  outstandingLiabilities: { payeeType: string; status: string; count: number; amountMinor: string }[];
  outstandingTotalMinor: string;
  refundLiabilities: { status: string; count: number; amountMinor: string }[];
  taxLiabilities: { taxType: string; name: string; rateBp: number; nature: string }[];
  note: string;
}

export interface FinanceSettlementsView {
  currencyCode: string;
  generatedAt: string;
  items: {
    id: string;
    externalReference: string | null;
    internalReference: string | null;
    amountMinor: string;
    status: string;
    exceptionType: string | null;
    sourceType: string;
    ageingBucket: string | null;
    assignedToUserId: string | null;
    ageDays: number;
    resolutionReason: string | null;
    resolvedAt: string | null;
    ledgerTransactionId: string | null;
  }[];
  note: string;
}

export interface FinanceRefundsView {
  currencyCode: string;
  generatedAt: string;
  refunds: { id: string; bookingId: string; amountMinor: string; status: string; reason: string | null; providerRef: string | null; createdAt: string }[];
  disputes: { id: string; bookingId: string; category: string; description: string; status: string; resolution: string | null; createdAt: string }[];
}

export interface CashflowForecastView {
  currencyCode: string;
  generatedAt: string;
  nature: "ESTIMATE";
  confidence: string;
  forecast: Record<string, string>;
  buckets: Record<string, string>;
  note: string;
}

export interface ProfitabilityByDimensionView {
  dimension: string;
  generatedAt: string;
  items: {
    key: string;
    bookingCount: number;
    gmvMinor: string;
    platformRevenueMinor: string;
    directCostMinor: string;
    contributionMinor: string;
    contributionMarginBp: number;
  }[];
}

export interface AdminCompliance {
  suppliers: {
    count: number;
    items: {
      id: string;
      displayName: string;
      type: string;
      status: string;
      organisationName: string;
      documents: number;
      machines: number;
      operators: number;
      lowbeds: number;
      createdAt: string;
    }[];
  };
  documents: {
    count: number;
    items: {
      id: string;
      supplierProfileId: string;
      supplierName: string;
      docCode: string;
      number: string | null;
      expiresAt: string | null;
      assetId: string | null;
      createdAt: string;
    }[];
  };
}

export interface AdminConfig {
  cities: {
    id: string;
    code: string;
    name: string;
    currencyCode: string;
    timeZoneCode: string;
    country: string;
    region: string;
    serviceAreas: { code: string; name: string; type: string }[];
    corridors: { code: string; name: string }[];
    distanceZones: { code: string; name: string; minKm: string | null; maxKm: string | null }[];
    operatingHours: { dayOfWeek: number; openMinute: number; closeMinute: number; isClosed: boolean }[];
  }[];
  activePolicies: {
    id: string;
    name: string;
    version: number;
    currencyCode: string;
    cityId: string | null;
    effectiveFrom: string;
    rules: { key: string; value: unknown; description: string | null }[];
  }[];
}

// --- Admin controls: maker-checker approvals (hardening §3–§4) -------------

/** Queue row for a maker-checker request (snapshots are only on the detail view). */
export interface ApprovalListItem {
  id: string;
  actionType: string;
  resourceType: string;
  resourceId: string;
  status: string;
  risk: string;
  requestedById: string | null;
  reason: string | null;
  providerReference: string | null;
  requestedAt: string;
  expiresAt: string | null;
  decidedAt: string | null;
}

/** One append-only decision/execution event on a request. */
export interface ApprovalEventView {
  id: string;
  approvalId: string;
  eventType: string;
  actorUserId: string | null;
  actorRole: string | null;
  reason: string | null;
  providerReference: string | null;
  detailJson: unknown;
  occurredAt: string;
}

/** Full request including masked before/after snapshots and its history. */
export interface ApprovalDetail {
  id: string;
  actionType: string;
  resourceType: string;
  resourceId: string;
  status: string;
  risk: string;
  requestedById: string | null;
  decidedById: string | null;
  reason: string | null;
  decisionReason: string | null;
  providerReference: string | null;
  idempotencyKey: string | null;
  correlationId: string | null;
  requestSnapshotJson: unknown;
  beforeSnapshotJson: unknown;
  afterSnapshotJson: unknown;
  requestedAt: string;
  decidedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  events: ApprovalEventView[];
}

export interface ApprovalListResult {
  items: ApprovalListItem[];
  nextCursor: string | null;
}

// --- Immutable audit trail (hardening §5) ---------------------------------

export interface AuditEventView {
  id: string;
  actorUserId: string | null;
  organisationId: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string;
  resourceType: string | null;
  resourceId: string | null;
  outcome: string;
  source: string;
  beforeJson: unknown;
  afterJson: unknown;
  metadataJson: unknown;
  reason: string | null;
  providerReference: string | null;
  correlationId: string | null;
  sourceChannel: string;
  requestId: string | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AuditSearchResult {
  items: AuditEventView[];
  nextCursor: string | null;
  appendOnly: boolean;
}

export interface AuditExportResult {
  exportedAt: string;
  count: number;
  items: AuditEventView[];
}

export interface SuspiciousAlertView {
  id: string;
  rule: string;
  severity: string;
  actorUserId: string | null;
  message: string;
  count: number;
  windowMinutes: number;
  status: string;
  resolvedById: string | null;
  resolvedAt: string | null;
  resolutionReason: string | null;
  detailJson: unknown;
  detectedAt: string;
  createdAt: string;
  updatedAt: string;
}

/** A deterministic alert finding returned by an evaluation run. */
export interface AlertFindingView {
  rule: string;
  severity: string;
  actorUserId: string | null;
  count: number;
  windowMinutes: number;
  message: string;
}

/** Masked (safe-to-render) view of a PII-bearing resource. */
export interface PiiMaskedView {
  resourceType: string;
  resourceId: string;
  label: string;
  fields: { field: string; label: string; masked: string | null; revealable: boolean }[];
}

/** Revealed PII — only ever returned by the reason-gated, audited reveal. */
export interface PiiRevealView {
  resourceType: string;
  resourceId: string;
  label: string;
  fields: { field: string; label: string; value: string | null }[];
  accessLogged: boolean;
  notice: string;
}

export interface PiiDownloadResult {
  resourceType: string;
  resourceId: string;
  label: string;
  url: string;
  expiresAt: string;
  simulated: boolean;
  accessLogged: boolean;
  notice: string;
}

// --- Internal financial ledger (hardening §7) -----------------------------

export interface LedgerAccountBalanceView {
  code: string;
  name: string;
  category: string;
  currencyCode: string;
  debitMinor: string;
  creditMinor: string;
  balanceMinor: string;
}

export interface PostingLegTemplateView {
  accountCode: string;
  direction: string;
  amountFrom: string;
  description: string;
}

export interface PostingRuleView {
  description: string;
  legs: PostingLegTemplateView[];
}

export interface LedgerEntryView {
  id: string;
  transactionId: string;
  accountCode: string;
  direction: string;
  amountMinor: string;
  currencyCode: string;
  entryType: string;
  bookingId: string | null;
  paymentId: string | null;
  payoutId: string | null;
  refundId: string | null;
  externalReference: string | null;
  occurredAt: string;
}

export interface LedgerTransactionView {
  id: string;
  transactionType: string;
  status: string;
  description: string;
  source: string;
  externalReference: string | null;
  bookingId: string | null;
  occurredAt: string;
  postedAt: string | null;
  createdAt: string;
  entries: LedgerEntryView[];
}

// --- Reconciliation (hardening §8) ----------------------------------------

export interface ReconciliationItemView {
  id: string;
  sourceType: string;
  externalReference: string | null;
  internalReference: string | null;
  bookingId: string | null;
  amountMinor: string | null;
  currencyCode: string | null;
  transactionDate: string | null;
  status: string;
  exceptionType: string | null;
  ageingBucket: string | null;
  assignedToUserId: string | null;
  resolutionReason: string | null;
  resolvedById: string | null;
  resolvedAt: string | null;
  ledgerTransactionId: string | null;
  importBatch: string | null;
  synthetic: boolean;
  rawMetadataJson: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface ReconciliationItemDetail extends ReconciliationItemView {
  events: {
    id: string;
    itemId: string;
    eventType: string;
    fromStatus: string | null;
    toStatus: string | null;
    actorUserId: string | null;
    reason: string | null;
    detailJson: unknown;
    occurredAt: string;
  }[];
}

export interface ReconciliationDashboardView {
  totals: { byStatus: { status: string; count: number }[]; total: number };
  unmatchedByCurrency: { currency: string; amountMinor: string; count: number }[];
  ageing: { bucket: string; count: number }[];
  assignedToMe: number;
  highValueExceptions: number;
  bySource: { sourceType: string; count: number }[];
  recentResolutions: { id: string; status: string; resolutionReason: string | null; resolvedAt: string | null }[];
  suspenseBalanceMinor: string;
  lastImportAt: string | null;
}

export interface ReconciliationImportResult {
  batch: string;
  imported: number;
  matched: number;
  exceptions: number;
  unmatched: number;
}

/** Permission-scoped summary cards for the admin-controls dashboard (hardening §9). */
export interface AdminControlsSummary {
  generatedAt: string;
  periodDays: number;
  cards: {
    approvals?: { pending: number; ageingBeyondHours: number; ageing: number };
    payoutsAwaitingApproval?: number;
    refundsAwaitingApproval?: number;
    piiAccessEvents?: { periodDays: number; count: number };
    suspiciousAlerts?: { open: number };
    reconciliation?: { unmatched: number; exceptions: number; highValueExceptions: number };
    suspenseBalanceMinor?: string;
    failedProviderEvents?: { periodDays: number; count: number };
  };
}

// --- Geospatial + site pinning (Workstream E) ------------------------------

export interface GeoPlace {
  latitude: number;
  longitude: number;
  name: string;
  formattedAddress: string;
  cityCode?: string;
  serviceAreaCode?: string;
  provider: string;
}

export interface AreaMembershipResult {
  area: { id: string; code: string; name: string };
  distanceKm: number;
  withinRadius: boolean;
}

export interface GeocodeResult {
  provider: string;
  match: GeoPlace | null;
  city: { id: string; code: string; name: string } | null;
  serviceArea: AreaMembershipResult | null;
}

export interface DistanceResult {
  distanceKm: number;
  durationMinutes: number | null;
  source: "provider" | "haversine" | "manual";
  zone: { id: string; code: string; name: string } | null;
}

export interface SiteLocationView {
  id: string;
  label: string;
  addressLine: string;
  cityId: string;
  serviceAreaId: string | null;
  latitude: string | null;
  longitude: string | null;
  accessNotes: string | null;
  createdAt: string;
}

// --- Mining vertical (mining expansion §4–§16) ----------------------------
//
// Mining is an operating vertical on the same platform. These views are the
// customer/operator/technician/staff-facing projections of the existing mining
// API surface; nothing here is construction-specific and no construction call
// is changed. Decimal columns (hours, quantities, coordinates) arrive as strings.

export interface MiningProjectView {
  id: string;
  reference: string;
  name: string;
  status: string;
  currencyCode: string;
  startDate: string | null;
  expectedEndDate: string | null;
  cityId: string | null;
  procurementNotes: string | null;
  procApprovalRequired: boolean;
  primaryContactName: string | null;
  primaryContactPhone: string | null;
  operationalContactName: string | null;
  operationalContactPhone: string | null;
  billingContactName: string | null;
  billingContactPhone: string | null;
  notes: string | null;
  constraints: string | null;
  sites?: { id: string; name: string; isActive: boolean }[];
  createdAt: string;
}

export interface MineSiteRequirementView {
  id: string;
  mineSiteId: string;
  requirementType: string;
  scope: string;
  title: string;
  description: string | null;
  isMandatory: boolean;
  status: string;
  expiresAt: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  resourceId: string | null;
}

export interface MineSiteView {
  id: string;
  projectId: string;
  name: string;
  addressLine: string;
  region: string | null;
  countryCode: string | null;
  latitude: string | null;
  longitude: string | null;
  accessInstructions: string | null;
  restrictedAccess: boolean;
  operatingHours: string | null;
  shiftWindows: string | null;
  emergencyContactName: string | null;
  inductionRequired: boolean;
  ppeRequirements: string[];
  medicalRequirements: string | null;
  permitRequirements: string | null;
  accommodationNotes: string | null;
  connectivityNotes: string | null;
  ownership: string;
  isActive: boolean;
  requirements?: MineSiteRequirementView[];
}

export interface MiningShiftTemplateView {
  id: string;
  name: string;
  projectId: string | null;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  isNight: boolean;
  overtimeAfterHours: number | null;
  shiftPremiumPct: number;
  maxScheduledHours: number;
}

export interface MiningEquipmentView {
  id: string;
  title: string;
  status: string;
  availableForMining: boolean;
  availableForConstruction: boolean;
  category: { code: string; name: string };
  class: { code: string; name: string } | null;
  specValues: {
    valueNumber: string | null;
    valueText: string | null;
    specDefinition: { code: string; name: string; unit: string | null };
  }[];
  supplierProfile: { displayName: string; type: string };
  rateCards: { dailyRateMinor: string; currencyCode: string }[];
}

export interface MiningOperatorOption {
  id: string;
  fullName: string;
  headline: string | null;
  yearsExperience: number | null;
  miningExperienceYears: number | null;
  miningSiteTypes: string[];
  remoteSiteAvailable: boolean;
  availabilityStatus: string;
  completedJobs: number;
  rating: number | null;
  ratingCount: number;
  eligible: boolean;
  blockers: string[];
  highlights: string[];
}

export interface MiningQuoteView {
  lines: {
    code: string;
    label: string;
    quantity: number;
    unitAmountMinor: string;
    amountMinor: string;
  }[];
  rentalDays: number;
  subtotalMinor: string;
  customerFeeMinor: string;
  customerTotalMinor: string;
  depositMinor: string;
  platformFeeMinor: string;
  supplierPayoutMinor: string;
  operatorPayoutMinor: string;
  lowbedPayoutMinor: string;
  pdiPayoutMinor: string;
  meta: Record<string, unknown>;
}

export interface MiningBookingSummaryView {
  id: string;
  reference: string;
  status: string;
  vertical: string;
  startAt: string;
  endAt: string;
  customerTotalMinor: string;
  machine: { id: string; title: string } | null;
  mineSite: { id: string; name: string } | null;
  miningProfile: { pricingBasis: string; shiftsPerDay: number } | null;
}

export interface MiningShiftLogView {
  id: string;
  bookingId: string;
  machineId: string;
  operatorProfileId: string | null;
  shiftDate: string;
  shiftName: string;
  startAt: string;
  endAt: string;
  breakMinutes: number;
  operatingHours: string;
  idleHours: string | null;
  standbyHours: string | null;
  meterStart: string | null;
  meterEnd: string | null;
  fuelIssuedLitres: string | null;
  workArea: string | null;
  weatherCondition: string | null;
  delayReason: string | null;
  safetyIncident: boolean;
  breakdownFlag: boolean;
  notes: string | null;
  createdAt: string;
}

export interface MiningProductionRecordView {
  id: string;
  bookingId: string;
  machineId: string;
  productionDate: string;
  quantity: string;
  unit: string;
  workArea: string | null;
  notes: string | null;
  createdAt: string;
}

export interface MiningDowntimeRecordView {
  id: string;
  bookingId: string | null;
  machineId: string;
  type: string;
  status: string;
  faultDescription: string;
  severity: string | null;
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number | null;
  replacementDecided: boolean;
  customerNotified: boolean;
  resolutionNotes: string | null;
  createdAt: string;
}

export interface MiningChangeOrderView {
  id: string;
  reference: string;
  bookingId: string;
  reason: string;
  status: string;
  changeJson: unknown;
  decisionReason: string | null;
  createdAt: string;
  events?: { id: string; action: string; note: string | null; createdAt: string }[];
}

export interface MiningOperationalEventView {
  id: string;
  bookingId: string;
  type: string;
  status: string;
  occurredAt: string;
  reason: string | null;
  reference: string | null;
}

export interface MiningBookingDetailView extends MiningBookingSummaryView {
  siteAddress: string | null;
  miningProject: MiningProjectView | null;
  mineSite: MineSiteView | null;
  miningShiftLogs: MiningShiftLogView[];
  miningProductionRecords: MiningProductionRecordView[];
  miningDowntimeRecords: MiningDowntimeRecordView[];
  miningChangeOrders: MiningChangeOrderView[];
  miningOperationalEvents: MiningOperationalEventView[];
}

export interface MiningCustomerDashboardView {
  periodDays: number;
  projects: { total: number; active: number; items: MiningProjectView[] };
  activeBookings: number;
  upcomingShifts: { id: string; bookingId: string; shiftDate: string; shiftName: string }[];
  assignments: { bookingId: string; reference: string; status: string; machineId: string; operatorProfileId: string | null }[];
  openChangeOrders: { id: string; reference: string; bookingId: string; reason: string }[];
  openBreakdowns: { id: string; bookingId: string | null; status: string; faultDescription: string }[];
  productionSummary: { basis: string; byUnit: Record<string, number> };
  downtimeSummary: { basis: string; totalMinutes: number };
  outstandingApprovals: number;
  quoteAndPayment: { byStatus: Record<string, number>; pipelineMinor: string };
}

export interface MiningOperationsDashboardView {
  activeSites: number;
  mobilisationsInProgress: { bookingId: string; reference: string; status: string }[];
  machinesOnSite: number;
  shiftStatus: { shiftsToday: number; period: string };
  missingCheckIns: { bookingId: string; reference: string; machineId: string }[];
  breakdowns: { id: string; bookingId: string | null; status: string; faultDescription: string }[];
  openMaintenanceEvents: number;
  complianceBlockers: { id: string; mineSiteId: string; title: string; status: string }[];
  delayedJobs: { bookingId: string; reference: string }[];
  extensionRequests: { id: string; reference: string; bookingId: string }[];
  completionExceptions: { bookingId: string; reference: string }[];
}

export interface MiningFinanceDashboardView {
  definitions: Record<string, string>;
  miningBookings: number;
  customerFundsHeldMinor: string;
  equipmentHireRevenueMinor: string;
  mobilisationRevenueMinor: string;
  standbyRevenueMinor: string;
  revenueByPricingBasis: Record<string, { count: number; grossMinor: string }>;
  utilisationPct: number;
  operatingHours: number;
  downtimeMinutes: number;
  costPerOperatingHourMinor: string;
  costPerShiftMinor: string;
}

export interface MiningMachineOwnerDashboardView {
  miningEligibleMachines: { id: string; title: string; status: string; availableForMining: boolean; availableForConstruction: boolean }[];
  availability: { eligible: number; published: number };
  currentSiteAssignments: { bookingId: string; reference: string; machineId: string; status: string; mineSiteId: string | null }[];
  operatingHours: number;
  utilisationPct: number;
  maintenanceDue: { id: string; machineId: string; status: string }[];
  downtimeMinutes: number;
  pendingApprovalsOrDocuments: number;
}

export interface MiningOperatorDashboardView {
  eligibleAssignments: { bookingId: string; reference: string; status: string; mineSiteId: string | null }[];
  upcomingShifts: { id: string; shiftDate: string; shiftName: string }[];
  checkIns: { id: string; type: string; occurredAt: string }[];
  shiftLogs: number;
  performanceHistory: { completedAssignments: number };
}

export interface MiningTechnicianDashboardView {
  assignedInspections: { id: string; status: string; bookingId: string; reference: string; site: string | null }[];
  checklistCompletion: number;
  approvalStatus: Record<string, number>;
}

/** A created mining booking — the platform `Booking` row plus a duplicate flag. */
export interface MiningBookingCreatedView {
  booking: {
    id: string;
    reference: string;
    status: string;
    vertical: string;
    startAt: string;
    endAt: string;
    customerTotalMinor: string;
    depositMinor: string;
    currencyCode: string;
  };
  duplicate: boolean;
}

export interface MiningBookingCreateInput {
  miningProjectId?: string;
  mineSiteId?: string;
  machineId: string;
  operatorSource?: "PLATFORM" | "OWNER_MANDATED" | "CUSTOMER_PROVIDED";
  operatorProfileId?: string;
  customerOperatorJson?: Record<string, unknown>;
  lowbedVehicleId?: string;
  technicianProfileId?: string;
  startAt: string;
  endAt: string;
  pricingBasis: string;
  quantity: number;
  baseRateMinor?: string;
  machineCount?: number;
  operatorDays?: number;
  shiftTemplateId?: string;
  shiftsPerDay?: number;
  expectedHoursPerDay?: number;
  productionUnit?: string | null;
  outputRateMinorPerUnit?: string | null;
  mobilisationMinor?: string | null;
  remoteSiteSurchargeMinor?: string | null;
  standbyRateMinor?: string | null;
  overtimeRateMinorPerHour?: string | null;
  fuelSurchargeMinor?: string | null;
  includePdi?: boolean;
  notes?: string;
  idempotencyKey?: string;
}

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(ACCESS_KEY);
}

export function setTokens(tokens: AuthTokens) {
  window.localStorage.setItem(ACCESS_KEY, tokens.accessToken);
  window.localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
}

export function clearTokens() {
  window.localStorage.removeItem(ACCESS_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
}

/** Absolute URL for an uploaded asset's content (photos render without auth). */
export function assetUrl(path: string): string {
  return `${API_URL}${path}`;
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options.auth) {
    const token = getAccessToken();
    if (token) headers.authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_URL}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const text = await res.text();
  const json = text ? JSON.parse(text) : {};

  if (!res.ok) {
    const err = json?.error ?? {};
    throw new ApiError(err.code ?? "ERROR", err.message ?? `Request failed (${res.status})`, res.status);
  }
  return json as T;
}

export interface CheckInItemInput {
  clientGeneratedId?: string;
  occurredOn: string;
  status: "ACTIVE_WORK" | "CLIENT_STANDBY" | "MACHINE_BREAKDOWN";
  hoursWorked?: number | null;
  hourMeterReading?: number | null;
  standbyReason?: string | null;
  breakdownNote?: string | null;
  notes?: string | null;
  photoAssetId?: string | null;
  clientSubmittedAt?: string | null;
}

export interface CheckInSyncResult {
  bookingId: string;
  receivedAt: string;
  applied: number;
  updated: number;
  duplicates: number;
  merged: number;
  rejected: number;
  late: number;
  results: {
    index: number;
    outcome: "applied" | "updated" | "duplicate" | "merged" | "rejected";
    occurredOn: string;
    checkInId: string | null;
    lateSync: boolean;
    reason?: string;
  }[];
}

// --- Organisations (multi-user accounts) ---------------------------------
// The client never decides tenant access: every organisation call is
// authenticated, and the server resolves the active organisation from the
// session and re-checks membership on each request.

export type OrganisationRole =
  | "ORGANISATION_OWNER"
  | "PROJECT_MANAGER"
  | "SITE_MANAGER"
  | "PROCUREMENT_REQUESTER"
  | "PROCUREMENT_APPROVER"
  | "OPERATIONS_COORDINATOR"
  | "FINANCE_REVIEWER"
  | "READ_ONLY_STAKEHOLDER";

export type OrganisationType = "INDIVIDUAL" | "CONTRACTOR" | "SUPPLIER";

export interface OrganisationSummary {
  id: string;
  name: string;
  type: string;
  status: string;
  role: string;
  membershipStatus: string;
  isActive: boolean;
}

export interface OrganisationDetail {
  id: string;
  type: string;
  name: string;
  countryId: string;
  cityId: string | null;
  region: string | null;
  registrationNumber: string | null;
  taxId: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  billingEmail: string | null;
  billingAddress: string | null;
  status: string;
  verificationStatus: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveOrganisation {
  organisation: OrganisationDetail | null;
  role: string | null;
  permissions: string[];
}

export interface OrganisationOverview {
  organisation: { id: string; name: string; type: string; status: string; verificationStatus: string };
  role: string | null;
  counts: {
    projects: number;
    activeProjects: number;
    sites: number;
    activeBookings: number;
    pendingQuotes: number;
    changeOrdersAwaiting: number;
    openDowntime: number;
    members?: number;
    pendingInvitations?: number;
  };
  finance: { visible: boolean };
}

export interface OrganisationMember {
  id: string;
  userId: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  role: string;
  status: string;
  title: string | null;
  invitedAt: string | null;
  acceptedAt: string | null;
  joinedAt: string | null;
  suspendedAt: string | null;
  removedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrganisationInvitation {
  id: string;
  organisationId: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string;
  createdAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  declinedAt: string | null;
}

/** A cursor page of organisation-scoped resources of a given shape. */
export interface OrgResourcePage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface OrgProjectRow {
  id: string;
  name: string;
  reference: string | null;
  status: string;
  createdAt: string;
}

export interface OrgSiteRow {
  id: string;
  name: string;
  region: string | null;
  restrictedAccess?: boolean;
  createdAt: string;
}

export interface OrgQuoteRow {
  id: string;
  status: string;
  currentStep: number;
  createdAt: string;
}

export interface OrgBookingRow {
  id: string;
  reference: string;
  status: string;
  startAt: string | null;
  endAt: string | null;
  createdAt: string;
}

export interface OrgChangeOrderRow {
  id: string;
  bookingId: string;
  status: string;
  reason: string | null;
  createdAt: string;
}

export interface OrgAuditRow {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  reason: string | null;
  createdAt: string;
}

export const api = {
  requestOtp: (phone: string) =>
    request<{ sent: true; expiresInSeconds: number; devCode?: string }>("/auth/request-otp", {
      method: "POST",
      body: { phone },
    }),

  verifyOtp: (phone: string, code: string, profile: SignupProfile = {}) =>
    request<{ user: CurrentUser; tokens: AuthTokens; created?: boolean }>("/auth/verify-otp", {
      method: "POST",
      body: {
        phone,
        code,
        ...(profile.fullName ? { fullName: profile.fullName } : {}),
        ...(profile.email ? { email: profile.email } : {}),
        ...(profile.intent ? { intent: profile.intent } : {}),
        ...(profile.companyName ? { companyName: profile.companyName } : {}),
      },
    }),

  me: () => request<CurrentUser>("/me", { auth: true }),

  /**
   * Client funnel event (UX correction §8). Fire-and-forget: it is attributed to
   * the signed-in user when there is a session, but never blocks the UI or
   * surfaces an error — a lost analytics ping must not disrupt the order.
   */
  track: (event: string, properties?: Record<string, unknown>, cityId?: string | null) => {
    void request<{ ok: boolean }>("/v1/analytics/events", {
      method: "POST",
      auth: true,
      body: { event, properties, cityId: cityId ?? undefined },
    }).catch(() => undefined);
  },

  cities: () =>
    request<{ items: { id: string; code: string; name: string; currencyCode: string; timeZoneCode: string }[] }>(
      "/v1/locations/cities",
    ),

  serviceAreas: (cityCode: string) =>
    request<{ items: { id: string; code: string; name: string; type: string }[] }>(
      `/v1/locations/cities/${cityCode}/service-areas`,
    ),

  // --- Geospatial adapter + site pinning (Workstream E) --------------------
  searchPlaces: (q: string, limit?: number) => {
    const qs = new URLSearchParams({ q });
    if (limit !== undefined) qs.set("limit", String(limit));
    return request<{ items: GeoPlace[] }>(`/v1/locations/search?${qs.toString()}`);
  },

  geocode: (address: string, cityCode?: string) =>
    request<GeocodeResult>("/v1/locations/geocode", { method: "POST", body: { address, cityCode } }),

  locationDistance: (input: {
    cityCode: string;
    from: { latitude: number; longitude: number };
    to: { latitude: number; longitude: number };
    manualKm?: number | null;
  }) => request<DistanceResult>("/v1/locations/distance", { method: "POST", body: input }),

  nearestServiceArea: (cityCode: string, latitude: number, longitude: number) =>
    request<{ membership: AreaMembershipResult | null }>(
      `/v1/locations/cities/${cityCode}/nearest-service-area?lat=${latitude}&lng=${longitude}`,
    ),

  createSite: (input: {
    label: string;
    addressLine: string;
    cityCode: string;
    latitude?: number;
    longitude?: number;
    serviceAreaId?: string;
    accessNotes?: string;
  }) => request<SiteLocationView>("/v1/sites", { method: "POST", auth: true, body: input }),

  sites: () => request<{ items: SiteLocationView[] }>("/v1/sites", { auth: true }),

  categories: () =>
    request<{ items: { code: string; name: string; classes: { code: string; name: string }[] }[] }>(
      "/v1/catalogue/categories",
    ),

  machines: () => request<{ items: Machine[] }>("/v1/machines?limit=20"),

  // --- Quotes / configurator ------------------------------------------------
  createQuote: (cityCode?: string) =>
    request<QuoteView>("/v1/quotes", { method: "POST", auth: true, body: { cityCode } }),

  getQuote: (id: string) => request<QuoteView>(`/v1/quotes/${id}`, { auth: true }),

  updateQuote: (id: string, patch: Record<string, unknown>) =>
    request<QuoteView>(`/v1/quotes/${id}`, { method: "PATCH", auth: true, body: patch }),

  quoteAvailability: (id: string) =>
    request<{ available: boolean; issues: string[]; conflicts: unknown[] }>(
      `/v1/quotes/${id}/availability`,
      { auth: true },
    ),

  createHold: (id: string, minutes?: number) =>
    request<{ id: string; status: string; expiresAt: string }>(`/v1/quotes/${id}/hold`, {
      method: "POST",
      auth: true,
      body: { minutes },
    }),

  // --- Bookings -------------------------------------------------------------
  createBooking: (quoteId: string, idempotencyKey?: string) =>
    request<BookingView & { duplicate: boolean }>("/v1/bookings", {
      method: "POST",
      auth: true,
      body: { quoteId, idempotencyKey },
    }),

  bookings: () => request<{ items: BookingSummary[] }>("/v1/bookings", { auth: true }),

  getBooking: (id: string) => request<BookingView>(`/v1/bookings/${id}`, { auth: true }),

  createPaymentIntent: (bookingId: string) =>
    request<{ id: string; reference: string; status: string; amountMinor: string; authorizationUrl: string | null }>(
      `/v1/bookings/${bookingId}/payment-intent`,
      { method: "POST", auth: true, body: {} },
    ),

  verifyPayment: (intentId: string) =>
    request<{ status: string; bookingId?: string; alreadyApplied?: boolean }>(
      `/v1/payments/intents/${intentId}/verify`,
      { method: "POST", auth: true, body: {} },
    ),

  // --- Operations -----------------------------------------------------------
  bookingOperations: (bookingId: string) =>
    request<{
      milestones: { id: string; step: string; status: string; sortOrder: number }[];
      pdiOrders: { id: string; status: string; summary: string | null }[];
      checkIns: { id: string; status: string; occurredOn: string }[];
      incidents: { id: string; status: string; description: string }[];
      disputes: { id: string; status: string; category: string }[];
    }>(`/v1/bookings/${bookingId}/operations`, { auth: true }),

  completeMilestone: (bookingId: string, step: string) =>
    request<{ id: string; step: string; status: string }>(
      `/v1/bookings/${bookingId}/milestones/${step}/complete`,
      { method: "POST", auth: true, body: {} },
    ),

  // --- Low-bandwidth check-in (Workstream J) --------------------------------
  submitCheckIn: (bookingId: string, input: CheckInItemInput) =>
    request<{ id: string; occurredOn: string; status: string; lateSync: boolean }>(
      `/v1/bookings/${bookingId}/check-ins`,
      { method: "POST", auth: true, body: input },
    ),

  /** Replay a queue of offline check-ins; each item is applied at most once. */
  syncCheckIns: (bookingId: string, items: CheckInItemInput[], sourceChannel = "SYNC") =>
    request<CheckInSyncResult>(`/v1/bookings/${bookingId}/check-ins/sync`, {
      method: "POST",
      auth: true,
      body: { items, sourceChannel },
    }),

  schedulePdi: (bookingId: string) =>
    request<{ id: string; status: string }>(`/v1/bookings/${bookingId}/pdi`, {
      method: "POST",
      auth: true,
      body: {},
    }),

  // --- Technician PDI workspace (pilot hardening, Parts 2 & 3) -------------
  /** Inspections assigned to the signed-in technician (platform staff see the open queue). */
  assignedPdi: () => request<{ items: PdiOrderView[] }>("/v1/pdi/assigned", { auth: true }),

  getPdi: (id: string) => request<PdiOrderView>(`/v1/pdi/${id}`, { auth: true }),

  /** Accept/start a scheduled inspection (SCHEDULED → IN_PROGRESS). Idempotent. */
  acceptPdi: (id: string) =>
    request<PdiOrderView>(`/v1/pdi/${id}/accept`, { method: "POST", auth: true, body: {} }),

  submitPdi: (id: string, input: { summary?: string; items: PdiSubmitItemInput[] }) =>
    request<PdiOrderView>(`/v1/pdi/${id}/submit`, { method: "POST", auth: true, body: input }),

  confirmParticipant: (bookingId: string, participantId: string, decision: "CONFIRM" | "DECLINE" = "CONFIRM") =>
    request<BookingView>(`/v1/bookings/${bookingId}/participants/${participantId}/confirm`, {
      method: "POST",
      auth: true,
      body: { decision },
    }),

  // --- Payments / finance ---------------------------------------------------
  bookingPayouts: (bookingId: string) =>
    request<{ items: { id: string; payeeType: string; status: string; amountMinor: string }[] }>(
      `/v1/bookings/${bookingId}/payouts`,
      { auth: true },
    ),

  releasePayout: (payoutId: string, reason?: string) =>
    request<{ id: string; status: string }>(`/v1/payouts/${payoutId}/release`, {
      method: "POST",
      auth: true,
      body: { reason },
    }),

  approvePayout: (payoutId: string) =>
    request<{ id: string; status: string }>(`/v1/payouts/${payoutId}/approve`, {
      method: "POST",
      auth: true,
      body: {},
    }),

  processRefund: (refundId: string) =>
    request<{ id: string; status: string }>(`/v1/refunds/${refundId}/process`, {
      method: "POST",
      auth: true,
      body: {},
    }),

  approveRefund: (refundId: string) =>
    request<{ id: string; status: string }>(`/v1/refunds/${refundId}/approve`, {
      method: "POST",
      auth: true,
      body: {},
    }),

  verifySupplier: (supplierId: string, decision: "VERIFIED" | "REJECTED" | "SUSPENDED", reason?: string) =>
    request<{ id: string; status: string }>(`/v1/supply/suppliers/${supplierId}/verify`, {
      method: "POST",
      auth: true,
      body: { decision, reason },
    }),

  verifyOperator: (
    operatorId: string,
    input: { decision: "VERIFIED" | "REJECTED" | "SUSPENDED"; reason?: string; adminNotes?: string },
  ) =>
    request<{ id: string; status: string }>(`/v1/supply/operators/${operatorId}/verify`, {
      method: "POST",
      auth: true,
      body: input,
    }),

  /** Platform-staff queue of PDI technicians, optionally filtered by status (Part 3 §8). */
  supplyTechnicians: (params: { status?: string } = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== "") as [string, string][],
    ).toString();
    return request<{ items: TechnicianProfileView[] }>(`/v1/supply/technicians${qs ? `?${qs}` : ""}`, { auth: true });
  },

  verifyTechnician: (technicianId: string, decision: "VERIFIED" | "REJECTED" | "SUSPENDED", reason?: string) =>
    request<{ id: string; status: string }>(`/v1/supply/technicians/${technicianId}/verify`, {
      method: "POST",
      auth: true,
      body: { decision, reason },
    }),

  reviewDocument: (documentId: string, status: "APPROVED" | "REJECTED" | "EXPIRED", rejectionReason?: string) =>
    request<{ id: string; status: string }>(`/v1/supply/documents/${documentId}`, {
      method: "PATCH",
      auth: true,
      body: { status, rejectionReason },
    }),

  ledger: (bookingId: string) =>
    request<{ items: { id: string; entryType: string; direction: string; amountMinor: string; description: string | null }[] }>(
      `/v1/bookings/${bookingId}/ledger`,
      { auth: true },
    ),

  adminDashboard: () =>
    request<{
      fulfilment: { totalBookings: number; byStatus: Record<string, number>; completionRatePct: number };
      finance: { gmvMinor: string; platformTakeMinor: string; netTakeRatePct: number; escrow: { heldMinor: string } };
      operations: { pdiPending: number; disputes: Record<string, number>; incidents: Record<string, number> };
    }>("/v1/admin/dashboard", { auth: true }),

  // --- Admin command centre (Workstream D) ---------------------------------
  adminOverview: () => request<AdminOverview>("/v1/admin/overview", { auth: true }),

  adminExceptions: (params: { kind?: string; limit?: number } = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== "")
        .map(([k, v]) => [k, String(v)]),
    ).toString();
    return request<{ generatedAt: string; items: AdminExceptionRow[] }>(
      `/v1/admin/exceptions${qs ? `?${qs}` : ""}`,
      { auth: true },
    );
  },

  adminFinance: () => request<AdminFinance>("/v1/admin/finance", { auth: true }),

  adminCompliance: () => request<AdminCompliance>("/v1/admin/compliance", { auth: true }),

  adminConfig: () => request<AdminConfig>("/v1/admin/config", { auth: true }),

  // --- Supply onboarding (self-service) ------------------------------------
  onboardingMe: () => request<OnboardingOverview>("/v1/onboarding/me", { auth: true }),

  onboardingRequirements: (scope: "SUPPLIER" | "MACHINE" | "OPERATOR" | "LOWBED" | "TECHNICIAN") =>
    request<{ items: { code: string; name: string; description: string | null; isRequired: boolean }[] }>(
      `/v1/onboarding/requirements?scope=${scope}`,
      { auth: true },
    ),

  uploadAsset: (input: { kind: "PHOTO" | "VIDEO" | "DOCUMENT"; fileName: string; mimeType: string; dataBase64: string }) =>
    request<{ id: string; kind: string; fileName: string; mimeType: string; url: string }>("/v1/assets", {
      method: "POST",
      auth: true,
      body: input,
    }),

  createSupplier: (input: { displayName: string; type: string; primaryCityId?: string | null }) =>
    request<SupplierProfileView>("/v1/onboarding/supplier", { method: "POST", auth: true, body: input }),

  addSupplierDocument: (
    supplierId: string,
    input: { docCode: string; number?: string | null; expiresAt?: string | null; assetId?: string | null },
  ) =>
    request<{ id: string; docCode: string; status: string }>(`/v1/onboarding/suppliers/${supplierId}/documents`, {
      method: "POST",
      auth: true,
      body: input,
    }),

  deleteSupplierDocument: (supplierId: string, documentId: string) =>
    request<{ ok: boolean }>(`/v1/onboarding/suppliers/${supplierId}/documents/${documentId}`, {
      method: "DELETE",
      auth: true,
    }),

  submitSupplier: (supplierId: string) =>
    request<SupplierProfileView>(`/v1/onboarding/suppliers/${supplierId}/submit`, { method: "POST", auth: true }),

  myOperators: () => request<{ items: OperatorProfileView[] }>("/v1/onboarding/operators", { auth: true }),

  createOperatorProfile: (input: {
    fullName: string;
    phone?: string;
    supplierProfileId?: string | null;
    primaryCityId?: string | null;
    dailyRateMinor?: string;
    classCodes?: string[];
    serviceAreaCodes?: string[];
    headline?: string | null;
    summary?: string | null;
    photoAssetId?: string | null;
    languages?: string[];
    yearsExperience?: number | null;
    availabilityStatus?: string;
  }) => request<OperatorProfileView>("/v1/onboarding/operators", { method: "POST", auth: true, body: input }),

  updateOperatorProfile: (
    id: string,
    patch: {
      fullName?: string;
      primaryCityId?: string | null;
      dailyRateMinor?: string;
      classCodes?: string[];
      serviceAreaCodes?: string[];
      headline?: string | null;
      summary?: string | null;
      photoAssetId?: string | null;
      languages?: string[];
      yearsExperience?: number | null;
      availabilityStatus?: string;
    },
  ) => request<OperatorProfileView>(`/v1/onboarding/operators/${id}`, { method: "PATCH", auth: true, body: patch }),

  addOperatorExperience: (
    id: string,
    input: {
      projectType: string;
      role: string;
      startedAt?: string | null;
      endedAt?: string | null;
      machineClasses?: string[];
      description?: string | null;
    },
  ) => request<OperatorExperienceView>(`/v1/onboarding/operators/${id}/experience`, { method: "POST", auth: true, body: input }),

  deleteOperatorExperience: (id: string, experienceId: string) =>
    request<{ ok: boolean }>(`/v1/onboarding/operators/${id}/experience/${experienceId}`, { method: "DELETE", auth: true }),

  publishOperatorProfile: (id: string) =>
    request<OperatorProfileView>(`/v1/onboarding/operators/${id}/publish`, { method: "POST", auth: true }),

  unpublishOperatorProfile: (id: string) =>
    request<OperatorProfileView>(`/v1/onboarding/operators/${id}/unpublish`, { method: "POST", auth: true }),

  addOperatorCredential: (
    id: string,
    input: { credentialType: string; number?: string | null; assetId?: string | null; expiresAt?: string | null },
  ) =>
    request<{ id: string; credentialType: string; status: string }>(
      `/v1/onboarding/operators/${id}/credentials`,
      { method: "POST", auth: true, body: input },
    ),

  deleteOperatorCredential: (id: string, credentialId: string) =>
    request<{ ok: boolean }>(`/v1/onboarding/operators/${id}/credentials/${credentialId}`, {
      method: "DELETE",
      auth: true,
    }),

  submitOperatorProfile: (id: string) =>
    request<OperatorProfileView>(`/v1/onboarding/operators/${id}/submit`, { method: "POST", auth: true }),

  // --- PDI technician onboarding (self-service, Part 2) --------------------
  myTechnicians: () => request<{ items: TechnicianProfileView[] }>("/v1/onboarding/technicians", { auth: true }),

  createTechnicianProfile: (input: {
    fullName: string;
    phone?: string;
    supplierProfileId?: string | null;
    primaryCityId?: string | null;
    pdiFeeMinor?: string | null;
    serviceAreaCodes?: string[];
  }) => request<TechnicianProfileView>("/v1/onboarding/technicians", { method: "POST", auth: true, body: input }),

  updateTechnicianProfile: (
    id: string,
    patch: {
      fullName?: string;
      primaryCityId?: string | null;
      pdiFeeMinor?: string | null;
      serviceAreaCodes?: string[];
    },
  ) => request<TechnicianProfileView>(`/v1/onboarding/technicians/${id}`, { method: "PATCH", auth: true, body: patch }),

  addTechnicianCredential: (
    id: string,
    input: {
      credentialType: string;
      number?: string | null;
      issuedBy?: string | null;
      issuedAt?: string | null;
      expiresAt?: string | null;
      assetId?: string | null;
    },
  ) =>
    request<TechnicianCredentialView>(`/v1/onboarding/technicians/${id}/credentials`, {
      method: "POST",
      auth: true,
      body: input,
    }),

  deleteTechnicianCredential: (id: string, credentialId: string) =>
    request<{ ok: boolean }>(`/v1/onboarding/technicians/${id}/credentials/${credentialId}`, {
      method: "DELETE",
      auth: true,
    }),

  submitTechnicianProfile: (id: string) =>
    request<TechnicianProfileView>(`/v1/onboarding/technicians/${id}/submit`, { method: "POST", auth: true }),

  createMachineListing: (input: {
    supplierProfileId: string;
    title: string;
    description?: string | null;
    year?: number | null;
    serialNumber?: string | null;
    categoryCode: string;
    classCode: string;
    operatorLockRule?: string;
    minRentalDays?: number;
    dailyRateMinor: string;
    weeklyRateMinor?: string | null;
    monthlyRateMinor?: string | null;
    preferredLowbedVehicleId?: string | null;
  }) => request<MachineListingView>("/v1/onboarding/machines", { method: "POST", auth: true, body: input }),

  updateMachineListing: (
    id: string,
    patch: { preferredLowbedVehicleId?: string | null; operatorLockRule?: string; minRentalDays?: number },
  ) => request<MachineListingView>(`/v1/onboarding/machines/${id}`, { method: "PATCH", auth: true, body: patch }),

  addMachinePhoto: (id: string, input: { assetId: string; caption?: string | null; sortOrder?: number }) =>
    request<MachinePhotoView>(`/v1/onboarding/machines/${id}/photos`, { method: "POST", auth: true, body: input }),

  deleteMachinePhoto: (id: string, photoId: string) =>
    request<{ ok: boolean }>(`/v1/onboarding/machines/${id}/photos/${photoId}`, { method: "DELETE", auth: true }),

  submitMachineListing: (id: string) =>
    request<MachineListingView>(`/v1/onboarding/machines/${id}/submit`, { method: "POST", auth: true }),

  registerLowbed: (input: {
    supplierProfileId: string;
    plateNumber: string;
    payloadTons: number;
    baseMinor: string;
    perTonMinor?: string | null;
    primaryCityId?: string | null;
  }) => request<LowbedView>("/v1/onboarding/lowbeds", { method: "POST", auth: true, body: input }),

  // --- Public supply directory ---------------------------------------------
  directoryOperators: (params: { cityCode?: string; classCode?: string; categoryCode?: string } = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== "") as [string, string][],
    ).toString();
    return request<{ items: DirectoryOperator[] }>(`/v1/directory/operators${qs ? `?${qs}` : ""}`);
  },

  directoryOperator: (id: string) => request<DirectoryOperatorProfile>(`/v1/directory/operators/${id}`),

  directoryLowbeds: (params: { cityCode?: string; minPayloadTons?: number } = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== "")
        .map(([k, v]) => [k, String(v)]),
    ).toString();
    return request<{ items: DirectoryLowbed[] }>(`/v1/directory/lowbeds${qs ? `?${qs}` : ""}`);
  },

  // --- Public confirmation links -------------------------------------------
  confirmPreview: (token: string) =>
    request<{
      reference: string;
      machine: string;
      startAt: string;
      endAt: string;
      partyType: string;
      status: string;
      canRespond: boolean;
    }>(`/v1/bookings/confirm/${token}`),

  respondToConfirmation: (token: string, decision: "CONFIRM" | "DECLINE", reason?: string) =>
    request<{ ok: boolean }>(`/v1/bookings/confirm/${token}`, {
      method: "POST",
      body: { decision, reason },
    }),

  // --- Background jobs (ops console) ---------------------------------------
  jobs: (params: { status?: string; type?: string; limit?: number } = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== "") as [string, string][],
    ).toString();
    return request<{ items: BackgroundJobView[]; stats: Record<string, number> }>(
      `/v1/admin/jobs${qs ? `?${qs}` : ""}`,
      { auth: true },
    );
  },

  retryJob: (id: string) =>
    request<BackgroundJobView>(`/v1/admin/jobs/${id}/retry`, { method: "POST", auth: true, body: {} }),

  cancelJob: (id: string) =>
    request<BackgroundJobView>(`/v1/admin/jobs/${id}/cancel`, { method: "POST", auth: true, body: {} }),

  runJobs: () => request<{ processed: number }>("/v1/admin/jobs/run", { method: "POST", auth: true, body: {} }),

  // --- Feature flags (Workstream I) ----------------------------------------
  flags: () => request<{ items: FlagView[] }>("/v1/admin/flags", { auth: true }),

  createFlag: (input: { key: string; description?: string; enabled?: boolean; rolloutPct?: number }) =>
    request<FlagView>("/v1/admin/flags", { method: "POST", auth: true, body: input }),

  updateFlag: (
    key: string,
    patch: {
      description?: string | null;
      enabled?: boolean;
      killSwitch?: boolean;
      rolloutPct?: number;
      environments?: string[];
      reason?: string;
    },
  ) => request<FlagView>(`/v1/admin/flags/${encodeURIComponent(key)}`, { method: "PATCH", auth: true, body: patch }),

  setFlagOverride: (
    key: string,
    input: { scopeType: FlagScopeType; scopeId: string; enabled: boolean; note?: string },
  ) =>
    request<FlagOverrideView>(`/v1/admin/flags/${encodeURIComponent(key)}/overrides`, {
      method: "PUT",
      auth: true,
      body: input,
    }),

  removeFlagOverride: (key: string, overrideId: string) =>
    request<{ id: string; removed: boolean }>(
      `/v1/admin/flags/${encodeURIComponent(key)}/overrides/${overrideId}`,
      { method: "DELETE", auth: true },
    ),

  // --- Observability board (Workstream H) ----------------------------------
  observability: () => request<ObservabilityBoard>("/v1/admin/observability", { auth: true }),

  // --- Controlled-pilot console (Workstream K) -----------------------------
  pilot: () => request<PilotOverview>("/v1/admin/pilot", { auth: true }),

  updatePilotConfig: (patch: {
    concurrentBookingCap?: number | null;
    requireVerifiedSupplier?: boolean;
    pdiRequiredAboveMinor?: number | null;
    reason?: string;
  }) => request<PilotConfigRow>("/v1/admin/pilot/config", { method: "PATCH", auth: true, body: patch }),

  recordIntervention: (input: { bookingId?: string; kind: string; summary: string; detail?: string }) =>
    request<PilotIntervention>("/v1/admin/pilot/interventions", { method: "POST", auth: true, body: input }),

  recordDebrief: (input: {
    bookingId: string;
    partyType: "CUSTOMER" | "SUPPLIER";
    rating: number;
    wouldRecommend?: boolean;
    notes?: string;
  }) => request<PilotDebrief>("/v1/admin/pilot/debriefs", { method: "POST", auth: true, body: input }),

  // --- Admin controls: maker-checker approvals (hardening §3–§4) -----------
  adminControls: (periodDays = 7) =>
    request<AdminControlsSummary>(`/v1/admin/admin-controls?periodDays=${periodDays}`, { auth: true }),

  approvals: (
    params: {
      status?: string;
      actionType?: string;
      resourceType?: string;
      requestedById?: string;
      limit?: number;
      cursor?: string;
    } = {},
  ) =>
    request<ApprovalListResult>(`/v1/admin/approvals${toQuery(params)}`, { auth: true }),

  approval: (id: string) => request<ApprovalDetail>(`/v1/admin/approvals/${id}`, { auth: true }),

  initiateApproval: (input: {
    actionType: string;
    resourceType: string;
    resourceId: string;
    reason?: string;
    requestSnapshot?: unknown;
    beforeSnapshot?: unknown;
    afterSnapshot?: unknown;
    providerReference?: string | null;
    idempotencyKey?: string | null;
    correlationId?: string | null;
  }) => request<ApprovalDetail>("/v1/admin/approvals", { method: "POST", auth: true, body: input }),

  approveApproval: (id: string, reason?: string) =>
    request<ApprovalDetail>(`/v1/admin/approvals/${id}/approve`, { method: "POST", auth: true, body: { reason } }),

  rejectApproval: (id: string, reason: string) =>
    request<ApprovalDetail>(`/v1/admin/approvals/${id}/reject`, { method: "POST", auth: true, body: { reason } }),

  cancelApproval: (id: string, reason: string) =>
    request<ApprovalDetail>(`/v1/admin/approvals/${id}/cancel`, { method: "POST", auth: true, body: { reason } }),

  // --- Immutable audit trail (hardening §5) -------------------------------
  auditEvents: (
    params: {
      actorUserId?: string;
      action?: string;
      resourceType?: string;
      resourceId?: string;
      bookingId?: string;
      outcome?: string;
      source?: string;
      providerReference?: string;
      correlationId?: string;
      from?: string;
      to?: string;
      limit?: number;
      cursor?: string;
    } = {},
  ) => request<AuditSearchResult>(`/v1/admin/audit-events${toQuery(params)}`, { auth: true }),

  auditEvent: (id: string) => request<AuditEventView>(`/v1/admin/audit-events/${id}`, { auth: true }),

  exportAuditEvents: (params: Record<string, unknown> = {}) =>
    request<AuditExportResult>("/v1/admin/audit-events/export", { method: "POST", auth: true, body: params }),

  alerts: (params: { status?: string; rule?: string; actorUserId?: string; limit?: number; cursor?: string } = {}) =>
    request<{ items: SuspiciousAlertView[]; nextCursor: string | null }>(
      `/v1/admin/alerts${toQuery(params)}`,
      { auth: true },
    ),

  evaluateAlerts: (params: Record<string, unknown> = {}) =>
    request<{ findings: AlertFindingView[]; created: number }>("/v1/admin/alerts/evaluate", {
      method: "POST",
      auth: true,
      body: params,
    }),

  resolveAlert: (id: string, reason: string) =>
    request<SuspiciousAlertView>(`/v1/admin/alerts/${id}/resolve`, { method: "POST", auth: true, body: { reason } }),

  // --- PII access (hardening §6) ------------------------------------------
  maskedPii: (resourceType: string, resourceId: string) =>
    request<PiiMaskedView>(`/v1/admin/pii/${resourceType}/${resourceId}/masked`, { auth: true }),

  revealPii: (resourceType: string, resourceId: string, reason: string) =>
    request<PiiRevealView>(`/v1/admin/pii/${resourceType}/${resourceId}/reveal`, {
      method: "POST",
      auth: true,
      body: { reason },
    }),

  downloadPii: (resourceType: string, resourceId: string, reason: string) =>
    request<PiiDownloadResult>(`/v1/admin/pii/${resourceType}/${resourceId}/download`, {
      method: "POST",
      auth: true,
      body: { reason },
    }),

  // --- Internal financial ledger (hardening §7) ---------------------------
  ledgerAccounts: () =>
    request<{ disclaimer: string; items: LedgerAccountBalanceView[] }>("/v1/admin/ledger/accounts", { auth: true }),

  ledgerPostingRules: () =>
    request<{ disclaimer: string; rules: Record<string, PostingRuleView> }>("/v1/admin/ledger/posting-rules", {
      auth: true,
    }),

  ledgerTransactions: (
    params: { transactionType?: string; bookingId?: string; limit?: number; cursor?: string } = {},
  ) =>
    request<{ disclaimer: string; items: LedgerTransactionView[]; nextCursor: string | null }>(
      `/v1/admin/ledger/transactions${toQuery(params)}`,
      { auth: true },
    ),

  ledgerTransaction: (id: string) =>
    request<{ disclaimer: string; transaction: LedgerTransactionView }>(`/v1/admin/ledger/transactions/${id}`, {
      auth: true,
    }),

  /** Post a balanced manual correction (requires `ledger:adjust`; audited). */
  ledgerAdjust: (input: {
    debitAccountCode: string;
    creditAccountCode: string;
    amountMinor: string;
    currencyCode?: string;
    description: string;
    bookingId?: string | null;
  }) =>
    request<{ disclaimer: string; transactionId: string; status: string; idempotent: boolean }>(
      "/v1/admin/ledger/adjust",
      { method: "POST", auth: true, body: input },
    ),

  reverseLedgerTransaction: (id: string, reason: string) =>
    request<{ disclaimer: string; transactionId: string; status: string; idempotent: boolean }>(
      `/v1/admin/ledger/transactions/${id}/reverse`,
      { method: "POST", auth: true, body: { reason } },
    ),

  // --- Reconciliation (hardening §8) --------------------------------------
  reconciliation: () => request<ReconciliationDashboardView>("/v1/admin/reconciliation", { auth: true }),

  reconciliationItems: (
    params: {
      status?: string;
      sourceType?: string;
      assignedToUserId?: string;
      bookingId?: string;
      minAmountMinor?: string;
      limit?: number;
      cursor?: string;
    } = {},
  ) =>
    request<{ items: ReconciliationItemView[]; nextCursor: string | null }>(
      `/v1/admin/reconciliation/items${toQuery(params)}`,
      { auth: true },
    ),

  reconciliationItem: (id: string) =>
    request<ReconciliationItemDetail>(`/v1/admin/reconciliation/items/${id}`, { auth: true }),

  importReconciliation: (input: {
    sourceType: string;
    batchLabel?: string;
    dateWindowDays?: number;
    mode?: "records" | "synthetic";
    records?: Record<string, unknown>[];
    bookingReference?: string;
  }) =>
    request<ReconciliationImportResult>("/v1/admin/reconciliation/import", {
      method: "POST",
      auth: true,
      body: input,
    }),

  assignReconciliationItem: (id: string, assignedToUserId: string | null) =>
    request<ReconciliationItemView>(`/v1/admin/reconciliation/items/${id}/assign`, {
      method: "POST",
      auth: true,
      body: { assignedToUserId },
    }),

  noteReconciliationItem: (id: string, note: string) =>
    request<ReconciliationItemView>(`/v1/admin/reconciliation/items/${id}/note`, {
      method: "POST",
      auth: true,
      body: { note },
    }),

  resolveReconciliationItem: (id: string, reason: string, ledgerTransactionId?: string | null) =>
    request<ReconciliationItemView>(`/v1/admin/reconciliation/items/${id}/resolve`, {
      method: "POST",
      auth: true,
      body: { reason, ledgerTransactionId: ledgerTransactionId ?? undefined },
    }),

  waiveReconciliationItem: (id: string, reason: string) =>
    request<ReconciliationItemView>(`/v1/admin/reconciliation/items/${id}/waive`, {
      method: "POST",
      auth: true,
      body: { reason },
    }),

  // --- Financial control centre (audit-remediation §5–§9, §18) -------------
  financeOverview: (params: { from?: string; to?: string; currencyCode?: string } = {}) =>
    request<FinanceOverview>(`/v1/admin/finance/overview${toQuery(params)}`, { auth: true }),

  financeRevenue: (params: { from?: string; to?: string; currencyCode?: string } = {}) =>
    request<{ currencyCode: string; generatedAt: string; metrics: Record<string, string | number>; definitions: FinanceMetricDefinition[] }>(
      `/v1/admin/finance/revenue${toQuery(params)}`,
      { auth: true },
    ),

  financeBookings: (params: { status?: string; vertical?: string; limit?: number } = {}) =>
    request<{ items: BookingProfitabilityView[] }>(`/v1/admin/finance/bookings${toQuery(params)}`, { auth: true }),

  financeBookingProfitability: (id: string) =>
    request<BookingProfitabilityDetail>(`/v1/admin/finance/bookings/${id}/profitability`, { auth: true }),

  financeRecalculateProfitability: (id: string, thresholdBp?: number) =>
    request<BookingProfitabilityView>(`/v1/admin/finance/bookings/${id}/profitability/recalculate`, {
      method: "POST",
      auth: true,
      body: { thresholdBp, recalculate: true },
    }),

  financeApproveProfitabilityException: (id: string, reason: string) =>
    request<BookingProfitabilityView>(`/v1/admin/finance/bookings/${id}/profitability/exception`, {
      method: "POST",
      auth: true,
      body: { reason },
    }),

  financeCosts: (params: { bookingId?: string; costCategory?: string; state?: string } = {}) =>
    request<{ items: CostAllocationView[] }>(`/v1/admin/finance/costs${toQuery(params)}`, { auth: true }),

  financeCreateCost: (input: {
    bookingId: string;
    costCategory: string;
    amountMinor: string;
    currencyCode: string;
    state?: string;
    providerReference?: string | null;
    accountingPeriod?: string | null;
  }) => request<CostAllocationView>("/v1/admin/finance/costs", { method: "POST", auth: true, body: input }),

  financeApproveCost: (id: string) =>
    request<CostAllocationView>(`/v1/admin/finance/costs/${id}/approve`, { method: "POST", auth: true, body: {} }),

  financePayables: (params: { from?: string; to?: string; currencyCode?: string } = {}) =>
    request<PayablesView>(`/v1/admin/finance/payables${toQuery(params)}`, { auth: true }),

  financeSettlements: (params: { from?: string; to?: string; currencyCode?: string } = {}) =>
    request<FinanceSettlementsView>(`/v1/admin/finance/settlements${toQuery(params)}`, { auth: true }),

  financeReconciliation: (params: { from?: string; to?: string; currencyCode?: string } = {}) =>
    request<FinanceSettlementsView>(`/v1/admin/finance/reconciliation${toQuery(params)}`, { auth: true }),

  financeRefunds: (params: { from?: string; to?: string; currencyCode?: string } = {}) =>
    request<{ currencyCode: string; generatedAt: string; refunds: FinanceRefundsView["refunds"] }>(
      `/v1/admin/finance/refunds${toQuery(params)}`,
      { auth: true },
    ),

  financeDisputes: (params: { from?: string; to?: string; currencyCode?: string } = {}) =>
    request<{ currencyCode: string; generatedAt: string; disputes: FinanceRefundsView["disputes"] }>(
      `/v1/admin/finance/disputes${toQuery(params)}`,
      { auth: true },
    ),

  financeCashflow: (params: { from?: string; to?: string; currencyCode?: string } = {}) =>
    request<CashflowForecastView>(`/v1/admin/finance/cashflow${toQuery(params)}`, { auth: true }),

  financeReports: (params: { dimension?: string; from?: string; to?: string; currencyCode?: string } = {}) =>
    request<ProfitabilityByDimensionView>(`/v1/admin/finance/reports${toQuery(params)}`, { auth: true }),

  pricingRules: (params: { status?: string; vertical?: string } = {}) =>
    request<{ items: PricingRuleView[] }>(`/v1/admin/pricing-rules${toQuery(params)}`, { auth: true }),

  createPricingRule: (input: {
    name: string;
    currencyCode: string;
    vertical?: string | null;
    pricingBasis?: string | null;
    customerConvenienceFeePct?: number | null;
    supplierCommissionPct?: number | null;
    operatorServiceChargePct?: number | null;
    pdiChargeMinor?: string | null;
    mobilisationChargePct?: number | null;
    miningPremiumPct?: number | null;
    minPlatformFeeMinor?: string | null;
    maxPlatformFeeMinor?: string | null;
    priority?: number;
    effectiveFrom: string;
    effectiveTo?: string | null;
    reason?: string | null;
  }) => request<PricingRuleView>("/v1/admin/pricing-rules", { method: "POST", auth: true, body: input }),

  submitPricingRule: (id: string) =>
    request<PricingRuleView>(`/v1/admin/pricing-rules/${id}/submit`, { method: "POST", auth: true, body: {} }),

  approvePricingRule: (id: string, reason?: string) =>
    request<PricingRuleView>(`/v1/admin/pricing-rules/${id}/approve`, { method: "POST", auth: true, body: { reason } }),

  retirePricingRule: (id: string, reason: string) =>
    request<PricingRuleView>(`/v1/admin/pricing-rules/${id}/retire`, { method: "POST", auth: true, body: { reason } }),

  // --- Mining vertical (mining expansion §4–§18) ---------------------------
  // All mining endpoints live under `/v1/mining` and are permission-gated. The
  // client always sends auth so server-side role checks (and never the client)
  // decide eligibility, pricing and compliance.

  miningProjects: (params: { status?: string; limit?: number; cursor?: string } = {}) =>
    request<{ items: MiningProjectView[]; nextCursor: string | null }>(
      `/v1/mining/projects${toQuery(params)}`,
      { auth: true },
    ),

  createMiningProject: (input: {
    name: string;
    reference?: string;
    status?: string;
    currencyCode?: string;
    startDate?: string;
    expectedEndDate?: string;
    cityId?: string;
    procurementNotes?: string;
    procApprovalRequired?: boolean;
    primaryContactName?: string;
    primaryContactPhone?: string;
    operationalContactName?: string;
    operationalContactPhone?: string;
    billingContactName?: string;
    billingContactPhone?: string;
    notes?: string;
    constraints?: string;
  }) => request<MiningProjectView>("/v1/mining/projects", { method: "POST", auth: true, body: input }),

  miningProject: (id: string) => request<MiningProjectView>(`/v1/mining/projects/${id}`, { auth: true }),

  miningSites: (projectId: string, params: { limit?: number; cursor?: string } = {}) =>
    request<{ items: MineSiteView[]; nextCursor: string | null }>(
      `/v1/mining/projects/${projectId}/sites${toQuery(params)}`,
      { auth: true },
    ),

  createMineSite: (
    projectId: string,
    input: {
      name: string;
      addressLine: string;
      cityId?: string;
      region?: string;
      countryCode?: string;
      latitude?: number;
      longitude?: number;
      accessInstructions?: string;
      restrictedAccess?: boolean;
      operatingHours?: string;
      shiftWindows?: string;
      emergencyContactName?: string;
      emergencyContactPhone?: string;
      inductionRequired?: boolean;
      ppeRequirements?: string[];
      medicalRequirements?: string;
      permitRequirements?: string;
      accommodationNotes?: string;
      transportNotes?: string;
      connectivityNotes?: string;
      ownership?: string;
    },
  ) => request<MineSiteView>(`/v1/mining/projects/${projectId}/sites`, { method: "POST", auth: true, body: input }),

  miningSite: (id: string) => request<MineSiteView>(`/v1/mining/sites/${id}`, { auth: true }),

  miningRequirements: (siteId: string) =>
    request<{ items: MineSiteRequirementView[] }>(`/v1/mining/sites/${siteId}/requirements`, { auth: true }),

  createMiningRequirement: (
    siteId: string,
    input: {
      requirementType: string;
      scope?: string;
      title: string;
      description?: string;
      isMandatory?: boolean;
      expiresAt?: string;
      resourceType?: string;
      resourceId?: string;
    },
  ) =>
    request<MineSiteRequirementView>(`/v1/mining/sites/${siteId}/requirements`, {
      method: "POST",
      auth: true,
      body: input,
    }),

  verifyMiningRequirement: (id: string, status: string, reason?: string) =>
    request<MineSiteRequirementView>(`/v1/mining/requirements/${id}/verify`, {
      method: "POST",
      auth: true,
      body: { status, reason },
    }),

  miningShiftTemplates: (params: { projectId?: string; limit?: number; cursor?: string } = {}) =>
    request<{ items: MiningShiftTemplateView[]; nextCursor: string | null }>(
      `/v1/mining/shift-templates${toQuery(params)}`,
      { auth: true },
    ),

  createMiningShiftTemplate: (input: {
    name: string;
    projectId?: string;
    startTime: string;
    endTime: string;
    breakMinutes?: number;
    isNight?: boolean;
    overtimeAfterHours?: number;
    shiftPremiumPct?: number;
    maxScheduledHours?: number;
  }) =>
    request<MiningShiftTemplateView>("/v1/mining/shift-templates", { method: "POST", auth: true, body: input }),

  miningEquipment: (params: {
    categoryCode?: string;
    cityId?: string;
    miningOnly?: boolean;
    limit?: number;
    cursor?: string;
  } = {}) =>
    request<{ items: MiningEquipmentView[]; nextCursor: string | null }>(
      `/v1/mining/equipment${toQuery(params)}`,
      { auth: true },
    ),

  miningOperators: (params: {
    siteId?: string;
    classId?: string;
    requiredExperienceYears?: number;
    requiresRemoteSite?: boolean;
    limit?: number;
    cursor?: string;
  } = {}) =>
    request<{ items: MiningOperatorOption[]; nextCursor: string | null }>(
      `/v1/mining/operators${toQuery(params)}`,
      { auth: true },
    ),

  miningQuote: (input: {
    machineId?: string;
    pricingBasis: string;
    quantity: number;
    baseRateMinor?: string;
    machineCount?: number;
    operatorDays?: number;
    operatorSource?: "PLATFORM" | "OWNER_MANDATED" | "CUSTOMER_PROVIDED" | "NONE";
    operatorDailyRateMinor?: string | null;
    includePdi?: boolean;
    pdiFeeMinor?: string | null;
    mobilisationMinor?: string | null;
    remoteSiteSurchargeMinor?: string | null;
    standbyHours?: number;
    standbyRateMinorPerHour?: string | null;
    overtimeHours?: number;
    overtimeRateMinorPerHour?: string | null;
    fuelSurchargeMinor?: string | null;
    productionUnit?: string | null;
    outputRateMinorPerUnit?: string | null;
    cityId?: string;
  }) => request<MiningQuoteView>("/v1/mining/quote", { method: "POST", auth: true, body: input }),

  miningBookings: (params: { status?: string; projectId?: string; machineId?: string; limit?: number; cursor?: string } = {}) =>
    request<{ items: MiningBookingSummaryView[]; nextCursor: string | null }>(
      `/v1/mining/bookings${toQuery(params)}`,
      { auth: true },
    ),

  createMiningBooking: (input: MiningBookingCreateInput) =>
    request<MiningBookingCreatedView>("/v1/mining/bookings", { method: "POST", auth: true, body: input }),

  miningBooking: (id: string) => request<MiningBookingDetailView>(`/v1/mining/bookings/${id}`, { auth: true }),

  miningShiftLogs: (bookingId: string) =>
    request<{ items: MiningShiftLogView[] }>(`/v1/mining/bookings/${bookingId}/shift-logs`, { auth: true }),

  createMiningShiftLog: (
    bookingId: string,
    input: {
      machineId?: string;
      operatorProfileId?: string;
      shiftTemplateId?: string;
      shiftDate: string;
      shiftName: string;
      startAt: string;
      endAt: string;
      breakMinutes?: number;
      operatingHours: number;
      idleHours?: number;
      standbyHours?: number;
      meterStart?: number;
      meterEnd?: number;
      fuelIssuedLitres?: number;
      fuelConsumedLitres?: number;
      workArea?: string;
      weatherCondition?: string;
      delayReason?: string;
      safetyIncident?: boolean;
      breakdownFlag?: boolean;
      notes?: string;
    },
  ) =>
    request<MiningShiftLogView>(`/v1/mining/bookings/${bookingId}/shift-logs`, {
      method: "POST",
      auth: true,
      body: input,
    }),

  miningProduction: (bookingId: string) =>
    request<{ items: MiningProductionRecordView[] }>(`/v1/mining/bookings/${bookingId}/production`, { auth: true }),

  createMiningProduction: (
    bookingId: string,
    input: {
      shiftLogId?: string;
      machineId?: string;
      productionDate: string;
      quantity: number;
      unit: string;
      workArea?: string;
      notes?: string;
    },
  ) =>
    request<MiningProductionRecordView>(`/v1/mining/bookings/${bookingId}/production`, {
      method: "POST",
      auth: true,
      body: input,
    }),

  miningEvents: (bookingId: string, params: { status?: string; limit?: number; cursor?: string } = {}) =>
    request<{ items: MiningOperationalEventView[]; nextCursor: string | null }>(
      `/v1/mining/bookings/${bookingId}/events${toQuery(params)}`,
      { auth: true },
    ),

  createMiningEvent: (
    bookingId: string,
    input: {
      type: string;
      status?: "PENDING" | "DONE" | "FAILED";
      occurredAt?: string;
      reason?: string;
      reference?: string;
      metadata?: Record<string, unknown>;
      machineId?: string;
    },
  ) =>
    request<MiningOperationalEventView>(`/v1/mining/bookings/${bookingId}/events`, {
      method: "POST",
      auth: true,
      body: input,
    }),

  miningBookingDowntime: (bookingId: string) =>
    request<{ items: MiningDowntimeRecordView[] }>(`/v1/mining/bookings/${bookingId}/downtime`, { auth: true }),

  reportMiningDowntime: (
    bookingId: string,
    input: {
      machineId?: string;
      type?: string;
      faultDescription: string;
      severity?: string;
      startedAt: string;
      replacementDecided?: boolean;
      customerNotified?: boolean;
    },
  ) =>
    request<MiningDowntimeRecordView>(`/v1/mining/bookings/${bookingId}/downtime`, {
      method: "POST",
      auth: true,
      body: input,
    }),

  updateMiningDowntime: (
    id: string,
    input: {
      status?: string;
      endedAt?: string;
      technicianProfileId?: string;
      replacementDecided?: boolean;
      customerNotified?: boolean;
      resolutionNotes?: string;
    },
  ) =>
    request<MiningDowntimeRecordView>(`/v1/mining/downtime/${id}`, { method: "PATCH", auth: true, body: input }),

  miningDowntimeList: (params: { status?: string; machineId?: string; limit?: number; cursor?: string } = {}) =>
    request<{ items: MiningDowntimeRecordView[]; nextCursor: string | null }>(
      `/v1/mining/downtime${toQuery(params)}`,
      { auth: true },
    ),

  miningChangeOrders: (bookingId: string) =>
    request<{ items: MiningChangeOrderView[] }>(`/v1/mining/bookings/${bookingId}/change-orders`, { auth: true }),

  createMiningChangeOrder: (bookingId: string, input: { reason: string; change: Record<string, unknown> }) =>
    request<MiningChangeOrderView>(`/v1/mining/bookings/${bookingId}/change-orders`, {
      method: "POST",
      auth: true,
      body: input,
    }),

  decideMiningChangeOrder: (
    id: string,
    input: { decision: "APPROVE" | "REJECT"; reason?: string; party?: "CUSTOMER" | "OPERATIONS" },
  ) =>
    request<MiningChangeOrderView>(`/v1/mining/change-orders/${id}/decision`, {
      method: "POST",
      auth: true,
      body: input,
    }),

  miningCompliance: (params: { status?: string; limit?: number; cursor?: string } = {}) =>
    request<{
      items: MineSiteRequirementView[];
      nextCursor: string | null;
      cleared: boolean;
      blockers: string[];
    }>(`/v1/mining/compliance${toQuery(params)}`, { auth: true }),

  miningDashboardCustomer: () =>
    request<MiningCustomerDashboardView>("/v1/mining/dashboards/customer", { auth: true }),

  miningDashboardOperations: () =>
    request<MiningOperationsDashboardView>("/v1/mining/dashboards/operations", { auth: true }),

  miningDashboardFinance: () =>
    request<MiningFinanceDashboardView>("/v1/mining/dashboards/finance", { auth: true }),

  miningDashboardMachineOwner: () =>
    request<MiningMachineOwnerDashboardView>("/v1/mining/dashboards/machine-owner", { auth: true }),

  miningDashboardOperator: () =>
    request<MiningOperatorDashboardView>("/v1/mining/dashboards/operator", { auth: true }),

  miningDashboardTechnician: () =>
    request<MiningTechnicianDashboardView>("/v1/mining/dashboards/technician", { auth: true }),

  // --- Organisations (multi-user accounts) ---------------------------------
  // The server derives the active organisation from the authenticated session;
  // the client only renders what it is given and never decides access.
  myOrganisations: () => request<OrganisationSummary[]>("/v1/me/organisations", { auth: true }),

  activeOrganisation: () => request<ActiveOrganisation>("/v1/me/active-organisation", { auth: true }),

  switchOrganisation: (id: string) =>
    request<{ organisationId: string; role: string }>(`/v1/me/organisations/${id}/switch`, {
      method: "POST",
      auth: true,
      body: {},
    }),

  createOrganisation: (input: {
    name: string;
    type: OrganisationType;
    countryId?: string;
    cityId?: string;
    region?: string;
    registrationNumber?: string;
    taxId?: string;
    contactEmail?: string;
    contactPhone?: string;
    billingEmail?: string;
    billingAddress?: string;
  }) => request<OrganisationDetail>("/v1/organisations", { method: "POST", auth: true, body: input }),

  organisation: (id: string) => request<OrganisationDetail>(`/v1/organisations/${id}`, { auth: true }),

  updateOrganisation: (
    id: string,
    patch: {
      name?: string;
      cityId?: string | null;
      region?: string | null;
      registrationNumber?: string | null;
      taxId?: string | null;
      contactEmail?: string | null;
      contactPhone?: string | null;
      billingEmail?: string | null;
      billingAddress?: string | null;
    },
  ) => request<OrganisationDetail>(`/v1/organisations/${id}`, { method: "PATCH", auth: true, body: patch }),

  archiveOrganisation: (id: string, reason: string) =>
    request<OrganisationDetail>(`/v1/organisations/${id}/archive`, {
      method: "POST",
      auth: true,
      body: { reason },
    }),

  organisationOverview: (id: string) =>
    request<OrganisationOverview>(`/v1/organisations/${id}/overview`, { auth: true }),

  organisationMembers: (id: string, params: { status?: string; limit?: number; cursor?: string } = {}) =>
    request<OrgResourcePage<OrganisationMember>>(`/v1/organisations/${id}/members${toQuery(params)}`, { auth: true }),

  organisationInvitations: (id: string, params: { status?: string; limit?: number; cursor?: string } = {}) =>
    request<OrgResourcePage<OrganisationInvitation>>(`/v1/organisations/${id}/invitations${toQuery(params)}`, {
      auth: true,
    }),

  /** Returns the raw invitation token exactly once, for delivery. */
  inviteMember: (id: string, input: { email: string; role: OrganisationRole; reason?: string }) =>
    request<{ invitation: OrganisationInvitation; token: string }>(`/v1/organisations/${id}/invitations`, {
      method: "POST",
      auth: true,
      body: input,
    }),

  resendInvitation: (id: string, invitationId: string) =>
    request<{ invitation: OrganisationInvitation; token: string }>(
      `/v1/organisations/${id}/invitations/${invitationId}/resend`,
      { method: "POST", auth: true, body: {} },
    ),

  revokeInvitation: (id: string, invitationId: string, reason?: string) =>
    request<OrganisationInvitation>(`/v1/organisations/${id}/invitations/${invitationId}/revoke`, {
      method: "POST",
      auth: true,
      body: { reason },
    }),

  acceptInvitation: (token: string) =>
    request<{ organisationId: string; organisationName: string; role: string; membershipStatus: string }>(
      `/v1/invitations/${encodeURIComponent(token)}/accept`,
      { method: "POST", auth: true, body: {} },
    ),

  changeMemberRole: (id: string, memberId: string, input: { role: OrganisationRole; reason?: string }) =>
    request<OrganisationMember>(`/v1/organisations/${id}/members/${memberId}/role`, {
      method: "POST",
      auth: true,
      body: input,
    }),

  suspendMember: (id: string, memberId: string, reason?: string) =>
    request<OrganisationMember>(`/v1/organisations/${id}/members/${memberId}/suspend`, {
      method: "POST",
      auth: true,
      body: { reason },
    }),

  removeMember: (id: string, memberId: string, reason?: string) =>
    request<OrganisationMember>(`/v1/organisations/${id}/members/${memberId}/remove`, {
      method: "POST",
      auth: true,
      body: { reason },
    }),

  organisationProjects: (id: string, params: { status?: string; limit?: number; cursor?: string } = {}) =>
    request<OrgResourcePage<OrgProjectRow>>(`/v1/organisations/${id}/projects${toQuery(params)}`, { auth: true }),

  organisationSites: (id: string, params: { limit?: number; cursor?: string } = {}) =>
    request<OrgResourcePage<OrgSiteRow>>(`/v1/organisations/${id}/sites${toQuery(params)}`, { auth: true }),

  organisationQuotes: (id: string, params: { status?: string; limit?: number; cursor?: string } = {}) =>
    request<OrgResourcePage<OrgQuoteRow>>(`/v1/organisations/${id}/quotes${toQuery(params)}`, { auth: true }),

  organisationBookings: (id: string, params: { status?: string; limit?: number; cursor?: string } = {}) =>
    request<OrgResourcePage<OrgBookingRow>>(`/v1/organisations/${id}/bookings${toQuery(params)}`, { auth: true }),

  organisationChangeOrders: (id: string, params: { status?: string; limit?: number; cursor?: string } = {}) =>
    request<OrgResourcePage<OrgChangeOrderRow>>(`/v1/organisations/${id}/change-orders${toQuery(params)}`, {
      auth: true,
    }),

  organisationAuditEvents: (id: string, params: { limit?: number; cursor?: string } = {}) =>
    request<OrgResourcePage<OrgAuditRow>>(`/v1/organisations/${id}/audit-events${toQuery(params)}`, { auth: true }),
};

/** Build a `?a=1&b=2` suffix from defined, non-empty params. */
function toQuery(params: Record<string, unknown>): string {
  const qs = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => [k, String(v)]),
  ).toString();
  return qs ? `?${qs}` : "";
}

/**
 * Shared caveat shown wherever internal-ledger figures appear. Kept in sync
 * with the string the API returns so the console and the API never disagree.
 */
export const LEDGER_DISCLAIMER =
  "Groundline's internal ledger and workflow records do not constitute a regulated escrow, safeguarded client-money account, or bank settlement account.";
