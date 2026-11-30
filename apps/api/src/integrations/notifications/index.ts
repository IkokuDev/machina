import Twilio from "twilio";
import { env } from "../../env.js";

export type OutboundChannel = "SMS" | "WHATSAPP" | "EMAIL";

export interface SendMessageInput {
  channel: OutboundChannel;
  to: string;
  body: string;
  subject?: string;
}

export interface SendMessageResult {
  status: "SENT" | "FAILED";
  providerRef?: string;
  error?: string;
}

export interface NotificationProvider {
  readonly name: string;
  send(input: SendMessageInput): Promise<SendMessageResult>;
}

/** Dev default: log to the console and pretend it was delivered. */
class ConsoleNotificationProvider implements NotificationProvider {
  readonly name = "console";

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    // eslint-disable-next-line no-console
    console.log(`[notify:${input.channel}] -> ${input.to}: ${input.body}`);
    return { status: "SENT", providerRef: `console_${Date.now()}` };
  }
}

/** Live Twilio adapter covering WhatsApp and SMS. */
class TwilioNotificationProvider implements NotificationProvider {
  readonly name = "twilio";
  private readonly client: ReturnType<typeof Twilio>;

  constructor(accountSid: string, authToken: string) {
    this.client = Twilio(accountSid, authToken);
  }

  async send(input: SendMessageInput): Promise<SendMessageResult> {
    const isWhatsApp = input.channel === "WHATSAPP";
    const from = isWhatsApp ? env.TWILIO_WHATSAPP_FROM : env.TWILIO_SMS_FROM;

    if (!from) {
      return { status: "FAILED", error: `No Twilio sender configured for ${input.channel}` };
    }

    try {
      const message = await this.client.messages.create({
        from,
        to: isWhatsApp ? `whatsapp:${input.to.replace("whatsapp:", "")}` : input.to,
        body: input.body,
      });
      return { status: "SENT", providerRef: message.sid };
    } catch (err) {
      return { status: "FAILED", error: err instanceof Error ? err.message : String(err) };
    }
  }
}

let provider: NotificationProvider | null = null;

export function getNotificationProvider(): NotificationProvider {
  if (provider) return provider;

  if (env.NOTIFICATIONS_PROVIDER === "twilio") {
    if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN) {
      // eslint-disable-next-line no-console
      console.warn("[notify] Twilio selected but credentials missing — falling back to console");
      provider = new ConsoleNotificationProvider();
    } else {
      provider = new TwilioNotificationProvider(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN);
    }
  } else {
    provider = new ConsoleNotificationProvider();
  }
  return provider;
}
