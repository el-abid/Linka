import { randomUUID } from "node:crypto";
import { isGraphInterrupt } from "@langchain/langgraph";
import type { NextRequest } from "next/server";

import { isLocale, type Locale } from "@/content/dictionary";
import { isProviderId } from "@/content/providers";
import { getCurrentUser, isAdmin } from "@/lib/auth/session";
import { agentTexts, getGraph } from "@/lib/agent/graph";
import { LLM_MODEL, llmEnabled } from "@/lib/agent/llm";
import { addTicketMessage, getTicket } from "@/lib/agent/tickets";
import { recordAgentTrace } from "@/lib/agent/traces";
import {
  createUsageTotals,
  runWithUsage,
} from "@/lib/agent/telemetry";
import type { Ticket } from "@/lib/agent/types";
import {
  MAX_MESSAGE_LENGTH,
  isValidSessionId,
  isValidTicketNumber,
} from "@/lib/security/input";
import {
  bucketKey,
  checkRateLimits,
  clientIp,
  rateLimitResponse,
} from "@/lib/security/rate-limit";
import { assessPromptInjection } from "@/lib/security/prompt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type GraphValues = {
  reply?: string;
  sources?: { id: string; title: string; source: string }[];
  ticket?: Ticket | null;
  intent?: string;
  confidence?: number;
  theme?: string;
  priority?: string;
  sentiment?: string;
  requiresSignIn?: boolean;
};

function traceRoute(intent?: string): string {
  if (intent === "complaint") return "complaint";
  if (intent === "support") return "support";
  if (intent === "conversation") return "conversation";
  if (intent === "info" || intent === "unknown" || !intent) return "knowledge";
  return intent;
}

const encoder = new TextEncoder();

function sse(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function chunkText(text: string): string[] {
  const parts = text.split(/(\s+)/).filter(Boolean);
  const chunks: string[] = [];
  let current = "";

  for (const part of parts) {
    current += part;
    if (current.length >= 28) {
      chunks.push(current);
      current = "";
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);

  const message = typeof body?.message === "string" ? body.message.trim() : "";
  const rawSession = body?.sessionId;
  if (
    rawSession !== undefined &&
    (typeof rawSession !== "string" || !isValidSessionId(rawSession.trim()))
  ) {
    return Response.json({ error: "invalid_session" }, { status: 400 });
  }
  const sessionId =
    typeof rawSession === "string" && rawSession.trim().length > 0
      ? rawSession.trim()
      : "anonymous";

  const locale: Locale =
    typeof body?.locale === "string" && isLocale(body.locale)
      ? body.locale
      : "fr";

  const provider =
    typeof body?.provider === "string" && isProviderId(body.provider)
      ? body.provider
      : "tram";

  const intentHint =
    body?.intentHint === "complaint" ? ("complaint" as const) : null;
  const requestedTicket =
    typeof body?.ticketNumber === "string" ? body.ticketNumber : null;

  if (!message) {
    return Response.json({ error: "message_required" }, { status: 400 });
  }

  if (message.length > MAX_MESSAGE_LENGTH) {
    return Response.json({ error: "message_too_long" }, { status: 400 });
  }

  if (requestedTicket && !isValidTicketNumber(requestedTicket)) {
    return Response.json({ error: "invalid_ticket" }, { status: 400 });
  }

  const injection = assessPromptInjection(message);
  if (injection.risk === "high") {
    console.warn(
      `[security] prompt injection suspected: ${injection.signals.join(",")}`
    );
  }

  const currentUser = await getCurrentUser();
  const ip = clientIp(request);
  const limited = await checkRateLimits([
    { key: bucketKey("chat:ip", ip), limit: 30, windowSeconds: 300 },
    { key: bucketKey("chat:day:ip", ip), limit: 200, windowSeconds: 86_400 },
    ...(currentUser
      ? [
          {
            key: bucketKey("chat:user", String(currentUser.id)),
            limit: 60,
            windowSeconds: 300,
          },
        ]
      : []),
  ]);

  if (limited) return rateLimitResponse(limited);

  let activeTicket: Ticket | null = null;
  if (requestedTicket) {
    const candidate = await getTicket(requestedTicket);
    const allowed =
      candidate &&
      (isAdmin(currentUser) ||
        (currentUser && candidate.userId === currentUser.id) ||
        candidate.threadId.startsWith(`${sessionId}:`));

    if (
      allowed &&
      candidate &&
      (candidate.status === "pending" || candidate.status === "in_progress")
    ) {
      activeTicket = candidate;
      await addTicketMessage({
        ticketNumber: candidate.number,
        role: "user",
        body: message,
        authorEmail: currentUser?.email ?? "usager",
      });
    }
  }

  const closureIntent =
    /(^non\b|non.*(c'est bon|merci)|c'est bon|résolu|réglé|no thanks|all good)/i.test(
      message
    );

  const directReply =
    activeTicket && activeTicket.status === "in_progress"
      ? closureIntent
        ? "Merci. L'agent va clôturer le dossier."
        : "Message transmis à l'agent. Il vous répondra ici."
      : activeTicket && activeTicket.status === "pending"
        ? "Votre message a été ajouté au dossier. Un agent vous répondra ici."
        : null;

  // Un thread par message : un dossier en attente de validation ne bloque plus la conversation.
  const threadId = `${sessionId}:${randomUUID()}`;
  const config = { configurable: { thread_id: threadId } };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const started = Date.now();
      const usage = createUsageTotals();

      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(sse(event, data));
        } catch {
          closed = true;
        }
      };

      try {
        send("meta", { sessionId, locale, provider });

        if (directReply) {
          await recordAgentTrace({
            sessionId,
            channel: "chat",
            provider,
            query: message,
            intent: "support",
            confidence: 1,
            theme: activeTicket?.theme ?? null,
            priority: activeTicket?.priority ?? null,
            sentiment: activeTicket?.sentiment ?? null,
            route: "ticket_conversation",
            reply: directReply,
            ticketNumber: activeTicket?.number ?? null,
            durationMs: Date.now() - started,
            status: "ok",
            metadata: {
              locale,
              intentHint,
              mode: "ticket",
              injectionRisk: injection.risk,
              injectionSignals: injection.signals,
            },
          });

          for (const chunk of chunkText(directReply)) {
            send("token", { text: chunk });
            await sleep(22);
          }
          if (activeTicket) {
            send("ticket", { ticket: activeTicket });
          }
          send("done", { intent: "support" });
          return;
        }

        const graph = await getGraph();
        let values: GraphValues;
        let interrupted = false;

        values = await runWithUsage(usage, async () => {
          try {
            return (await graph.invoke(
              {
                query: message,
                locale,
                provider,
                sessionId: threadId,
                userId: currentUser?.id ?? null,
                intentHint,
              },
              config
            )) as GraphValues;
          } catch (error) {
            if (!isGraphInterrupt(error)) throw error;
            interrupted = true;
            const interruptedState = (await graph.getState(config)) as {
              values: GraphValues;
            };
            return interruptedState.values;
          }
        });

        if (interrupted) {
          send("hitl", { ticket: values.ticket ?? null });
        }

        const reply = values.reply ?? agentTexts.fallback[locale];

        await recordAgentTrace({
          sessionId,
          channel: "chat",
          provider,
          query: message,
          intent: values.intent ?? "unknown",
          confidence: values.confidence ?? null,
          theme: values.theme ?? null,
          priority: values.priority ?? null,
          sentiment: values.sentiment ?? null,
          route: traceRoute(values.intent),
          reply,
          sources: values.sources ?? [],
          ticketNumber: values.ticket?.number ?? null,
          durationMs: Date.now() - started,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          llmCalls: usage.calls,
          status: interrupted
            ? "hitl"
            : values.requiresSignIn
              ? "signin"
              : "ok",
          model: llmEnabled() ? LLM_MODEL : null,
          metadata: {
            locale,
            intentHint,
            mode: "graph",
            injectionRisk: injection.risk,
            injectionSignals: injection.signals,
          },
        });

        for (const chunk of chunkText(reply)) {
          send("token", { text: chunk });
          await sleep(22);
        }

        if (values.sources?.length) {
          send("sources", { sources: values.sources });
        }

        if (values.requiresSignIn) {
          send("signin", {
            url: `/login?next=${encodeURIComponent(`/${locale}/${provider}`)}`,
          });
        }

        if (values.ticket) {
          send("ticket", { ticket: values.ticket });
        }

        send("done", { intent: values.intent ?? "unknown" });
      } catch (error) {
        console.error("[chat] agent error", error);
        await recordAgentTrace({
          sessionId,
          channel: "chat",
          provider,
          query: message,
          intent: "unknown",
          route: "error",
          reply: "",
          durationMs: Date.now() - started,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          llmCalls: usage.calls,
          status: "error",
          metadata: {
            locale,
            error: error instanceof Error ? error.message : "agent_error",
            injectionRisk: injection.risk,
            injectionSignals: injection.signals,
          },
        });
        send("error", { message: "agent_error" });
      } finally {
        if (!closed) {
          try {
            controller.close();
          } catch {
            // le client a déjà fermé le flux
          }
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
