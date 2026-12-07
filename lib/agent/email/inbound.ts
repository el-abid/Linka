import { isGraphInterrupt } from "@langchain/langgraph";

import type { Locale } from "@/content/dictionary";
import type { ProviderId } from "@/content/providers";
import type { Source, Ticket } from "@/lib/agent/types";
import { assessPromptInjection } from "@/lib/security/prompt";
import { detectProvider } from "@/lib/agent/general";
import { recordAgentTrace } from "@/lib/agent/traces";
import { classify, getGraph } from "@/lib/agent/graph";
import {
  addTicketMessage,
  attachInboundMessageId,
  findTicketByExternalThread,
  recordTicketEvent,
  setTicketStatus,
  ticketMessageExists,
} from "@/lib/agent/tickets";
import { emailConfig } from "./config";
import { detectEmailLocale, ignoreReason, isValidEmail } from "./normalize";
import { enqueueTicketReply } from "./outbox";
import type { EmailTransport, InboundEmail } from "./types";

type GraphValues = {
  reply?: string;
  sources?: Source[];
  ticket?: Ticket | null;
  intent?: string;
  confidence?: number;
  provider?: ProviderId;
};

export type IngestResult = {
  ticketNumber: string | null;
  created: boolean;
  ignored?: string;
};

function cleanBody(email: InboundEmail): string {
  let body = email.body.replace(/\u0000/g, "").trim();
  if (email.attachments.length > 0) {
    body += `\n\n[Pièce(s) jointe(s) non prises en charge : ${email.attachments
      .slice(0, 5)
      .join(", ")}]`;
  }
  return body.slice(0, 6_000);
}

function trace(input: {
  threadId: string;
  provider: ProviderId;
  query: string;
  intent: string;
  route: string;
  reply: string;
  ticketNumber?: string | null;
  durationMs: number;
  requesterEmail: string;
  injectionRisk: string;
  injectionSignals: string[];
  error?: string;
}) {
  return recordAgentTrace({
    sessionId: `email:${input.threadId}`,
    channel: "email",
    provider: input.provider,
    query: input.query,
    intent: input.intent,
    confidence: null,
    route: input.route,
    reply: input.reply,
    ticketNumber: input.ticketNumber ?? null,
    durationMs: input.durationMs,
    status: input.error ? "error" : "ok",
    metadata: {
      gmailThreadId: input.threadId,
      requesterEmail: input.requesterEmail,
      injectionRisk: input.injectionRisk,
      injectionSignals: input.injectionSignals,
      error: input.error,
    },
  });
}

async function ingestFollowUp(
  email: InboundEmail,
  ticket: Ticket,
  body: string,
  query: string,
  started: number
): Promise<IngestResult> {
  if (ticket.requesterEmail && ticket.requesterEmail !== email.from) {
    return { ticketNumber: ticket.number, created: false, ignored: "sender" };
  }

  await addTicketMessage({
    ticketNumber: ticket.number,
    role: "user",
    body,
    authorEmail: email.from,
    externalId: email.id,
  });

  if (ticket.status === "resolved" || ticket.status === "rejected") {
    await setTicketStatus(ticket.number, "in_progress");
    await recordTicketEvent({
      ticketNumber: ticket.number,
      event: "reopened",
      actorEmail: email.from,
      detail: "Nouveau message email sur un dossier clos",
    });
  }

  await recordTicketEvent({
    ticketNumber: ticket.number,
    event: "email_received",
    actorEmail: email.from,
    detail: email.subject.slice(0, 160),
  });

  const injection = assessPromptInjection(query);
  await trace({
    threadId: email.threadId,
    provider: ticket.provider,
    query,
    intent: "support",
    route: "email_followup",
    reply: "",
    ticketNumber: ticket.number,
    durationMs: Date.now() - started,
    requesterEmail: email.from,
    injectionRisk: injection.risk,
    injectionSignals: injection.signals,
  });

  return { ticketNumber: ticket.number, created: false };
}

export async function ingestEmail(
  email: InboundEmail,
  transport: EmailTransport
): Promise<IngestResult> {
  const config = emailConfig();
  const started = Date.now();

  if (!isValidEmail(email.from)) {
    return { ticketNumber: null, created: false, ignored: "sender" };
  }

  if (await ticketMessageExists(email.id)) {
    return { ticketNumber: null, created: false, ignored: "duplicate" };
  }

  const reason = ignoreReason(email, config.selfAddress);
  if (reason) {
    await transport.markRead(email.id).catch(() => {});
    return { ticketNumber: null, created: false, ignored: reason };
  }

  const body = cleanBody(email);
  const query = `${email.subject}\n\n${body}`.trim();
  const locale = detectEmailLocale(query);
  const provider = detectProvider(query) ?? "tram";
  const ticket = await findTicketByExternalThread("email", email.threadId);

  if (ticket) {
    const result = await ingestFollowUp(email, ticket, body, query, started);
    if (!result.ignored) {
      await transport.markRead(email.id).catch(() => {});
    }
    return result;
  }

  const classification = classify(query);
  if (classification.intent !== "complaint") {
    const gateInjection = assessPromptInjection(query);
    await transport.markRead(email.id).catch(() => {});
    await trace({
      threadId: email.threadId,
      provider,
      query,
      intent: classification.intent,
      route: "email_ignored",
      reply: "",
      durationMs: Date.now() - started,
      requesterEmail: email.from,
      injectionRisk: gateInjection.risk,
      injectionSignals: gateInjection.signals,
    });
    return { ticketNumber: null, created: false, ignored: "not_complaint" };
  }

  const threadId = `email:${email.threadId}`;
  const graph = await getGraph();
  const graphConfig = { configurable: { thread_id: threadId } };
  const injection = assessPromptInjection(query);

  let values: GraphValues;
  try {
    values = (await graph.invoke(
      {
        query,
        locale,
        provider,
        sessionId: threadId,
        userId: null,
        intentHint: "complaint",
        channel: "email",
        requesterEmail: email.from,
        externalThreadId: email.threadId,
      },
      graphConfig
    )) as GraphValues;
  } catch (error) {
    if (!isGraphInterrupt(error)) throw error;
    const state = (await graph.getState(graphConfig)) as {
      values: GraphValues;
    };
    values = state.values;
  }

  const created = values.ticket ?? null;
  if (!created) {
    await transport.markRead(email.id).catch(() => {});
    await trace({
      threadId: email.threadId,
      provider,
      query,
      intent: values.intent ?? "unknown",
      route: "email_intake",
      reply: values.reply ?? "",
      durationMs: Date.now() - started,
      requesterEmail: email.from,
      injectionRisk: injection.risk,
      injectionSignals: injection.signals,
    });
    return { ticketNumber: null, created: false, ignored: "no_ticket" };
  }

  await attachInboundMessageId(created.number, email.id);
  await recordTicketEvent({
    ticketNumber: created.number,
    event: "email_received",
    actorEmail: email.from,
    detail: email.subject.slice(0, 160),
  });

  if (injection.risk === "high") {
    await recordTicketEvent({
      ticketNumber: created.number,
      event: "security_review",
      actorEmail: "système",
      detail: `Injection potentielle : ${injection.signals.join(", ")}`,
    });
  }

  if (config.autoAck && values.reply) {
    await enqueueTicketReply(created, values.reply);
  }

  await transport.markRead(email.id).catch(() => {});

  await trace({
    threadId: email.threadId,
    provider,
    query,
    intent: "complaint",
    route: "email_complaint",
    reply: values.reply ?? "",
    ticketNumber: created.number,
    durationMs: Date.now() - started,
    requesterEmail: email.from,
    injectionRisk: injection.risk,
    injectionSignals: injection.signals,
  });

  return { ticketNumber: created.number, created: true };
}

export async function runInboundSync(transport: EmailTransport): Promise<{
  imported: number;
  skipped: number;
  tickets: number;
  ticketNumbers: string[];
  ignored: { id: string; reason: string }[];
  errors: string[];
}> {
  const config = emailConfig();
  const messages = await transport.listUnread(config.batchSize);
  let imported = 0;
  let skipped = 0;
  let tickets = 0;
  const ticketNumbers: string[] = [];
  const ignored: { id: string; reason: string }[] = [];
  const errors: string[] = [];

  for (const email of messages) {
    try {
      const result = await ingestEmail(email, transport);
      if (result.ignored) {
        skipped += 1;
        ignored.push({ id: email.id, reason: result.ignored });
        continue;
      }
      imported += 1;
      if (result.ticketNumber) {
        ticketNumbers.push(result.ticketNumber);
        if (result.created) tickets += 1;
      }
    } catch (error) {
      errors.push(
        `${email.id}: ${error instanceof Error ? error.message : "ingest_failed"}`
      );
    }
  }

  return { imported, skipped, tickets, ticketNumbers, ignored, errors };
}
