import type { FastifyInstance } from "fastify";
import type { NotificationChannel } from "@abuja/db";
import { getNotificationProvider, type OutboundChannel } from "../integrations/notifications/index.js";

export interface DispatchInput {
  channel: OutboundChannel;
  to: string;
  body: string;
  subject?: string;
  templateKey?: string;
  relatedType?: string;
  relatedId?: string;
}

/**
 * Persist an outbound message, attempt delivery, and record the outcome.
 * The persisted Notification row is the audit trail for every ping (brief §7).
 */
export async function dispatchNotification(app: FastifyInstance, input: DispatchInput) {
  const notification = await app.prisma.notification.create({
    data: {
      channel: input.channel as NotificationChannel,
      templateKey: input.templateKey,
      toAddress: input.to,
      subject: input.subject,
      body: input.body,
      status: "QUEUED",
      relatedType: input.relatedType,
      relatedId: input.relatedId,
    },
  });

  const result = await getNotificationProvider().send({
    channel: input.channel,
    to: input.to,
    body: input.body,
    subject: input.subject,
  });

  await app.prisma.notification.update({
    where: { id: notification.id },
    data:
      result.status === "SENT"
        ? { status: "SENT", sentAt: new Date(), payloadJson: { providerRef: result.providerRef } }
        : { status: "FAILED", failureReason: result.error },
  });

  return { id: notification.id, status: result.status, providerRef: result.providerRef };
}

/** Very small {{token}} templating helper for message bodies. */
export function renderTemplate(body: string, vars: Record<string, string | number>): string {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : "",
  );
}
