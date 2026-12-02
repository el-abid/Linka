import type { NextRequest } from "next/server";

import { isLocale, type Locale } from "@/content/dictionary";
import { generalReply } from "@/lib/agent/general";
import { Activity, observe } from "@/lib/agent/activity";
import { readJourneyContext } from "@/lib/mobility/conversation-types";
import { LLM_MODEL, llmEnabled } from "@/lib/agent/llm";
import { recordAgentTrace } from "@/lib/agent/traces";
import { createUsageTotals, runWithUsage } from "@/lib/agent/telemetry";
import { readCurrentPath } from "@/lib/agent/site-guide";
import { getCurrentUser } from "@/lib/auth/session";
import { MAX_MESSAGE_LENGTH, isValidSessionId } from "@/lib/security/input";
import {
  bucketKey,
  checkRateLimits,
  clientIp,
  rateLimitResponse,
} from "@/lib/security/rate-limit";
import { assessPromptInjection } from "@/lib/security/prompt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  const intentHint =
    body?.intentHint === "complaint" ? ("complaint" as const) : null;

  if (!message) {
    return Response.json({ error: "message_required" }, { status: 400 });
  }

  if (message.length > MAX_MESSAGE_LENGTH) {
    return Response.json({ error: "message_too_long" }, { status: 400 });
  }

  const injection = assessPromptInjection(message);
  if (injection.risk === "high") {
    console.warn(
      `[security] prompt injection suspected: ${injection.signals.join(",")}`
    );
  }

  const user = await getCurrentUser();
  const ip = clientIp(request);
  const limited = await checkRateLimits([
    { key: bucketKey("general:ip", ip), limit: 20, windowSeconds: 300 },
    {
      key: bucketKey("general:day:ip", ip),
      limit: 120,
      windowSeconds: 86_400,
    },
    ...(user
      ? [
          {
            key: bucketKey("general:user", String(user.id)),
            limit: 40,
            windowSeconds: 300,
          },
        ]
      : []),
  ]);

  if (limited) return rateLimitResponse(limited);

  const started = Date.now();
  const activity = new Activity("chat");
  const usage = createUsageTotals();
  const result = await activity.run(() =>
    runWithUsage(usage, () =>
      generalReply({
        message,
        locale,
        userId: user?.id ?? null,
        sessionId,
        intentHint,
        journeyContext: readJourneyContext(body?.journeyContext),
        currentPath: readCurrentPath(body?.currentPath),
      }).catch(() => {
        console.error("[chat:general] agent error", activity.id);
        return null;
      })
    )
  );

  await recordAgentTrace({
    sessionId,
    channel: "general",
    provider: result?.provider ?? "general",
    query: result?.mobility ? "" : message,
    intent: result?.intent ?? "error",
    confidence: result?.confidence ?? null,
    route: result?.route ? "intermodal" : (result?.intent ?? "error"),
    reply: result?.mobility ? "" : (result?.reply ?? ""),
    sources: result?.sources ?? [],
    ticketNumber: result?.ticket?.number ?? null,
    durationMs: Date.now() - started,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    llmCalls: usage.calls,
    status: result
      ? result.requiresSignIn
        ? "signin"
        : result.hitl
          ? "hitl"
          : "ok"
      : "error",
    model: llmEnabled() ? LLM_MODEL : null,
    metadata: {
      correlationId: activity.id,
      locale,
      intentHint,
      injectionRisk: injection.risk,
      injectionSignals: injection.signals,
    },
  });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(sse(event, data));
        } catch {
          // flux fermé
        }
      };

      try {
        send("meta", {
          sessionId,
          locale,
          provider: "general",
          correlationId: activity.id,
        });

        if (!result) {
          send("error", { message: "agent_error" });
          return;
        }

        await activity.run(() =>
          observe("step", "stream_response", async () => {
            for (const chunk of chunkText(result.reply)) {
              send("token", { text: chunk });
              await sleep(18);
            }
          })
        );

        if (result.sources.length > 0) {
          send("sources", { sources: result.sources });
        }

        if (result.link) {
          send("link", result.link);
        }

        if (result.route) {
          send("route", { route: result.route });
        }
        if (result.mobility) send("mobility", result.mobility);

        if (result.requiresSignIn) {
          send("signin", {
            url: `/login?next=${encodeURIComponent(`/${locale}/account`)}`,
          });
        }

        if (result.ticket) {
          send("ticket", { ticket: result.ticket });
        }

        send("done", { intent: "general" });
      } finally {
        await activity.finish(
          result
            ? result.hitl || result.ticket?.status === "pending"
              ? "waiting"
              : "completed"
            : "failed"
        );
        try {
          controller.close();
        } catch {
          // déjà fermé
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
