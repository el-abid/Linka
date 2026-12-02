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
import { createUsageTotals, runWithUsage } from "@/lib/agent/telemetry";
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
import { Activity, observe } from "@/lib/agent/activity";
import { mobilityAction } from "@/lib/agent/mobility-assistant";
import { readCurrentPath, siteHelp } from "@/lib/agent/site-guide";
import {
  readJourneyContext,
  type ConversationalJourney,
  type JourneyContext,
} from "@/lib/mobility/conversation-types";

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
  mobility?: string | null;
  journeyContext?: JourneyContext;
  itinerary?: ConversationalJourney | null;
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

  if (!message || message.length > 4_000) {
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
  const journeyContext = readJourneyContext(body?.journeyContext);
  const mobility =
    provider === "tram" ? mobilityAction(message, journeyContext) : undefined;
  const site = mobility
    ? null
    : siteHelp(message, locale, readCurrentPath(body?.currentPath));
  const activity = new Activity("chat");

  let activeTicket: Ticket | null = null;
  if (requestedTicket && (intentHint || !mobility)) {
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
      let outcome: "completed" | "waiting" | "failed" = "completed";

      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(sse(event, data));
        } catch {
          closed = true;
        }
      };
      const sendReply = (reply: string) =>
        activity.run(() =>
          observe(
            "step",
            "stream_response",
            async () => {
              for (const chunk of chunkText(reply)) {
                if (closed) return false;
                send("token", { text: chunk });
                await sleep(22);
              }
              return !closed;
            },
            { summarise: (sent) => ({ outcome: sent ? "ok" : "unavailable" }) }
          )
        );

      try {
        send("meta", {
          sessionId,
          locale,
          provider,
          correlationId: activity.id,
        });

        if (site) {
          await recordAgentTrace({
            sessionId,
            channel: "chat",
            provider,
            query: message,
            intent: "site_help",
            confidence: 1,
            route: "site_help",
            reply: site.reply,
            sources: [site.source],
            durationMs: Date.now() - started,
            status: "ok",
            metadata: {
              locale,
              correlationId: activity.id,
              pageId: site.pageId,
              injectionRisk: injection.risk,
              injectionSignals: injection.signals,
            },
          });
          await sendReply(site.reply);
          send("sources", { sources: [site.source] });
          if (site.link) send("link", site.link);
          send("done", { intent: "site_help" });
          return;
        }

        if (directReply && activeTicket) {
          const number = activeTicket.number;
          await activity.run(() =>
            observe("tool", "add_ticket_message", () =>
              addTicketMessage({
                ticketNumber: number,
                role: "user",
                body: message,
                authorEmail: currentUser?.email ?? "usager",
              })
            )
          );
          await recordAgentTrace({
            sessionId,
            channel: "chat",
            provider,
            query: message,
            intent: "support",
            confidence: 1,
            theme: activeTicket.theme,
            priority: activeTicket.priority,
            sentiment: activeTicket.sentiment,
            route: "ticket_conversation",
            reply: directReply,
            ticketNumber: number,
            durationMs: Date.now() - started,
            status: "ok",
            metadata: {
              locale,
              intentHint,
              correlationId: activity.id,
              injectionRisk: injection.risk,
              injectionSignals: injection.signals,
            },
          });
          await sendReply(directReply);
          send("ticket", { ticket: activeTicket });
          send("done", { intent: "support" });
          return;
        }

        const graph = await getGraph();
        let values: GraphValues;
        let interrupted = false;

        values = await activity.run(() =>
          runWithUsage(usage, async () => {
            try {
              return (await graph.invoke(
                {
                  query: message,
                  locale,
                  provider,
                  sessionId: threadId,
                  userId: currentUser?.id ?? null,
                  intentHint,
                  journeyContext,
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
          })
        );

        const waitingForReview =
          interrupted ||
          (values.intent === "complaint" &&
            values.ticket?.status === "pending");
        if (waitingForReview) {
          outcome = "waiting";
          send("hitl", { ticket: values.ticket ?? null });
        }

        const reply = values.reply ?? agentTexts.fallback[locale];

        await recordAgentTrace({
          sessionId,
          channel: "chat",
          provider,
          query: values.mobility ? "" : message,
          intent: values.intent ?? "unknown",
          confidence: values.confidence ?? null,
          theme: values.theme ?? null,
          priority: values.priority ?? null,
          sentiment: values.sentiment ?? null,
          route: values.mobility
            ? `mobility_${values.mobility}`
            : traceRoute(values.intent),
          reply: values.mobility ? "" : reply,
          sources: values.sources ?? [],
          ticketNumber: values.ticket?.number ?? null,
          durationMs: Date.now() - started,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          llmCalls: usage.calls,
          status: waitingForReview
            ? "hitl"
            : values.requiresSignIn
              ? "signin"
              : "ok",
          model: llmEnabled() ? LLM_MODEL : null,
          metadata: {
            locale,
            intentHint,
            correlationId: activity.id,
            mode: "graph",
            injectionRisk: injection.risk,
            injectionSignals: injection.signals,
          },
        });

        await sendReply(reply);

        if (values.sources?.length) {
          send("sources", { sources: values.sources });
        }
        if (values.mobility && values.journeyContext) {
          send("mobility", {
            context: values.journeyContext,
            itinerary: values.itinerary,
          });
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
      } catch {
        outcome = "failed";
        console.error("[chat] agent error", activity.id);
        await recordAgentTrace({
          sessionId,
          channel: "chat",
          provider,
          query: "",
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
            correlationId: activity.id,
            error: "agent_error",
            injectionRisk: injection.risk,
            injectionSignals: injection.signals,
          },
        });
        send("error", { message: "agent_error" });
      } finally {
        await activity.finish(closed ? "failed" : outcome);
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
      "X-Correlation-Id": activity.id,
    },
  });
}
