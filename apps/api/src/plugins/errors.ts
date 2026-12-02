import fp from "fastify-plugin";
import type { FastifyError, FastifyRequest } from "fastify";
import { ZodError } from "zod";
import { Prisma } from "@abuja/db";
import { AppError, type AppErrorCode } from "@abuja/shared";

interface ErrorEnvelope {
  error: {
    code: AppErrorCode;
    message: string;
    details?: unknown;
    requestId: string;
    /** W3C trace id (Workstream H / §7) so a report can be joined to the trace. */
    traceId?: string;
  };
}

/**
 * Single place that turns any thrown value into a stable JSON envelope. Never
 * leaks internal messages for unexpected failures in production.
 *
 * Every 5xx is also handed to the error-tracking sink (§7) with the request's
 * trace id, so a server error is both counted (metrics), logged (pino) and — when
 * `ERROR_TRACKING_WEBHOOK_URL` is set — shipped to an external collector.
 */
export const errorHandlerPlugin = fp(async (app) => {
  /** Ship a server error to the configured tracker; no-op when disabled. */
  function reportServerError(
    request: FastifyRequest,
    info: { code: string; status: number; message: string; error: unknown },
  ): void {
    if (info.status < 500) return;
    app.errorTracker.report({
      code: info.code,
      status: info.status,
      message: info.message,
      stack: info.error instanceof Error ? info.error.stack : undefined,
      method: request.method,
      route: request.routeOptions?.url ?? undefined,
      url: request.url,
      requestId: request.id,
      traceId: request.traceId || undefined,
      spanId: request.spanId || undefined,
      userId: request.auth?.userId ?? null,
    });
  }

  app.setNotFoundHandler((request, reply) => {
    const body: ErrorEnvelope = {
      error: {
        code: "NOT_FOUND",
        message: `Route ${request.method} ${request.url} not found`,
        requestId: request.id,
        traceId: request.traceId || undefined,
      },
    };
    app.metrics.httpErrors.inc({ code: "NOT_FOUND" });
    reply.status(404).send(body);
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof AppError) {
      app.metrics.httpErrors.inc({ code: error.code });
      reportServerError(request, {
        code: error.code,
        status: error.httpStatus,
        message: error.message,
        error,
      });
      reply.status(error.httpStatus).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
          requestId: request.id,
          traceId: request.traceId || undefined,
        },
      } satisfies ErrorEnvelope);
      return;
    }

    if (error instanceof ZodError) {
      app.metrics.httpErrors.inc({ code: "VALIDATION_ERROR" });
      reply.status(422).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: error.flatten(),
          requestId: request.id,
          traceId: request.traceId || undefined,
        },
      } satisfies ErrorEnvelope);
      return;
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        app.metrics.httpErrors.inc({ code: "CONFLICT" });
        reply.status(409).send({
          error: {
            code: "CONFLICT",
            message: "A record with these values already exists",
            details: error.meta,
            requestId: request.id,
            traceId: request.traceId || undefined,
          },
        } satisfies ErrorEnvelope);
        return;
      }
      if (error.code === "P2025") {
        app.metrics.httpErrors.inc({ code: "NOT_FOUND" });
        reply.status(404).send({
          error: {
            code: "NOT_FOUND",
            message: "Record not found",
            requestId: request.id,
            traceId: request.traceId || undefined,
          },
        } satisfies ErrorEnvelope);
        return;
      }
    }

    // Fastify's own errors (validation, rate limit) carry a statusCode.
    const status = typeof error.statusCode === "number" ? error.statusCode : 500;
    if (status < 500) {
      app.metrics.httpErrors.inc({ code: status === 429 ? "RATE_LIMITED" : "BAD_REQUEST" });
      reply.status(status).send({
        error: {
          code: status === 429 ? "RATE_LIMITED" : "BAD_REQUEST",
          message: error.message,
          requestId: request.id,
          traceId: request.traceId || undefined,
        },
      } satisfies ErrorEnvelope);
      return;
    }

    app.metrics.httpErrors.inc({ code: "INTERNAL" });
    request.log.error({ err: error }, "unhandled error");
    reportServerError(request, {
      code: "INTERNAL",
      status: 500,
      message: error.message,
      error,
    });
    reply.status(500).send({
      error: {
        code: "INTERNAL",
        message: "An unexpected error occurred",
        requestId: request.id,
        traceId: request.traceId || undefined,
      },
    } satisfies ErrorEnvelope);
  });
});
