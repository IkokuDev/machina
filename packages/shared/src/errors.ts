/**
 * Canonical error taxonomy shared across the API and (later) other consumers.
 * Every thrown AppError is translated by the API error handler into a stable
 * JSON envelope: { error: { code, message, details, requestId } }.
 */

export type AppErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "PRECONDITION_FAILED"
  | "UPSTREAM_ERROR"
  | "INTERNAL";

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly httpStatus: number;
  readonly details?: unknown;
  readonly expose: boolean;

  constructor(
    code: AppErrorCode,
    message: string,
    httpStatus: number,
    options: { details?: unknown; expose?: boolean; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "AppError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = options.details;
    this.expose = options.expose ?? true;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError("BAD_REQUEST", message, 400, { details });

export const validationError = (message: string, details?: unknown) =>
  new AppError("VALIDATION_ERROR", message, 422, { details });

export const unauthorized = (message = "Authentication required") =>
  new AppError("UNAUTHORIZED", message, 401);

export const forbidden = (message = "You do not have access to this resource") =>
  new AppError("FORBIDDEN", message, 403);

export const notFound = (message = "Resource not found") =>
  new AppError("NOT_FOUND", message, 404);

export const conflict = (message: string, details?: unknown) =>
  new AppError("CONFLICT", message, 409, { details });

export const preconditionFailed = (message: string, details?: unknown) =>
  new AppError("PRECONDITION_FAILED", message, 412, { details });

export const rateLimited = (message = "Too many requests") =>
  new AppError("RATE_LIMITED", message, 429);

export const upstreamError = (message: string, details?: unknown) =>
  new AppError("UPSTREAM_ERROR", message, 502, { details });
