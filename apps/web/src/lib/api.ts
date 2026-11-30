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
    request<{ items: { code: string; name: string; currencyCode: string; timeZoneCode: string }[] }>(
      "/v1/locations/cities",
    ),

  categories: () =>
    request<{ items: { code: string; name: string; classes: { code: string; name: string }[] }[] }>(
      "/v1/catalogue/categories",
    ),

  machines: () =>
    request<{
      items: {
        id: string;
        title: string;
        status: string;
        operatorLockRule: string;
        minRentalDays: number;
        category: { code: string; name: string };
        class: { code: string; name: string };
        supplier: { displayName: string };
        rate: { currencyCode: string; dailyRateMinor: string } | null;
      }[];
    }>("/v1/machines?limit=10"),
};
