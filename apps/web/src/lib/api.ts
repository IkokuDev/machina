const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

const ACCESS_KEY = "abuja.accessToken";
const REFRESH_KEY = "abuja.refreshToken";

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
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
  };
  pricing: {
    lines: QuoteLine[];
    rentalDays: number;
    subtotalMinor: string;
    customerFeeMinor: string;
    customerTotalMinor: string;
    depositMinor: string;
  } | null;
  issues: { code: string; message: string }[];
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

export interface OperatorProfileView {
  id: string;
  fullName: string;
  phoneE164: string;
  status: string;
  primaryCityId: string | null;
  credentials: { id: string; credentialType: string; number: string | null; assetId: string | null; status: string }[];
  rates: { dailyRateMinor: string; currencyCode: string }[];
  competencies: { class: { code: string; name: string } }[];
  serviceAreas: { serviceArea: { code: string; name: string } }[];
}

export interface LowbedView {
  id: string;
  plateNumber: string;
  payloadTons: string;
  status: string;
  rates: { baseMinor: string; perTonMinor: string | null; currencyCode: string }[];
}

export interface OnboardingOverview {
  suppliers: SupplierProfileView[];
  operators: OperatorProfileView[];
  machines: MachineListingView[];
  lowbeds: LowbedView[];
  kyc: { suppliers: { supplierProfileId: string; kyc: KycResult }[]; operators: { operatorProfileId: string; kyc: KycResult }[] };
}

export interface DirectoryOperator {
  id: string;
  fullName: string;
  status: string;
  supplier: string | null;
  dailyRateMinor: string | null;
  currencyCode: string;
  competencies: { code: string; name: string }[];
  serviceAreas: { code: string; name: string }[];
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

export const api = {
  requestOtp: (phone: string) =>
    request<{ sent: true; expiresInSeconds: number; devCode?: string }>("/auth/request-otp", {
      method: "POST",
      body: { phone },
    }),

  verifyOtp: (phone: string, code: string, fullName?: string) =>
    request<{ user: CurrentUser; tokens: AuthTokens }>("/auth/verify-otp", {
      method: "POST",
      body: { phone, code, ...(fullName ? { fullName } : {}) },
    }),

  me: () => request<CurrentUser>("/me", { auth: true }),

  cities: () =>
    request<{ items: { id: string; code: string; name: string; currencyCode: string; timeZoneCode: string }[] }>(
      "/v1/locations/cities",
    ),

  serviceAreas: (cityCode: string) =>
    request<{ items: { id: string; code: string; name: string; type: string }[] }>(
      `/v1/locations/cities/${cityCode}/service-areas`,
    ),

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
    request<{ available: boolean; issues: { code: string; message: string }[]; conflicts: unknown[] }>(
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

  schedulePdi: (bookingId: string) =>
    request<{ id: string; status: string }>(`/v1/bookings/${bookingId}/pdi`, {
      method: "POST",
      auth: true,
      body: {},
    }),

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
    dailyRateMinor?: string;
    classCodes?: string[];
    serviceAreaCodes?: string[];
  }) => request<OperatorProfileView>("/v1/onboarding/operators", { method: "POST", auth: true, body: input }),

  updateOperatorProfile: (
    id: string,
    patch: { fullName?: string; dailyRateMinor?: string; classCodes?: string[]; serviceAreaCodes?: string[] },
  ) => request<OperatorProfileView>(`/v1/onboarding/operators/${id}`, { method: "PATCH", auth: true, body: patch }),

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

  // --- Observability board (Workstream H) ----------------------------------
  observability: () => request<ObservabilityBoard>("/v1/admin/observability", { auth: true }),
};
