import type { NextRequest } from "next/server";

import { isLocale, type Locale } from "@/content/dictionary";
import { getProvider, isProviderId } from "@/content/providers";
import { AGENT_CARDS, providerReply } from "@/lib/agent/general";
import { Activity, observe } from "@/lib/agent/activity";
import { readJourneyContext } from "@/lib/mobility/conversation-types";
import { LLM_MODEL, llmEnabled } from "@/lib/agent/llm";
import { recordAgentTrace } from "@/lib/agent/traces";
import { createUsageTotals, runWithUsage } from "@/lib/agent/telemetry";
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

type Context = { params: Promise<{ provider: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  const { provider } = await params;
  if (!isProviderId(provider)) {
    return Response.json({ error: "not-found" }, { status: 404 });
  }

  const config = getProvider(provider)!;
  return Response.json({
    protocol: "a2a-subset",
    id: provider,
    name: AGENT_CARDS[provider].name,
    operator: AGENT_CARDS[provider].operator,
    mode: config.mode.fr,
    capabilities: AGENT_CARDS[provider].capabilities,
    endpoint: `/api/agents/${provider}`,
    languages: ["fr", "ar", "en"],
  });
}

export async function POST(request: NextRequest, { params }: Context) {
  const { provider } = await params;
  if (!isProviderId(provider)) {
    return Response.json({ error: "not-found" }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const message = typeof body?.message === "string" ? body.message.trim() : "";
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

  const locale: Locale =
    typeof body?.locale === "string" && isLocale(body.locale)
      ? body.locale
      : "fr";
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
      : `a2a-${provider}`;

  const user = await getCurrentUser();
  const ip = clientIp(request);
  const limited = await checkRateLimits([
    { key: bucketKey(`a2a:${provider}:ip`, ip), limit: 30, windowSeconds: 300 },
    {
      key: bucketKey(`a2a:${provider}:day:ip`, ip),
      limit: 200,
      windowSeconds: 86_400,
    },
  ]);

  if (limited) return rateLimitResponse(limited);

  const started = Date.now();
  const usage = createUsageTotals();
  const activity = new Activity("chat");
  const result = await activity
    .run(() =>
      runWithUsage(usage, () =>
        observe("step", "agent_http_request", () =>
          providerReply(
            provider,
            message,
            locale,
            user?.id ?? null,
            sessionId,
            null,
            readJourneyContext(body?.journeyContext)
          )
        )
      )
    )
    .catch(() => null);
  if (!result) {
    await activity.finish("failed");
    return Response.json(
      { error: "agent_error" },
      { status: 503, headers: { "X-Correlation-Id": activity.id } }
    );
  }

  await recordAgentTrace({
    sessionId,
    channel: "a2a",
    provider,
    query: result.mobility ? "" : message,
    intent: result.intent ?? "unknown",
    confidence: result.confidence ?? null,
    route: result.intent ?? "unknown",
    reply: result.mobility ? "" : result.reply,
    sources: result.sources,
    ticketNumber: result.ticket?.number ?? null,
    durationMs: Date.now() - started,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    llmCalls: usage.calls,
    status: result.requiresSignIn ? "signin" : result.hitl ? "hitl" : "ok",
    model: llmEnabled() ? LLM_MODEL : null,
    metadata: {
      locale,
      protocol: "a2a-subset",
      correlationId: activity.id,
      injectionRisk: injection.risk,
      injectionSignals: injection.signals,
    },
  });

  await activity.finish(
    result.hitl || result.ticket?.status === "pending" ? "waiting" : "completed"
  );
  return Response.json(
    {
      provider,
      ...result,
    },
    { headers: { "X-Correlation-Id": activity.id } }
  );
}
