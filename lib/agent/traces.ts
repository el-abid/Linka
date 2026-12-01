import { ensureDb, pool } from "@/lib/db";
import type { Source } from "./types";

export type TraceStatus = "ok" | "hitl" | "signin" | "error";

export type AgentTrace = {
  id: number;
  createdAt: string;
  sessionId: string;
  channel: string;
  provider: string;
  query: string;
  intent: string;
  confidence: number | null;
  theme: string | null;
  priority: string | null;
  sentiment: string | null;
  route: string;
  reply: string;
  sources: Source[];
  ticketNumber: string | null;
  durationMs: number | null;
  promptTokens: number;
  completionTokens: number;
  llmCalls: number;
  status: TraceStatus;
  model: string | null;
  metadata: Record<string, unknown>;
};

export type TraceSummary = {
  total24h: number;
  hitl24h: number;
  signin24h: number;
  errors24h: number;
  avgConfidence24h: number | null;
};

type TraceRow = {
  id: number;
  created_at: Date;
  session_id: string;
  channel: string;
  provider: string;
  query: string;
  intent: string;
  confidence: number | null;
  theme: string | null;
  priority: string | null;
  sentiment: string | null;
  route: string;
  reply: string;
  sources: Source[];
  ticket_number: string | null;
  duration_ms: number | null;
  prompt_tokens: number;
  completion_tokens: number;
  llm_calls: number;
  status: TraceStatus;
  model: string | null;
  metadata: Record<string, unknown>;
};

function mapRow(row: TraceRow): AgentTrace {
  return {
    id: row.id,
    createdAt: row.created_at.toISOString(),
    sessionId: row.session_id,
    channel: row.channel,
    provider: row.provider,
    query: row.query,
    intent: row.intent,
    confidence: row.confidence,
    theme: row.theme,
    priority: row.priority,
    sentiment: row.sentiment,
    route: row.route,
    reply: row.reply,
    sources: Array.isArray(row.sources) ? row.sources : [],
    ticketNumber: row.ticket_number,
    durationMs: row.duration_ms,
    promptTokens: row.prompt_tokens ?? 0,
    completionTokens: row.completion_tokens ?? 0,
    llmCalls: row.llm_calls ?? 0,
    status: row.status,
    model: row.model,
    metadata:
      row.metadata && typeof row.metadata === "object" ? row.metadata : {},
  };
}

export async function recordAgentTrace(input: {
  sessionId: string;
  channel: string;
  provider: string;
  query: string;
  intent: string;
  confidence?: number | null;
  theme?: string | null;
  priority?: string | null;
  sentiment?: string | null;
  route: string;
  reply: string;
  sources?: Source[];
  ticketNumber?: string | null;
  durationMs?: number | null;
  promptTokens?: number;
  completionTokens?: number;
  llmCalls?: number;
  status: TraceStatus;
  model?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await ensureDb();
    await pool.query(
      `INSERT INTO agent_traces
         (session_id, channel, provider, query, intent, confidence, theme,
          priority, sentiment, route, reply, sources, ticket_number,
          duration_ms, prompt_tokens, completion_tokens, llm_calls, status,
          model, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb,
         $13, $14, $15, $16, $17, $18, $19, $20::jsonb)`,
      [
        input.sessionId,
        input.channel,
        input.provider,
        input.query,
        input.intent,
        input.confidence ?? null,
        input.theme ?? null,
        input.priority ?? null,
        input.sentiment ?? null,
        input.route,
        input.reply,
        JSON.stringify(input.sources ?? []),
        input.ticketNumber ?? null,
        input.durationMs ?? null,
        input.promptTokens ?? 0,
        input.completionTokens ?? 0,
        input.llmCalls ?? 0,
        input.status,
        input.model ?? null,
        JSON.stringify(input.metadata ?? {}),
      ]
    );
  } catch (error) {
    console.warn(
      `[traces] écriture ignorée: ${
        error instanceof Error ? error.message : "erreur"
      }`
    );
  }
}

export async function listAgentTraces(
  options: {
    limit?: number;
    provider?: string | null;
    intent?: string | null;
    status?: string | null;
  } = {}
): Promise<AgentTrace[]> {
  await ensureDb();

  const limit = Math.min(200, Math.max(1, options.limit ?? 80));
  const { rows } = await pool.query<TraceRow>(
    `SELECT *
     FROM agent_traces
     WHERE ($1::text IS NULL OR provider = $1)
       AND ($2::text IS NULL OR intent = $2)
       AND ($3::text IS NULL OR status = $3)
     ORDER BY created_at DESC
     LIMIT $4`,
    [
      options.provider ?? null,
      options.intent ?? null,
      options.status ?? null,
      limit,
    ]
  );

  return rows.map(mapRow);
}

export async function getTraceSummary(): Promise<TraceSummary> {
  await ensureDb();

  const { rows } = await pool.query<{
    total: number;
    hitl: number;
    signin: number;
    errors: number;
    avg_confidence: number | null;
  }>(
    `SELECT
       count(*)::int AS total,
       count(*) FILTER (WHERE status = 'hitl')::int AS hitl,
       count(*) FILTER (WHERE status = 'signin')::int AS signin,
       count(*) FILTER (WHERE status = 'error')::int AS errors,
       avg(confidence) AS avg_confidence
     FROM agent_traces
     WHERE created_at > now() - interval '24 hours'`
  );

  const row = rows[0];
  return {
    total24h: row?.total ?? 0,
    hitl24h: row?.hitl ?? 0,
    signin24h: row?.signin ?? 0,
    errors24h: row?.errors ?? 0,
    avgConfidence24h:
      row?.avg_confidence === null || row?.avg_confidence === undefined
        ? null
        : Number(row.avg_confidence),
  };
}
