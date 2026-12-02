import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { pool } from "@/lib/db";

export const agentDirectory = {
  supervisor: {
    role: "Orientation",
    description: "Identifie la demande et sélectionne le spécialiste.",
    tools: ["nvidia_chat"],
  },
  knowledge: {
    role: "Documentation",
    description: "Recherche les informations dans le corpus CasaMove.",
    tools: ["route_documents", "retrieve_hybrid", "nvidia_chat"],
  },
  support: {
    role: "Assistance voyageurs",
    description:
      "Consulte les dossiers et abonnements et utilise les données de circulation et le moteur d’itinéraires.",
    tools: [
      "search_station",
      "get_network_status",
      "get_active_incidents",
      "get_incident_details",
      "check_journey_impact",
      "plan_journey",
      "find_alternative_journey",
      "ticket_status",
      "my_tickets",
      "subscription_status",
      "line_status",
      "nvidia_chat",
    ],
  },
  complaint: {
    role: "Réclamations",
    description:
      "Prépare les réclamations et transmet les brouillons pour validation humaine.",
    tools: ["create_ticket", "nvidia_chat"],
  },
  conversation: {
    role: "Conversation",
    description: "Répond aux salutations et présente l’assistance disponible.",
    tools: ["nvidia_chat"],
  },
} as const;

export type AgentName = keyof typeof agentDirectory;
type EventKind =
  "agent" | "step" | "tool" | "db" | "rag" | "model" | "notice" | "fallback";
type Status = "running" | "completed" | "failed" | "waiting";
type Outcome = "ok" | "empty" | "unavailable" | "denied" | "no-route";
export type ActivitySummary = {
  count?: number;
  outcome?: Outcome;
  incidentIds?: number[];
  networkVersion?: string;
  sourceIds?: string[];
};
export type ActivityEvent = ActivitySummary & {
  id: string;
  parent: string | null;
  kind: EventKind;
  name: string;
  status: Status;
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
};
export type ActivityRecord = {
  id: string;
  channel: "chat" | "assistance";
  startedAt: string;
  durationMs: number | null;
  status: Status;
  events: ActivityEvent[];
};

const scope = new AsyncLocalStorage<{
  trace: Activity;
  parent: string | null;
}>();
const retained = 1200;
const runtime = globalThis as typeof globalThis & {
  casamoveActivityReady?: Promise<unknown>;
};

export function ensureActivityDb() {
  runtime.casamoveActivityReady ??= pool
    .query(
      `
    CREATE TABLE IF NOT EXISTS agent_activity (
      id uuid PRIMARY KEY,
      channel text NOT NULL CHECK (channel IN ('chat', 'assistance')),
      started_at timestamptz NOT NULL,
      duration_ms integer CHECK (duration_ms >= 0),
      status text NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'waiting')),
      events jsonb NOT NULL CHECK (jsonb_typeof(events) = 'array')
    );
    CREATE INDEX IF NOT EXISTS agent_activity_recent_idx ON agent_activity (started_at DESC);
  `
    )
    .catch((error) => {
      runtime.casamoveActivityReady = undefined;
      throw error;
    });
  return runtime.casamoveActivityReady;
}

function sanitise(summary: ActivitySummary): ActivitySummary {
  return {
    count: Number.isSafeInteger(summary.count) ? summary.count : undefined,
    outcome: summary.outcome,
    incidentIds: summary.incidentIds
      ?.filter((item) => Number.isSafeInteger(item) && item > 0)
      .slice(0, 20),
    networkVersion:
      summary.networkVersion &&
      /^[a-f0-9.|-]{1,180}$/.test(summary.networkVersion)
        ? summary.networkVersion
        : undefined,
    sourceIds: summary.sourceIds
      ?.filter((id) => /^[a-z0-9_-]{1,80}$/i.test(id))
      .slice(0, 20),
  };
}

export class Activity {
  private readonly started = performance.now();
  private queue: Promise<void> = Promise.resolve();
  private readonly events: ActivityEvent[] = [];
  private readonly record: Omit<ActivityRecord, "events">;

  constructor(channel: ActivityRecord["channel"]) {
    this.record = {
      id: randomUUID(),
      channel,
      status: "running",
      startedAt: new Date().toISOString(),
      durationMs: null,
    };
    this.persist();
  }

  get id() {
    return this.record.id;
  }

  run<T>(operation: () => T): T {
    return scope.run({ trace: this, parent: null }, operation);
  }

  start(
    kind: EventKind,
    name: string,
    parent: string | null,
    agentParent?: AgentName
  ) {
    if (this.events.length >= 64) return null;
    const event: ActivityEvent = {
      id: randomUUID(),
      parent: agentParent
        ? (this.events.findLast(
            (entry) => entry.kind === "agent" && entry.name === agentParent
          )?.id ?? parent)
        : parent,
      kind,
      name,
      status: "running",
      startedAt: new Date().toISOString(),
    };
    this.events.push(event);
    this.persist();
    return event;
  }

  finishEvent(
    event: ActivityEvent,
    started: number,
    status: Status,
    summary: ActivitySummary = {}
  ) {
    Object.assign(event, sanitise(summary), {
      status,
      endedAt: new Date().toISOString(),
      durationMs: Math.round(performance.now() - started),
    });
    this.persist();
  }

  async finish(status: Exclude<Status, "running">) {
    this.record.status = status;
    this.record.durationMs = Math.round(performance.now() - this.started);
    this.persist(true);
    // Trace I/O is best effort. A slow database cannot keep a completed chat open.
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      this.queue,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 500);
      }),
    ]);
    clearTimeout(timer);
  }

  private persist(prune = false) {
    const snapshot = { ...this.record, events: JSON.stringify(this.events) };
    this.queue = this.queue
      .then(async () => {
        await ensureActivityDb();
        await pool.query(
          `INSERT INTO agent_activity (id, channel, started_at, duration_ms, status, events)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (id) DO UPDATE SET duration_ms=EXCLUDED.duration_ms, status=EXCLUDED.status, events=EXCLUDED.events`,
          [
            snapshot.id,
            snapshot.channel,
            snapshot.startedAt,
            snapshot.durationMs,
            snapshot.status,
            snapshot.events,
          ]
        );
        if (prune)
          await pool.query(
            `DELETE FROM agent_activity WHERE started_at < now() - interval '14 days'
           OR id IN (SELECT id FROM agent_activity ORDER BY started_at DESC OFFSET $1)`,
            [retained]
          );
      })
      .catch(() => {});
  }
}

export async function observe<T>(
  kind: EventKind,
  name: string,
  operation: () => T | Promise<T>,
  options?: {
    summarise?: (value: T) => ActivitySummary;
    parent?: AgentName;
    waiting?: (error: unknown) => boolean;
  }
): Promise<T> {
  const current = scope.getStore();
  const event = current?.trace.start(
    kind,
    name,
    current.parent,
    options?.parent
  );
  if (!current || !event) return operation();
  const started = performance.now();
  try {
    const value = await scope.run(
      { trace: current.trace, parent: event.id },
      operation
    );
    const summary = options?.summarise?.(value);
    current.trace.finishEvent(
      event,
      started,
      summary?.outcome === "unavailable" ? "failed" : "completed",
      summary
    );
    return value;
  } catch (error) {
    current.trace.finishEvent(
      event,
      started,
      options?.waiting?.(error) ? "waiting" : "failed"
    );
    throw error;
  }
}

export function activityNote(
  kind: "fallback" | "notice",
  name: string,
  summary?: ActivitySummary
) {
  const current = scope.getStore();
  const event = current?.trace.start(kind, name, current.parent);
  if (event && current)
    current.trace.finishEvent(event, performance.now(), "completed", summary);
}

export async function readActivity(filters: {
  id?: string;
  status?: string;
  agent?: string;
  tool?: string;
  kind?: string;
  after?: string;
  before?: string;
}) {
  await ensureActivityDb();
  const fields = `id, channel, started_at AS "startedAt", duration_ms AS "durationMs", status, events`;
  if (filters.id) {
    const { rows } = await pool.query<ActivityRecord>(
      `SELECT ${fields} FROM agent_activity WHERE id=$1 AND started_at >= now() - interval '14 days'`,
      [filters.id]
    );
    return { detail: rows[0] ?? null };
  }
  const { rows } = await pool.query<ActivityRecord>(
    `
    SELECT ${fields} FROM agent_activity
    WHERE started_at >= now() - interval '14 days'
      AND ($1::text IS NULL OR status=$1)
      AND ($2::text IS NULL OR events @> jsonb_build_array(jsonb_build_object('kind','agent','name',$2)))
      AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(events) AS event WHERE event->>'name'=$3 AND event->>'kind' IN ('tool','rag','model')))
      AND ($4::text IS NULL OR events @> jsonb_build_array(jsonb_build_object('kind',$4)))
      AND ($5::timestamptz IS NULL OR started_at >= $5)
      AND ($6::timestamptz IS NULL OR started_at < $6)
    ORDER BY started_at DESC LIMIT 150
  `,
    [
      filters.status ?? null,
      filters.agent ?? null,
      filters.tool ?? null,
      filters.kind ?? null,
      filters.after ?? null,
      filters.before ?? null,
    ]
  );
  const events = rows.flatMap((row) => row.events);
  const tools = events.filter(
    (event) => event.kind === "tool" || event.kind === "rag"
  );
  const durations = rows
    .flatMap((row) => (row.durationMs === null ? [] : [row.durationMs]))
    .sort((a, b) => a - b);
  const count = (kind: EventKind, name?: string) =>
    events.filter(
      (event) => event.kind === kind && (!name || event.name === name)
    ).length;
  const average = (items: number[]) =>
    items.length
      ? Math.round(items.reduce((sum, n) => sum + n, 0) / items.length)
      : null;
  return {
    runs: rows.slice(0, 50).map(({ events, ...run }) => ({
      ...run,
      agents: [
        ...new Set(
          events
            .filter((event) => event.kind === "agent")
            .map((event) => event.name)
        ),
      ],
      tools: events.filter(
        (event) => event.kind === "tool" || event.kind === "rag"
      ).length,
    })),
    metrics: {
      total: rows.length,
      completed: rows.filter((row) => row.status === "completed").length,
      failed: rows.filter((row) => row.status === "failed").length,
      running: rows.filter((row) => row.status === "running").length,
      waiting: rows.filter((row) => row.status === "waiting").length,
      tools: tools.length,
      toolSuccess: tools.filter((event) => event.status === "completed").length,
      toolFinished: tools.filter((event) => event.status !== "running").length,
      agents: count("agent"),
      averageMs: average(durations),
      medianMs: durations.length
        ? durations[Math.floor((durations.length - 1) / 2)]
        : null,
      p95Ms:
        durations.length >= 10
          ? durations[Math.ceil(durations.length * 0.95) - 1]
          : null,
      fallback: count("fallback"),
      incident:
        count("tool", "get_active_incidents") +
        count("tool", "get_incident_details"),
      routing:
        count("tool", "plan_journey") +
        count("tool", "find_alternative_journey") +
        count("tool", "plan_intermodal"),
      proactive: count("notice"),
    },
    directory: Object.entries(agentDirectory).map(([id, agent]) => {
      const invocations = events.filter(
        (event) => event.kind === "agent" && event.name === id
      );
      return {
        id,
        ...agent,
        count: invocations.length,
        status: invocations[0]?.status ?? null,
        averageMs: average(
          invocations.flatMap((event) =>
            event.durationMs === undefined ? [] : [event.durationMs]
          )
        ),
      };
    }),
  };
}

export type ActivityOverview = Exclude<
  Awaited<ReturnType<typeof readActivity>>,
  { detail: unknown }
>;
