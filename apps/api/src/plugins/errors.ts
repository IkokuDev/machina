import fp from "fastify-plugin";
import type { FastifyError } from "fastify";
import { ZodError } from "zod";
import { Prisma } from "@abuja/db";
import { AppError, type AppErrorCode } from "@abuja/shared";

interface ErrorEnvelope {
  error: {
    code: AppErrorCode;
    message: string;
    details?: unknown;
    requestId: string;
  };
}

/**
 * Single place that turns any thrown value into a stable JSON envelope. Never
 * leaks internal messages for unexpected failures in production.
 */
export const errorHandlerPlugin = fp(async (app) => {
  app.setNotFoundHandler((request, reply) => {
    const body: ErrorEnvelope = {
      error: {
        code: "NOT_FOUND",
        message: `Route ${request.method} ${request.url} not found`,
        requestId: request.id,
      },
    };
    reply.status(404).send(body);
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof AppError) {
      reply.status(error.httpStatus).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
          requestId: request.id,
        },
      } satisfies ErrorEnvelope);
      return;
    }

    if (error instanceof ZodError) {
      reply.status(422).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: error.flatten(),
          requestId: request.id,
        },
      } satisfies ErrorEnvelope);
      return;
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        reply.status(409).send({
          error: {
            code: "CONFLICT",
            message: "A record with these values already exists",
            details: error.meta,
            requestId: request.id,
          },
        } satisfies ErrorEnvelope);
        return;
      }
      if (error.code === "P2025") {
        reply.status(404).send({
          error: {
            code: "NOT_FOUND",
            message: "Record not found",
            requestId: request.id,
          },
        } satisfies ErrorEnvelope);
        return;
      }
    }

    // Fastify's own errors (validation, rate limit) carry a statusCode.
    const status = typeof error.statusCode === "number" ? error.statusCode : 500;
    if (status < 500) {
      reply.status(status).send({
        error: {
          code: status === 429 ? "RATE_LIMITED" : "BAD_REQUEST",
          message: error.message,
          requestId: request.id,
        },
      } satisfies ErrorEnvelope);
      return;
    }

    request.log.error({ err: error }, "unhandled error");
    reply.status(500).send({
      error: {
        code: "INTERNAL",
        message: "An unexpected error occurred",
        requestId: request.id,
      },
    } satisfies ErrorEnvelope);
  });
});
