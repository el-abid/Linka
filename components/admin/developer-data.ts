export type DeveloperRole = {
  id: string;
  name: string;
  kind: "humain" | "agent";
  scope: string;
  description: string;
  permissions: string[];
  files: string[];
  reads: string[];
  writes: string[];
  accent: string;
};

export const HUMAN_ROLES: DeveloperRole[] = [
  {
    id: "admin",
    name: "Administrateur",
    kind: "humain",
    scope: "Console agents",
    description:
      "Valide les brouillons, assigne les dossiers, publie les signaux et consulte l'espace développeur.",
    permissions: [
      "Lire tous les dossiers",
      "Décider approve / reject",
      "Assigner un dossier",
      "Publier une perturbation",
      "Consulter les traces",
    ],
    files: ["app/(admin)/admin", "components/admin", "app/api/tickets"],
    reads: ["tickets", "ticket_messages", "signals", "agent_traces"],
    writes: ["ticket_decisions", "ticket_events", "assignations"],
    accent: "#e8a13a",
  },
  {
    id: "user",
    name: "Usager",
    kind: "humain",
    scope: "Site et chat",
    description:
      "Consulte ses dossiers, discute avec l'agent, confirme la clôture et note la satisfaction.",
    permissions: [
      "Ouvrir une réclamation",
      "Lire ses dossiers",
      "Répondre dans son dossier",
      "Noter le CSAT",
    ],
    files: ["app/(site)", "components/chat/ChatWidget.tsx"],
    reads: ["ses tickets", "ses réponses", "ses abonnements"],
    writes: ["ticket_messages", "csat_score"],
    accent: "#1b5fa6",
  },
];

export const AGENT_ROLES: DeveloperRole[] = [
  {
    id: "supervisor",
    name: "Superviseur",
    kind: "agent",
    scope: "Routage et classification",
    description:
      "Lit chaque message, détecte l'intention, classe le thème, la priorité et le sentiment, puis choisit l'agent.",
    permissions: [
      "Classer le message",
      "Router vers un agent",
      "Forcer une réclamation",
      "Replier sur les règles lexicales",
    ],
    files: ["lib/agent/graph.ts", "lib/agent/classification.ts"],
    reads: ["message", "langue", "session", "intentHint"],
    writes: ["intent", "confidence", "theme", "priority", "sentiment"],
    accent: "#1b2a4a",
  },
  {
    id: "support",
    name: "Support",
    kind: "agent",
    scope: "Demandes transactionnelles",
    description:
      "Consulte un dossier, liste les dossiers d'un usager, vérifie un abonnement ou une perturbation.",
    permissions: [
      "Lire un dossier",
      "Lister les dossiers",
      "Lire un abonnement",
      "Lire une perturbation",
    ],
    files: [
      "lib/agent/support.ts",
      "lib/agent/tickets.ts",
      "lib/agent/subscriptions.ts",
      "lib/agent/signals.ts",
    ],
    reads: ["tickets", "subscriptions", "signals"],
    writes: ["reply", "sources"],
    accent: "#c0392b",
  },
  {
    id: "knowledge",
    name: "Knowledge",
    kind: "agent",
    scope: "Réponse documentaire",
    description:
      "Sélectionne les fiches du corpus, vérifie une preuve textuelle et répond sans inventer.",
    permissions: [
      "Lire le corpus",
      "Router les fiches",
      "Vérifier une preuve",
      "Refuser si aucune fiche ne répond",
    ],
    files: [
      "lib/agent/retrieval.ts",
      "lib/agent/corpus.ts",
      "lib/agent/embeddings.ts",
    ],
    reads: ["corpus", "embeddings.json", "question"],
    writes: ["reply", "sources"],
    accent: "#1f6f5c",
  },
  {
    id: "complaint",
    name: "Réclamation",
    kind: "agent",
    scope: "Dossier et validation humaine",
    description:
      "Crée le dossier, calcule le SLA, prépare le brouillon et suspend le graphe jusqu'à la décision admin.",
    permissions: [
      "Créer un dossier",
      "Calculer le SLA",
      "Préparer un brouillon",
      "Suspendre en HITL",
    ],
    files: [
      "lib/agent/graph.ts",
      "lib/agent/tickets.ts",
      "app/api/tickets/[id]/decision",
    ],
    reads: ["classification", "usager", "session"],
    writes: ["tickets", "ticket_messages", "ticket_events", "checkpoints"],
    accent: "#b01e2e",
  },
  {
    id: "success",
    name: "Succès client",
    kind: "agent",
    scope: "Proactivité",
    description:
      "Publie les perturbations, cible les abonnements proches de l'échéance et suit les diffusions.",
    permissions: [
      "Créer un signal",
      "Cibler une ligne ou un usager",
      "Suivre livraison, lecture et masquage",
      "Automatiser la relance",
    ],
    files: [
      "lib/agent/signals.ts",
      "lib/agent/scheduler.ts",
      "lib/agent/subscriptions.ts",
    ],
    reads: ["subscriptions", "signals", "audience"],
    writes: ["signals", "signal_deliveries"],
    accent: "#6b4fbb",
  },
  {
    id: "general",
    name: "Assistant général",
    kind: "agent",
    scope: "Portail /fr",
    description:
      "Calcule un itinéraire intermodal, passe la main à un opérateur et ouvre une réclamation CasaMove.",
    permissions: [
      "Calculer un itinéraire",
      "Router vers un opérateur",
      "Ouvrir une réclamation",
    ],
    files: ["lib/agent/general.ts", "lib/mobility"],
    reads: ["réseau intermodal", "opérateurs"],
    writes: ["reply", "sources", "ticket"],
    accent: "#0e5a6b",
  },
];

export const PROVIDER_TRACE_LABELS: Record<string, string> = {
  all: "Tous",
  tram: "CasaMove",
  bus: "Casabus",
  train: "ONCF",
  air: "Aéroports",
  port: "Ports",
  private: "Privé",
  general: "Général",
};

export const INTENT_TRACE_LABELS: Record<string, string> = {
  all: "Toutes",
  info: "Information",
  complaint: "Réclamation",
  support: "Support",
  conversation: "Conversation",
  unknown: "Inconnu",
  intermodal: "Intermodal",
  general: "Général",
  error: "Erreur",
};

export const STATUS_TRACE_LABELS: Record<string, string> = {
  all: "Tous",
  ok: "OK",
  hitl: "HITL",
  signin: "Connexion",
  error: "Erreur",
};
