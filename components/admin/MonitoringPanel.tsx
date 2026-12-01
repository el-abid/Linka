"use client";

import { useEffect, useState } from "react";

import type {
  MonitoringGroup,
  MonitoringSnapshot,
} from "@/lib/agent/monitoring";
import { formatDate } from "./admin-format";
import {
  INTENT_TRACE_LABELS,
  PROVIDER_TRACE_LABELS,
  STATUS_TRACE_LABELS,
} from "./developer-data";

function percent(value: number) {
  return `${Math.round(value)} %`;
}

function latency(value: number) {
  if (value <= 0) return "—";
  return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${value} ms`;
}

function money(value: number) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: value > 0 && value < 0.01 ? 4 : 2,
  }).format(value);
}

function tokenCost(
  promptTokens: number,
  completionTokens: number,
  snapshot: MonitoringSnapshot | null
) {
  if (!snapshot) return 0;
  return (
    (promptTokens / 1_000_000) * snapshot.pricing.inputPer1M +
    (completionTokens / 1_000_000) * snapshot.pricing.outputPer1M
  );
}

function providerLabel(key: string) {
  return PROVIDER_TRACE_LABELS[key] ?? key;
}

function intentLabel(key: string) {
  return INTENT_TRACE_LABELS[key] ?? key;
}

function GroupTable({
  title,
  rows,
  totalRuns,
  snapshot,
  showConfidence = false,
  mode = "provider",
}: {
  title: string;
  rows: MonitoringGroup[];
  totalRuns: number;
  snapshot: MonitoringSnapshot | null;
  showConfidence?: boolean;
  mode?: "provider" | "intent";
}) {
  return (
    <section className="adm-panel mon-panel">
      <header className="adm-panel__head">
        <b>{title}</b>
        <span>24 heures</span>
      </header>
      <div
        className={`mon-table ${showConfidence ? "mon-table--confidence" : ""}`}
      >
        <div className="mon-table__labels">
          <span>Agent</span>
          <span>Runs</span>
          <span>Part</span>
          <span>Erreurs</span>
          <span>Latence</span>
          {showConfidence ? <span>Confiance</span> : null}
          <span>Coût</span>
        </div>
        {rows.length === 0 ? (
          <p className="mon-empty">Aucune donnée.</p>
        ) : (
          rows.map((row) => (
            <div className="mon-table__row" key={row.key}>
              <b>{mode === "intent" ? intentLabel(row.key) : providerLabel(row.key)}</b>
              <span>{row.runs}</span>
              <span className="mon-share">
                <i
                  style={{
                    width: `${totalRuns === 0 ? 0 : Math.max(4, (row.runs / totalRuns) * 100)}%`,
                  }}
                />
              </span>
              <span className={row.errors > 0 ? "is-error" : ""}>
                {row.errors}
              </span>
              <span>{latency(row.avgLatencyMs)}</span>
              {showConfidence ? (
                <span>
                  {row.avgConfidence === null
                    ? "—"
                    : percent(row.avgConfidence * 100)}
                </span>
              ) : null}
              <span>{money(row.costUsd)}</span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

export function MonitoringPanel() {
  const [snapshot, setSnapshot] = useState<MonitoringSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const response = await fetch("/api/admin/monitoring", {
          cache: "no-store",
        });
        if (!response.ok) throw new Error("failed");
        const data = (await response.json()) as MonitoringSnapshot;
        if (!active) return;
        setSnapshot(data);
        setError("");
      } catch {
        if (active) setError("Monitoring indisponible. Vérifiez Postgres.");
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
  }, []);

  const kpis = snapshot?.kpis;
  const maxRuns = Math.max(
    1,
    ...(snapshot?.byHour.map((item) => item.runs) ?? [0])
  );

  return (
    <div className="mon">
      <header className="mon-head">
        <div>
          <span className="mon-kicker">Observabilité</span>
          <h2>Monitoring des agents</h2>
          <p>
            Latence, erreurs, HITL, consommation de tokens et coût estimé des
            décisions sur les 24 dernières heures.
          </p>
        </div>
        <span className={`mon-live ${loading ? "is-loading" : ""}`}>
          <i />
          {loading ? "Lecture…" : "Actualisation 10 s"}
        </span>
      </header>

      {error ? <p className="mon-error">{error}</p> : null}

      <section className="mon-kpis">
        <div className="mon-kpi">
          <span>Runs 24 h</span>
          <b>{kpis?.runs ?? 0}</b>
          <small>{kpis?.llmCalls ?? 0} appel(s) LLM</small>
        </div>
        <div className="mon-kpi">
          <span>Taux de succès</span>
          <b>{percent(kpis?.successRate ?? 0)}</b>
          <small>{kpis?.ok ?? 0} décision(s) OK</small>
        </div>
        <div className="mon-kpi">
          <span>Latence p95</span>
          <b>{latency(kpis?.p95LatencyMs ?? 0)}</b>
          <small>moyenne {latency(kpis?.avgLatencyMs ?? 0)}</small>
        </div>
        <div className="mon-kpi">
          <span>Coût estimé</span>
          <b>{money(kpis?.costUsd ?? 0)}</b>
          <small>{money(kpis?.avgCostUsd ?? 0)} / run</small>
        </div>
      </section>

      <section className="mon-strip">
        <div>
          <span>HITL</span>
          <b>{percent(kpis?.hitlRate ?? 0)}</b>
          <small>{kpis?.hitl ?? 0} dossier(s)</small>
        </div>
        <div>
          <span>Erreurs</span>
          <b>{percent(kpis?.errorRate ?? 0)}</b>
          <small>{kpis?.errors ?? 0} échec(s)</small>
        </div>
        <div>
          <span>Tokens entrée</span>
          <b>{(kpis?.promptTokens ?? 0).toLocaleString("fr-FR")}</b>
          <small>prompt + contexte</small>
        </div>
        <div>
          <span>Tokens sortie</span>
          <b>{(kpis?.completionTokens ?? 0).toLocaleString("fr-FR")}</b>
          <small>réponses générées</small>
        </div>
      </section>

      <section className="adm-panel mon-chart">
        <header className="adm-panel__head">
          <b>Activité par heure</b>
          <span>runs et erreurs</span>
        </header>
        <div className="mon-bars" aria-label="Activité des 24 dernières heures">
          {snapshot?.byHour.map((item) => {
            const height = Math.max(3, (item.runs / maxRuns) * 100);
            return (
              <div
                className="mon-bar"
                key={item.hour}
                title={`${formatDate(item.hour)} · ${item.runs} run(s) · ${latency(item.avgLatencyMs)}`}
              >
                <div className="mon-bar__track">
                  <i style={{ height: `${height}%` }} />
                  {item.errors > 0 ? <span /> : null}
                </div>
                <small>
                  {new Intl.DateTimeFormat("fr-FR", {
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "Africa/Casablanca",
                  }).format(new Date(item.hour))}
                </small>
              </div>
            );
          })}
        </div>
        <p className="mon-chart__note">
          {snapshot?.byHour.reduce((sum, item) => sum + item.runs, 0) ?? 0}{" "}
          run(s) sur 24 h. Les points rouges signalent une heure avec erreur.
        </p>
      </section>

      <div className="mon-grid">
        <GroupTable
          title="Par opérateur"
          rows={snapshot?.byProvider ?? []}
          totalRuns={kpis?.runs ?? 0}
          snapshot={snapshot}
        />
        <GroupTable
          title="Par intention"
          rows={snapshot?.byIntent ?? []}
          totalRuns={kpis?.runs ?? 0}
          snapshot={snapshot}
          showConfidence
          mode="intent"
        />
      </div>

      <section className="adm-panel mon-logs">
        <header className="adm-panel__head">
          <b>Journal des exécutions</b>
          <span>{snapshot?.logs.length ?? 0} événement(s) récent(s)</span>
        </header>
        <div className="mon-log-labels">
          <span>Heure</span>
          <span>Statut</span>
          <span>Agent</span>
          <span>Route</span>
          <span>Message</span>
          <span>Durée</span>
          <span>Tokens</span>
          <span>Coût</span>
        </div>
        {snapshot?.logs.length === 0 ? (
          <p className="mon-empty">Aucune exécution enregistrée.</p>
        ) : (
          snapshot?.logs.map((log) => {
            const tokens = log.promptTokens + log.completionTokens;
            return (
              <div className="mon-log" key={log.id}>
                <time>{formatDate(log.createdAt)}</time>
                <span className={`mon-status mon-status--${log.status}`}>
                  {STATUS_TRACE_LABELS[log.status] ?? log.status}
                </span>
                <span>{providerLabel(log.provider)}</span>
                <span className="mon-mono">{log.route}</span>
                <b title={log.query}>{log.query}</b>
                <span>{latency(log.durationMs ?? 0)}</span>
                <span>{tokens > 0 ? tokens.toLocaleString("fr-FR") : "—"}</span>
                <span>
                  {tokens > 0
                    ? money(
                        tokenCost(
                          log.promptTokens,
                          log.completionTokens,
                          snapshot
                        )
                      )
                    : "—"}
                </span>
              </div>
            );
          })
        )}
      </section>

      <p className="mon-pricing">
        Estimation à {money(snapshot?.pricing.inputPer1M ?? 0)} / 1M tokens
        d’entrée et {money(snapshot?.pricing.outputPer1M ?? 0)} / 1M tokens de
        sortie. Modèles et tarifs ajustables avec `MONITOR_INPUT_PRICE_PER_1M`
        et `MONITOR_OUTPUT_PRICE_PER_1M`.
      </p>
    </div>
  );
}
