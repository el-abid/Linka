import type { Ticket } from "@/lib/agent/types";
import { createComposioTransport } from "./composio";
import { emailConfigured } from "./config";
import {
  enqueueTicketReply,
  sendPendingEmails,
  type EmailStatus,
} from "./outbox";

const IDLE: EmailStatus = {
  queued: 0,
  sent: 0,
  failed: 0,
  configured: false,
  errors: [],
};

export async function deliverTicketEmail(
  ticket: Ticket,
  body: string
): Promise<EmailStatus> {
  if (ticket.channel !== "email") return IDLE;

  const queued = await enqueueTicketReply(ticket, body);
  if (!queued) {
    return {
      ...IDLE,
      configured: emailConfigured(),
      errors: ["email_not_queued"],
    };
  }

  if (!emailConfigured()) {
    return { ...IDLE, queued: 1 };
  }

  let transport;
  try {
    transport = await createComposioTransport();
    return await sendPendingEmails(transport, 5);
  } catch (error) {
    return {
      ...IDLE,
      queued: 1,
      configured: true,
      errors: [
        error instanceof Error ? error.message : "email_delivery_failed",
      ],
    };
  } finally {
    if (transport?.close) await transport.close().catch(() => {});
  }
}
