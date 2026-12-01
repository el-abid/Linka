import { ensureDb, pool } from "@/lib/db";
import { LLM_MODEL } from "./llm";
import { listAgentTraces, type AgentTrace } from "./traces";

export const MONITORING_PRICING = {
  inputPer1M: Number(process.env.MONITOR_INPUT_PRICE_PER_1M ?? 0.2),
  outputPer1M: Number(process.env.MONITOR_OUTPUT_PRICE_PER_1M ?? 0.6),
  currency: "USD",
  model: LLM_MODEL,
};

export function estimateCost(
  promptTokens: number,
  completionTokens: number
): number {
  return (
    (promptTokens / 1_000_000) * MONITORING_PRICING.inputPer1M +
    (completionTokens / 1_000_000) * MONITORING_PRICING.outputPer1M
  );
}

export type MonitoringKpis = {
  runs: number;
  ok: number;
  errors: number;
  hitl: number;
  signin: number;
  successRate: number;
  errorRate: number;
  hitlRate: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  promptTokens: number;
  completionTokens: number;
  llmCalls: number;
  costUsd: number;
  avgCostUsd: number;
};

export type MonitoringGroup = {
  key: string;
  runs: number;
  errors: number;
  hitl: number;
  avgLatencyMs: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  avgConfidence: number | null;
};

export type MonitoringHour = {
  hour: string;
  runs: number;
  errors: number;
  avgLatencyMs: number;
  costUsd: number;
};

export type MonitoringSnapshot = {
  generatedAt: string;
  windowHours: number;
  kpis: MonitoringKpis;
  byProvider: MonitoringGroup[];
  byIntent: MonitoringGroup[];
  byHour: MonitoringHour[];
  logs: AgentTrace[];
  pricing: typeof MONITORING_PRICING;
};

type SummaryRow = {
  runs: number;
  ok: number;
  errors: number;
  hitl: number;
  signin: number;
  avg_latency: number | null;
  p95_latency: number | null;
  prompt_tokens: number;
  completion_tokens: number;
  llm_calls: number;
};

type GroupRow = {
  key: string;
  runs: number;
  errors: number;
  hitl: number;
  avg_latency: number | null;
  prompt_tokens: number;
  completion_tokens: number;
  avg_confidence: number | null;
};

type HourRow = {
  hour: Date;
  runs: number;
  errors: number;
  avg_latency: number | null;
  prompt_tokens: number;
  completion_tokens: number;
};

function groupFromRow(row: GroupRow): MonitoringGroup {
  return {
    key: row.key,
    runs: row.runs,
    errors: row.errors,
    hitl: row.hitl,
    avgLatencyMs: Math.round(row.avg_latency ?? 0),
    promptTokens: row.prompt_tokens,
    completionTokens: row.completion_tokens,
    costUsd: estimateCost(row.prompt_tokens, row.completion_tokens),
    avgConfidence: row.avg_confidence,
  };
}

export async function getMonitoringSnapshot(): Promise<MonitoringSnapshot> {
  await ensureDb();

  const [summaryResult, providerResult, intentResult, hourResult, logs] =
    await Promise.all([
      pool.query<SummaryRow>(
        `WITH recent AS (
           SELECT * FROM agent_traces
           WHERE created_at > now() - interval '24 hours'
         )
         SELECT
           count(*)::int AS runs,
           count(*) FILTER (WHERE status = 'ok')::int AS ok,
           count(*) FILTER (WHERE status = 'error')::int AS errors,
           count(*) FILTER (WHERE status = 'hitl')::int AS hitl,
           count(*) FILTER (WHERE status = 'signin')::int AS signin,
           avg(duration_ms) AS avg_latency,
           percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) AS p95_latency,
           COALESCE(sum(prompt_tokens), 0)::int AS prompt_tokens,
           COALESCE(sum(completion_tokens), 0)::int AS completion_tokens,
           COALESCE(sum(llm_calls), 0)::int AS llm_calls
         FROM recent`
      ),
      pool.query<GroupRow>(
        `SELECT
           provider AS key,
           count(*)::int AS runs,
           count(*) FILTER (WHERE status = 'error')::int AS errors,
           count(*) FILTER (WHERE status = 'hitl')::int AS hitl,
           avg(duration_ms) AS avg_latency,
           COALESCE(sum(prompt_tokens), 0)::int AS prompt_tokens,
           COALESCE(sum(completion_tokens), 0)::int AS completion_tokens,
           avg(confidence) AS avg_confidence
         FROM agent_traces
         WHERE created_at > now() - interval '24 hours'
         GROUP BY provider
         ORDER BY runs DESC, provider ASC`
      ),
      pool.query<GroupRow>(
        `SELECT
           intent AS key,
           count(*)::int AS runs,
           count(*) FILTER (WHERE status = 'error')::int AS errors,
           count(*) FILTER (WHERE status = 'hitl')::int AS hitl,
           avg(duration_ms) AS avg_latency,
           COALESCE(sum(prompt_tokens), 0)::int AS prompt_tokens,
           COALESCE(sum(completion_tokens), 0)::int AS completion_tokens,
           avg(confidence) AS avg_confidence
         FROM agent_traces
         WHERE created_at > now() - interval '24 hours'
         GROUP BY intent
         ORDER BY runs DESC, intent ASC`
      ),
      pool.query<HourRow>(
        `SELECT
           date_trunc('hour', created_at) AS hour,
           count(*)::int AS runs,
           count(*) FILTER (WHERE status = 'error')::int AS errors,
           avg(duration_ms) AS avg_latency,
           COALESCE(sum(prompt_tokens), 0)::int AS prompt_tokens,
           COALESCE(sum(completion_tokens), 0)::int AS completion_tokens
         FROM agent_traces
         WHERE created_at > now() - interval '24 hours'
         GROUP BY 1
         ORDER BY 1 ASC`
      ),
      listAgentTraces({ limit: 30 }),
    ]);

  const row = summaryResult.rows[0];
  const runs = row?.runs ?? 0;
  const promptTokens = row?.prompt_tokens ?? 0;
  const completionTokens = row?.completion_tokens ?? 0;
  const costUsd = estimateCost(promptTokens, completionTokens);

  const now = new Date();
  now.setMinutes(0, 0, 0);
  const buckets = new Map<string, HourRow>();
  for (let index = 23; index >= 0; index -= 1) {
    const date = new Date(now.getTime() - index * 3_600_000);
    buckets.set(date.toISOString(), {
      hour: date,
      runs: 0,
      errors: 0,
      avg_latency: null,
      prompt_tokens: 0,
      completion_tokens: 0,
    });
  }
  for (const item of hourResult.rows) {
    const key = new Date(item.hour).toISOString();
    if (buckets.has(key)) buckets.set(key, item);
  }

  return {
    generatedAt: new Date().toISOString(),
    windowHours: 24,
    kpis: {
      runs,
      ok: row?.ok ?? 0,
      errors: row?.errors ?? 0,
      hitl: row?.hitl ?? 0,
      signin: row?.signin ?? 0,
      successRate: runs === 0 ? 0 : ((row?.ok ?? 0) / runs) * 100,
      errorRate: runs === 0 ? 0 : ((row?.errors ?? 0) / runs) * 100,
      hitlRate: runs === 0 ? 0 : ((row?.hitl ?? 0) / runs) * 100,
      avgLatencyMs: Math.round(row?.avg_latency ?? 0),
      p95LatencyMs: Math.round(row?.p95_latency ?? 0),
      promptTokens,
      completionTokens,
      llmCalls: row?.llm_calls ?? 0,
      costUsd,
      avgCostUsd: runs === 0 ? 0 : costUsd / runs,
    },
    byProvider: providerResult.rows.map(groupFromRow),
    byIntent: intentResult.rows.map(groupFromRow),
    byHour: Array.from(buckets.values()).map((item) => ({
      hour: item.hour.toISOString(),
      runs: item.runs,
      errors: item.errors,
      avgLatencyMs: Math.round(item.avg_latency ?? 0),
      costUsd: estimateCost(item.prompt_tokens, item.completion_tokens),
    })),
    logs,
    pricing: MONITORING_PRICING,
  };
}
