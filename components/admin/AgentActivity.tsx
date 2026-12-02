"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import type {
  ActivityEvent,
  ActivityOverview,
  ActivityRecord,
} from "@/lib/agent/activity";
import "./agent-activity.css";

const statuses = {
  running: "En cours",
  completed: "Terminé",
  failed: "Échec",
  waiting: "En attente",
};
const kinds: Record<ActivityEvent["kind"], string> = {
  agent: "Agent",
  step: "Étape",
  tool: "Outil",
  db: "Base de données",
  rag: "Recherche documentaire",
  model: "Modèle",
  notice: "Alerte",
  fallback: "Repli",
};
const eventLabels: Record<string, string> = {
  agent_http_request: "Appel HTTP au point d’entrée agent",
  plan_intermodal: "Calcul intermodal",
  stream_response: "Envoi de la réponse",
  mobility_incidents: "Registre de la tour de contrôle",
  published_incident: "Lecture de l’incident public",
  human_review: "Validation humaine",
  rules_classification: "Classification par règles",
  nvidia_unavailable: "Modèle indisponible",
  deliver_passenger_alerts: "Mise à disposition des alertes",
  journey_disruption: "Trajet affecté",
  incident_resolved: "Incident résolu",
  nvidia_chat: "NVIDIA NIM",
};
const agentLabels: Record<string, string> = {
  supervisor: "Superviseur",
  knowledge: "Connaissances",
  complaint: "Réclamations",
  support: "Support",
  conversation: "Conversation",
};
const displayName = (name: string) =>
  agentLabels[name] ?? eventLabels[name] ?? name;
const duration = (value: number | null | undefined) =>
  value === null || value === undefined
    ? "—"
    : `${value.toLocaleString("fr-MA")} ms`;
const time = new Intl.DateTimeFormat("fr-MA", {
  dateStyle: "short",
  timeStyle: "medium",
  timeZone: "Africa/Casablanca",
});
const timestamp = (value: string) => time.format(new Date(value));

function Status({ status }: { status: ActivityRecord["status"] }) {
  return (
    <span className="act-status" data-status={status}>
      {statuses[status]}
    </span>
  );
}

function Timeline({ events }: { events: ActivityEvent[] }) {
  return (
    <ol className="act-timeline">
      {events.map((event) => (
        <li key={event.id}>
          <details id={`event-${event.id}`}>
            <summary>
              <span>
                <small>{kinds[event.kind]}</small>
                <strong>{displayName(event.name)}</strong>
              </span>
              <span>
                <time dateTime={event.startedAt}>
                  {timestamp(event.startedAt)}
                </time>{" "}
                · {duration(event.durationMs)}
              </span>
              <Status status={event.status} />
            </summary>
            <dl>
              <dt>Identifiant de l’étape</dt>
              <dd>
                <code>{event.id}</code>
              </dd>
              {event.endedAt && (
                <>
                  <dt>Fin</dt>
                  <dd>{timestamp(event.endedAt)}</dd>
                </>
              )}
              {event.parent && (
                <>
                  <dt>Étape parente</dt>
                  <dd>
                    <a href={`#event-${event.parent}`}>{event.parent}</a>
                  </dd>
                </>
              )}
              {event.outcome && (
                <>
                  <dt>Résultat</dt>
                  <dd>{event.outcome}</dd>
                </>
              )}
              {typeof event.count === "number" && (
                <>
                  <dt>Nombre de résultats</dt>
                  <dd>{event.count}</dd>
                </>
              )}
              {!!event.incidentIds?.length && (
                <>
                  <dt>Incidents publics</dt>
                  <dd>{event.incidentIds.map((id) => `#${id}`).join(", ")}</dd>
                </>
              )}
              {event.networkVersion && (
                <>
                  <dt>Version du réseau</dt>
                  <dd>{event.networkVersion}</dd>
                </>
              )}
              {!!event.sourceIds?.length && (
                <>
                  <dt>Sources</dt>
                  <dd>{event.sourceIds.join(", ")}</dd>
                </>
              )}
            </dl>
          </details>
        </li>
      ))}
    </ol>
  );
}

function Graph({ events }: { events: ActivityEvent[] }) {
  const children = new Map<string | null, ActivityEvent[]>();
  for (const event of events) {
    const siblings = children.get(event.parent) ?? [];
    children.set(event.parent, [...siblings, event]);
  }
  function branch(parent: string | null) {
    const nodes = children.get(parent);
    if (!nodes?.length) return null;
    return (
      <ul>
        {nodes.map((node) => (
          <li key={node.id}>
            <a
              className="act-node"
              data-kind={node.kind}
              href={`#event-${node.id}`}
              onClick={() => {
                const target = document.getElementById(`event-${node.id}`);
                if (target instanceof HTMLDetailsElement) target.open = true;
              }}
            >
              <span>{kinds[node.kind]}</span>
              <strong>{displayName(node.name)}</strong>
              <span>
                <Status status={node.status} /> · {duration(node.durationMs)}
              </span>
            </a>
            {branch(node.id)}
          </li>
        ))}
      </ul>
    );
  }
  return <div className="act-graph">{branch(null)}</div>;
}

const emptyFilters = {
  agent: "",
  status: "",
  tool: "",
  kind: "",
  after: "",
  before: "",
  id: "",
};

export function AgentActivity({ initialId }: { initialId: string }) {
  const [overview, setOverview] = useState<ActivityOverview>();
  const [detail, setDetail] = useState<ActivityRecord>();
  const [selected, setSelected] = useState(initialId);
  const [draft, setDraft] = useState(emptyFilters);
  const [applied, setApplied] = useState(emptyFilters);
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(
      Object.entries(applied).filter(([key, value]) => key !== "id" && value)
    );
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response = await fetch(`/api/admin/activity?${params}`, {
          cache: "no-store",
        });
        if (!response.ok) throw new Error();
        const data: ActivityOverview = await response.json();
        if (active) {
          setOverview(data);
          setError("");
        }
      } catch {
        if (active) setError("Les traces sont momentanément indisponibles.");
      } finally {
        if (active) timer = setTimeout(poll, 3_000);
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [applied]);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response = await fetch(
          `/api/admin/activity?${new URLSearchParams({ id: selected })}`,
          { cache: "no-store" }
        );
        if (!response.ok)
          throw new Error(
            response.status === 404
              ? "Aucune exécution ne correspond à cet identifiant."
              : "Impossible de lire cette exécution."
          );
        const { detail }: { detail: ActivityRecord } = await response.json();
        if (!active) return;
        setDetail(detail);
        setDetailError("");
        if (detail.status === "running") timer = setTimeout(poll, 1_500);
      } catch (error) {
        if (active)
          setDetailError(
            error instanceof Error
              ? error.message
              : "Impossible de lire cette exécution."
          );
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selected]);

  function open(id: string) {
    if (selected === id) return;
    setDetail(undefined);
    setDetailError("");
    setSelected(id);
  }

  function apply(event: FormEvent) {
    event.preventDefault();
    setApplied(draft);
    if (draft.id.trim()) open(draft.id.trim());
  }

  const metrics = overview?.metrics;
  const tools = [
    ...new Set([
      ...(overview?.directory.flatMap((agent) => agent.tools) ?? []),
      "add_ticket_message",
      "plan_intermodal",
    ]),
  ];
  const tiles = metrics && [
    ["Agents configurés", overview.directory.length],
    ["Exécutions", metrics.total],
    ["Terminées", metrics.completed],
    ["Échecs", metrics.failed],
    ["En cours", metrics.running],
    ["En attente", metrics.waiting],
    ["Invocations d’agents", metrics.agents],
    ["Appels d’outils", metrics.tools],
    [
      "Réussite des outils",
      metrics.toolFinished
        ? `${Math.round((100 * metrics.toolSuccess) / metrics.toolFinished)} %`
        : "—",
    ],
    ["Durée moyenne", duration(metrics.averageMs)],
    ["Médiane", duration(metrics.medianMs)],
    ["95ᵉ percentile", duration(metrics.p95Ms)],
    ["Replis", metrics.fallback],
    ["Lectures incidents", metrics.incident],
    ["Calculs d’itinéraire", metrics.routing],
    ["Alertes traitées", metrics.proactive],
  ];

  return (
    <main className="act-page">
      <header className="act-header">
        <nav aria-label="Administration">
          <Link href="/admin">Console agents</Link>
          <Link href="/admin/mobility">Tour de contrôle</Link>
        </nav>
        <h1>Centre d’activité des agents</h1>
        <p>Traces d’exécution CasaMove · actualisation toutes les 3 secondes</p>
      </header>
      {error && (
        <p className="act-error" role="status">
          {error}
        </p>
      )}
      <section className="act-section" id="apercu">
        <h2>Vue d’ensemble</h2>
        <p>
          Indicateurs calculés sur les 150 dernières exécutions correspondant
          aux filtres. Rétention maximale de 14 jours ou 1 200 exécutions.
        </p>
        {tiles ? (
          <dl className="act-tiles">
            {tiles.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p>Chargement des exécutions…</p>
        )}
        {metrics?.total === 0 && (
          <p>Aucune exécution trouvée pour cette sélection.</p>
        )}
      </section>
      <section className="act-section" id="annuaire">
        <h2>Annuaire des agents</h2>
        <div className="act-directory">
          {overview?.directory.map((agent) => (
            <article key={agent.id}>
              <span>{agent.role}</span>
              <h3>{displayName(agent.id)}</h3>
              <p>{agent.description}</p>
              <ul>
                {agent.tools.map((tool) => (
                  <li key={tool}>
                    <code>{displayName(tool)}</code>
                  </li>
                ))}
              </ul>
              <p>
                {agent.count} invocation{agent.count === 1 ? "" : "s"} ·{" "}
                {duration(agent.averageMs)}
              </p>
              {agent.status && <Status status={agent.status} />}
            </article>
          ))}
        </div>
      </section>
      <section className="act-section" id="historique">
        <h2>Historique des exécutions</h2>
        <form className="act-filters" onSubmit={apply}>
          <label>
            Agent
            <select
              value={draft.agent}
              onChange={(e) => setDraft({ ...draft, agent: e.target.value })}
            >
              <option value="">Tous les agents</option>
              {overview?.directory.map(({ id }) => (
                <option value={id} key={id}>
                  {displayName(id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            État
            <select
              value={draft.status}
              onChange={(e) => setDraft({ ...draft, status: e.target.value })}
            >
              <option value="">Tous les états</option>
              {Object.entries(statuses).map(([key, label]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Outil ou modèle
            <select
              value={draft.tool}
              onChange={(e) => setDraft({ ...draft, tool: e.target.value })}
            >
              <option value="">Tous les appels</option>
              {tools.map((tool) => (
                <option value={tool} key={tool}>
                  {displayName(tool)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Type d’événement
            <select
              value={draft.kind}
              onChange={(e) => setDraft({ ...draft, kind: e.target.value })}
            >
              <option value="">Tous les types</option>
              {Object.entries(kinds).map(([key, label]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            À partir du
            <input
              type="date"
              value={draft.after}
              onChange={(e) => setDraft({ ...draft, after: e.target.value })}
            />
          </label>
          <label>
            Avant le
            <input
              type="date"
              value={draft.before}
              onChange={(e) => setDraft({ ...draft, before: e.target.value })}
            />
          </label>
          <label>
            Identifiant de corrélation
            <input
              type="search"
              value={draft.id}
              maxLength={36}
              onChange={(e) => setDraft({ ...draft, id: e.target.value })}
            />
          </label>
          <button type="submit">Appliquer</button>
        </form>
        <ul className="act-runs">
          {overview?.runs.map((run) => (
            <li key={run.id}>
              <button
                type="button"
                aria-pressed={selected === run.id}
                onClick={() => open(run.id)}
              >
                <span>
                  <b>
                    {run.channel === "chat"
                      ? "Conversation"
                      : "Assistance proactive"}
                  </b>
                  <small>
                    <code>{run.id}</code>
                  </small>
                </span>
                <span>{run.agents.map(displayName).join(" → ") || "—"}</span>
                <time dateTime={run.startedAt}>{timestamp(run.startedAt)}</time>
                <span>{duration(run.durationMs)}</span>
                <Status status={run.status} />
              </button>
            </li>
          ))}
        </ul>
        {overview?.runs.length === 0 && <p>Aucune trace disponible.</p>}
        {detailError && (
          <p className="act-error" role="status">
            {detailError}
          </p>
        )}
      </section>
      {detail && (
        <section className="act-section" id="execution">
          <h2>Exécution sélectionnée</h2>
          <p className="act-identity">
            <code>{detail.id}</code> · <Status status={detail.status} /> ·{" "}
            {duration(detail.durationMs)}
          </p>
          <div className="act-details">
            <section id="chronologie">
              <h3>Chronologie</h3>
              <Timeline events={detail.events} />
            </section>
            <section id="graphe">
              <h3>Graphe d’exécution</h3>
              <Graph events={detail.events} />
            </section>
          </div>
          {!detail.events.length && <p>En attente des premiers événements.</p>}
        </section>
      )}
    </main>
  );
}
