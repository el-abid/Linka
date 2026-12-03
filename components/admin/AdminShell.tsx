import type { ReactNode } from "react";
import Link from "next/link";

import type { HealthStatus } from "@/lib/health";

export function AdminShell({
  tab,
  onTabChange,
  pendingCount,
  awaitingAgent,
  health,
  onRefresh,
  children,
}: {
  tab: "queue" | "voc" | "success" | "monitoring" | "security" | "dev";
  onTabChange: (
    tab: "queue" | "voc" | "success" | "monitoring" | "security" | "dev"
  ) => void;
  pendingCount: number;
  awaitingAgent: number;
  health: HealthStatus | null;
  onRefresh: () => void;
  children: ReactNode;
}) {
  return (
    <div className="adm">
      <aside className="adm-rail">
        <nav className="adm-rail__nav" aria-label="Navigation console">
          <Link
            className="adm-rail__item"
            href="/admin/activity"
            title="Centre d’activité des agents"
            aria-label="Centre d’activité des agents"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d="M3 12h4l3-7 4 14 3-7h4" />
            </svg>
          </Link>
          <Link
            className="adm-rail__item"
            href="/admin/mobility"
            title="Mobility Control Tower"
            aria-label="Mobility Control Tower"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden
            >
              <path d="M3 12h18M8 5l-5 7 5 7M16 5l5 7-5 7" />
            </svg>
          </Link>
          <button
            type="button"
            className={`adm-rail__item ${tab === "queue" ? "is-active" : ""}`}
            title="File d'attente"
            onClick={() => onTabChange("queue")}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M4 6h16M4 12h16M4 18h10" />
            </svg>
          </button>
          <button
            type="button"
            className={`adm-rail__item ${tab === "voc" ? "is-active" : ""}`}
            title="Voix du client"
            onClick={() => onTabChange("voc")}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
            </svg>
          </button>
          <button
            type="button"
            className={`adm-rail__item ${tab === "success" ? "is-active" : ""}`}
            title="Proactivité"
            onClick={() => onTabChange("success")}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
              <path d="M10 21h4" />
            </svg>
          </button>
          <button
            type="button"
            className={`adm-rail__item ${tab === "dev" ? "is-active" : ""}`}
            title="Espace développeur"
            onClick={() => onTabChange("dev")}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M5 17l5-5-5-5M13 19h6" />
            </svg>
          </button>
          <button
            type="button"
            className={`adm-rail__item ${tab === "monitoring" ? "is-active" : ""}`}
            title="Monitoring"
            onClick={() => onTabChange("monitoring")}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M3 12h4l3-7 4 14 3-7h4" />
            </svg>
          </button>
          <button
            type="button"
            className={`adm-rail__item ${tab === "security" ? "is-active" : ""}`}
            title="Sécurité"
            onClick={() => onTabChange("security")}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
          </button>
          <span className="adm-rail__item" title="Corpus">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M4 19V5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2Z" />
              <path d="M8 7h7M8 11h7" />
            </svg>
          </span>
        </nav>
        <div className="adm-rail__bottom">
          <div className="adm-rail__avatar">SA</div>
          <span>Superviseur</span>
        </div>
      </aside>

      <div className="adm-main">
        <header className="adm-top">
          <img
            className="adm-top__logo"
            src="/brand/linka-logo.png"
            width={649}
            height={236}
            alt="Linka"
          />
          <div>
            <h1>Console agents</h1>
            <p>Service client CasaMove · supervision des dossiers</p>
          </div>
          <div className="adm-top__right">
            <div className="adm-health">
              <span
                className={`adm-health__item ${
                  health ? (health.db.ok ? "is-ok" : "is-off") : ""
                }`}
                title={health?.db.error ?? "PostgreSQL"}
              >
                DB {health ? `${health.db.latencyMs} ms` : "…"}
              </span>
              <span
                className={`adm-health__item ${
                  health ? (health.llm.enabled ? "is-ok" : "is-warn") : ""
                }`}
                title={health?.llm.model ?? "NVIDIA NIM"}
              >
                LLM {health ? (health.llm.enabled ? "prêt" : "off") : "…"}
              </span>
              <span
                className={`adm-health__item ${
                  health ? (health.embeddings.loaded ? "is-ok" : "is-warn") : ""
                }`}
                title={health?.embeddings.model ?? "Embeddings"}
              >
                Emb{" "}
                {health
                  ? health.embeddings.loaded
                    ? health.embeddings.vectors
                    : "repli"
                  : "…"}
              </span>
            </div>
            <span className="adm-live">
              <i />
              Actualisation 5 s
            </span>
            <span className="adm-demo">Données de test</span>
            <button
              type="button"
              className="adm-btn adm-btn--ghost"
              onClick={onRefresh}
            >
              Rafraîchir
            </button>
            <a className="adm-btn" href="/fr">
              Voir le site
            </a>
          </div>
        </header>

        <nav className="adm-tabs" aria-label="Sections de la console">
          <button
            type="button"
            className={tab === "queue" ? "is-active" : ""}
            onClick={() => onTabChange("queue")}
          >
            File d&apos;attente
            <span>{pendingCount}</span>
            {awaitingAgent > 0 ? (
              <i
                className="adm-tab-dot"
                title={`${awaitingAgent} nouveau(x) message(s) usager`}
              />
            ) : null}
          </button>
          <button
            type="button"
            className={tab === "voc" ? "is-active" : ""}
            onClick={() => onTabChange("voc")}
          >
            Voix du client
          </button>
          <button
            type="button"
            className={tab === "success" ? "is-active" : ""}
            onClick={() => onTabChange("success")}
          >
            Proactivité
          </button>
          <button
            type="button"
            className={tab === "dev" ? "is-active" : ""}
            onClick={() => onTabChange("dev")}
          >
            Développeur
          </button>
          <button
            type="button"
            className={tab === "monitoring" ? "is-active" : ""}
            onClick={() => onTabChange("monitoring")}
          >
            Monitoring
          </button>
          <button
            type="button"
            className={tab === "security" ? "is-active" : ""}
            onClick={() => onTabChange("security")}
          >
            Sécurité
          </button>
        </nav>

        {children}
      </div>
    </div>
  );
}
