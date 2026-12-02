"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import type { AgentTrace, TraceSummary } from "@/lib/agent/traces";
import { formatDate } from "./admin-format";
import {
  AGENT_ROLES,
  HUMAN_ROLES,
  INTENT_TRACE_LABELS,
  PROVIDER_TRACE_LABELS,
  STATUS_TRACE_LABELS,
  type DeveloperRole,
} from "./developer-data";

type View = "map" | "traces";

function percent(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${Math.round(value * 100)} %`;
}

function RoleCard({ role }: { role: DeveloperRole }) {
  return (
    <article
      className="dev-role"
      style={{ ["--role-accent" as string]: role.accent }}
    >
      <header>
        <span className={`dev-role__kind dev-role__kind--${role.kind}`}>
          {role.kind === "humain" ? "Humain" : "Agent LLM"}
        </span>
        <h4>{role.name}</h4>
        <p>{role.scope}</p>
      </header>
      <p className="dev-role__desc">{role.description}</p>
      <div className="dev-role__perms">
        {role.permissions.map((permission) => (
          <span key={permission}>{permission}</span>
        ))}
      </div>
      <dl className="dev-role__io">
        <div>
          <dt>Lit</dt>
          <dd>{role.reads.join(" · ")}</dd>
        </div>
        <div>
          <dt>Écrit</dt>
          <dd>{role.writes.join(" · ")}</dd>
        </div>
        <div>
          <dt>Code</dt>
          <dd>{role.files.join(" · ")}</dd>
        </div>
      </dl>
    </article>
  );
}

function RoleMap() {
  return (
    <>
      <section className="adm-panel dev-map-panel">
        <header className="adm-panel__head">
          <b>Flux de décision</b>
          <span>entrées, routage, agents, sorties</span>
        </header>
        <div className="dev-map">
          <div className="dev-map__group">
            <span>Entrées</span>
            <b>Usager</b>
            <b>Admin</b>
          </div>
          <i className="dev-map__arrow" aria-hidden>
            →
          </i>
          <div className="dev-node dev-node--hub">
            <span>Agent LLM</span>
            <b>Superviseur</b>
            <small>intent · theme · priority</small>
          </div>
          <i className="dev-map__arrow" aria-hidden>
            →
          </i>
          <div className="dev-map__agents">
            {AGENT_ROLES.filter((role) => role.id !== "supervisor").map(
              (role) => (
                <span
                  key={role.id}
                  style={{ ["--role-accent" as string]: role.accent }}
                >
                  {role.name}
                </span>
              )
            )}
          </div>
          <i className="dev-map__arrow" aria-hidden>
            →
          </i>
          <div className="dev-map__group">
            <span>Sorties</span>
            <b>Réponse</b>
            <b>Dossier</b>
            <b>Signal</b>
          </div>
        </div>
        <p className="dev-note">
          Aucun rôle « agent » séparé en V1 : un administrateur valide les
          brouillons et suit la file. Les agents LLM ne publient jamais seuls.
        </p>
      </section>

      <section className="dev-role-section">
        <header>
          <h3>Rôles humains</h3>
          <span>accès et permissions</span>
        </header>
        <div className="dev-role-grid">
          {HUMAN_ROLES.map((role) => (
            <RoleCard key={role.id} role={role} />
          ))}
        </div>
      </section>

      <section className="dev-role-section">
        <header>
          <h3>Agents LLM</h3>
          <span>ce qu'ils lisent, décident et écrivent</span>
        </header>
        <div className="dev-role-grid">
          {AGENT_ROLES.map((role) => (
            <RoleCard key={role.id} role={role} />
          ))}
        </div>
      </section>
    </>
  );
}

function TraceDetail({ trace }: { trace: AgentTrace }) {
  const injectionRisk = trace.metadata?.injectionRisk;
  const injectionSignals = trace.metadata?.injectionSignals;
  const correlationId = trace.metadata?.correlationId;

  return (
    <div className="dev-trace__detail">
      {typeof correlationId === "string" && (
        <p>
          <Link
            href={`/admin/activity?${new URLSearchParams({ id: correlationId })}`}
          >
            Ouvrir la chronologie d’exécution
          </Link>
        </p>
      )}
      {injectionRisk === "high" ? (
        <p className="dev-warning">
          Tentative de prompt injection détectée
          {Array.isArray(injectionSignals) && injectionSignals.length > 0
            ? ` : ${injectionSignals.join(", ")}`
            : "."}
        </p>
      ) : null}
      <div>
        <span>Réponse produite</span>
        <p>{trace.reply || "—"}</p>
      </div>
      <div>
        <span>Sources</span>
        {trace.sources.length === 0 ? (
          <p>—</p>
        ) : (
          <ul>
            {trace.sources.map((source) => (
              <li key={`${source.id}-${source.title}`}>
                <b>{source.title}</b>
                <small>{source.source}</small>
              </li>
            ))}
          </ul>
        )}
      </div>
      <dl className="dev-trace__meta">
        <div>
          <dt>Session</dt>
          <dd>{trace.sessionId}</dd>
        </div>
        <div>
          <dt>Modèle</dt>
          <dd>{trace.model ?? "règles / lexical"}</dd>
        </div>
        <div>
          <dt>Durée</dt>
          <dd>{trace.durationMs === null ? "—" : `${trace.durationMs} ms`}</dd>
        </div>
        <div>
          <dt>Ticket</dt>
          <dd>{trace.ticketNumber ?? "—"}</dd>
        </div>
      </dl>
      {Object.keys(trace.metadata).length > 0 ? (
        <pre className="dev-trace__json">
          {JSON.stringify(trace.metadata, null, 2)}
        </pre>
      ) : null}
    </div>
  );
}

export function DeveloperPanel() {
  const [view, setView] = useState<View>("map");
  const [traces, setTraces] = useState<AgentTrace[]>([]);
  const [summary, setSummary] = useState<TraceSummary | null>(null);
  const [provider, setProvider] = useState("all");
  const [intent, setIntent] = useState("all");
  const [status, setStatus] = useState("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          limit: "100",
          provider,
          intent,
          status,
        });
        const response = await fetch(`/api/dev/traces?${params.toString()}`, {
          cache: "no-store",
        });
        if (!response.ok) throw new Error("failed");
        const data = (await response.json()) as {
          traces?: AgentTrace[];
          summary?: TraceSummary;
        };
        if (!active) return;
        setTraces(data.traces ?? []);
        setSummary(data.summary ?? null);
        setError("");
      } catch {
        if (active) setError("Traces indisponibles. Vérifiez Postgres.");
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    const timer = window.setInterval(load, 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [provider, intent, status]);

  return (
    <div className="dev">
      <header className="dev-head">
        <div>
          <span className="dev-kicker">Espace développeur</span>
          <h2>Rôles et décisions des agents</h2>
          <p>
            Qui fait quoi, avec quelles permissions, et quelle décision le
            superviseur a réellement prise sur chaque message.
          </p>
        </div>
        <div className="dev-head__actions">
          <span className={`dev-live ${loading ? "is-loading" : ""}`}>
            <i />
            {loading ? "Lecture…" : "Actualisation 10 s"}
          </span>
        </div>
      </header>

      <nav className="dev-subtabs" aria-label="Sections développeur">
        <button
          type="button"
          className={view === "map" ? "is-active" : ""}
          onClick={() => setView("map")}
        >
          Cartographie des rôles
        </button>
        <button
          type="button"
          className={view === "traces" ? "is-active" : ""}
          onClick={() => setView("traces")}
        >
          Décisions des agents
          <span>{summary?.total24h ?? traces.length}</span>
        </button>
      </nav>

      {view === "map" ? (
        <RoleMap />
      ) : (
        <section className="dev-traces">
          <div className="dev-stats">
            <div className="dev-stat">
              <span>Traces 24 h</span>
              <b>{summary?.total24h ?? traces.length}</b>
              <small>messages traités</small>
            </div>
            <div className="dev-stat">
              <span>HITL</span>
              <b>{summary?.hitl24h ?? 0}</b>
              <small>dossiers suspendus</small>
            </div>
            <div className="dev-stat">
              <span>Connexions</span>
              <b>{summary?.signin24h ?? 0}</b>
              <small>demandes de session</small>
            </div>
            <div className="dev-stat">
              <span>Confiance</span>
              <b>{percent(summary?.avgConfidence24h ?? null)}</b>
              <small>moyenne superviseur</small>
            </div>
          </div>

          <div className="adm-panel dev-traces-panel">
            <header className="adm-panel__head">
              <b>Journal des décisions</b>
              <span>{traces.length} trace(s) affichée(s)</span>
            </header>

            <div className="dev-filters">
              <select
                className="adm-filter"
                value={provider}
                onChange={(event) => setProvider(event.target.value)}
                aria-label="Filtrer par opérateur"
              >
                {Object.entries(PROVIDER_TRACE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                className="adm-filter"
                value={intent}
                onChange={(event) => setIntent(event.target.value)}
                aria-label="Filtrer par intention"
              >
                {Object.entries(INTENT_TRACE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                className="adm-filter"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                aria-label="Filtrer par statut"
              >
                {Object.entries(STATUS_TRACE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            {error ? <p className="dev-error">{error}</p> : null}

            <div className="dev-trace-labels" aria-hidden>
              <span>Heure</span>
              <span>Opérateur</span>
              <span>Intention</span>
              <span>Message</span>
              <span>Conf.</span>
              <span>Route</span>
              <span>Dossier</span>
              <span>Statut</span>
            </div>

            {traces.length === 0 ? (
              <p className="dev-empty">
                Aucune décision enregistrée pour ces filtres.
              </p>
            ) : (
              traces.map((trace) => (
                <article className="dev-trace" key={trace.id}>
                  <button
                    type="button"
                    className="dev-trace__row"
                    onClick={() =>
                      setExpanded((current) =>
                        current === trace.id ? null : trace.id
                      )
                    }
                  >
                    <time>{formatDate(trace.createdAt)}</time>
                    <span>
                      {PROVIDER_TRACE_LABELS[trace.provider] ?? trace.provider}
                    </span>
                    <span className={`dev-intent dev-intent--${trace.intent}`}>
                      {INTENT_TRACE_LABELS[trace.intent] ?? trace.intent}
                    </span>
                    <b title={trace.query}>
                      {trace.query || "Contenu non conservé"}
                    </b>
                    <span>{percent(trace.confidence)}</span>
                    <span className="dev-route">{trace.route}</span>
                    <span className="dev-mono">
                      {trace.ticketNumber ?? "—"}
                    </span>
                    <span className={`dev-status dev-status--${trace.status}`}>
                      {STATUS_TRACE_LABELS[trace.status] ?? trace.status}
                    </span>
                  </button>
                  {expanded === trace.id ? <TraceDetail trace={trace} /> : null}
                </article>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
