import {
  Annotation,
  END,
  START,
  StateGraph,
  interrupt,
  isGraphInterrupt,
} from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

import type { Locale } from "@/content/dictionary";
import { connectionString } from "@/lib/db";
import { chatCompletion, chatJSON, llmEnabled } from "./llm";
import { executeSupport, planSupport } from "./support";
import { normalize, type KnowledgeDoc } from "./corpus";
import type { ProviderId } from "@/content/providers";
import { retrieveHybrid, routeDocuments } from "./retrieval";
import { activityNote, observe } from "./activity";
import {
  mobilityAction,
  relevantIncidentNotice,
  respondToMobility,
} from "./mobility-assistant";
import {
  readJourneyContext,
  type ConversationalJourney,
  type JourneyContext,
} from "@/lib/mobility/conversation-types";
import {
  createTicket,
  formatDeadline,
  setTicketDraft,
  setTicketStatus,
} from "./tickets";
import type {
  HitlDecision,
  HitlPayload,
  Intent,
  Priority,
  Source,
  Ticket,
  TicketSentiment,
} from "./types";
import {
  CLASSIFICATION_RULES,
  lexicalClassification,
  normalizeClassification,
} from "./classification";
import { UNTRUSTED_DATA_RULE, wrapUntrusted } from "@/lib/security/prompt";

const AgentState = Annotation.Root({
  query: Annotation<string>(),
  locale: Annotation<Locale>(),
  provider: Annotation<ProviderId>({
    reducer: (_current, next) => next,
    default: () => "tram",
  }),
  sessionId: Annotation<string>(),
  userId: Annotation<number | null>({
    reducer: (_current, next) => next,
    default: () => null,
  }),
  channel: Annotation<"chat" | "email">({
    reducer: (_current, next) => next,
    default: () => "chat",
  }),
  requesterEmail: Annotation<string | null>({
    reducer: (_current, next) => next,
    default: () => null,
  }),
  externalThreadId: Annotation<string | null>({
    reducer: (_current, next) => next,
    default: () => null,
  }),
  intentHint: Annotation<"complaint" | null>({
    reducer: (_current, next) => next,
    default: () => null,
  }),
  intent: Annotation<Intent>(),
  mobility: Annotation<ReturnType<typeof mobilityAction>>(),
  journeyContext: Annotation<JourneyContext>({
    reducer: (_current, next) => next,
    default: () => readJourneyContext(null),
  }),
  itinerary: Annotation<ConversationalJourney | null>(),
  confidence: Annotation<number>(),
  theme: Annotation<string>({
    reducer: (_current, next) => next,
    default: () => "information",
  }),
  priority: Annotation<Priority>({
    reducer: (_current, next) => next,
    default: () => "P3",
  }),
  sentiment: Annotation<TicketSentiment>({
    reducer: (_current, next) => next,
    default: () => "neutral",
  }),
  reply: Annotation<string>(),
  sources: Annotation<Source[]>({
    reducer: (_current, next) => next,
    default: () => [],
  }),
  ticket: Annotation<Ticket | null>({
    reducer: (_current, next) => next,
    default: () => null,
  }),
  requiresSignIn: Annotation<boolean>({
    reducer: (_current, next) => next,
    default: () => false,
  }),
  decision: Annotation<HitlDecision | null>({
    reducer: (_current, next) => next,
    default: () => null,
  }),
});

type AgentStateType = typeof AgentState.State;

const texts = {
  fallback: {
    fr: "Je n'ai pas cette information dans ma base. Je peux ouvrir une réclamation ou transmettre à un agent.",
    ar: "لا أملك هذه المعلومة في قاعدتي. أستطيع فتح شكاية أو تحويلك إلى موظف.",
    en: "I do not have that information in my knowledge base. I can open a complaint or pass it to an agent.",
  },
  greeting: {
    fr: "Bonjour. Je peux vous aider sur les horaires, les tarifs, les correspondances, ou ouvrir une réclamation.",
    ar: "مرحباً. يمكنني مساعدتك في المواعيد والأثمنة والتحويلات، أو فتح شكاية.",
    en: "Hello. I can help with schedules, fares, transfers, or open a complaint.",
  },
  intake: {
    fr: "Décrivez le problème, la ligne et la date. Je crée le dossier dès que j'ai ces éléments.",
    ar: "صف المشكلة والخط والتاريخ. سأفتح الملف بمجرد توفر هذه العناصر.",
    en: "Describe the issue, the line and the date. I will open the case as soon as I have them.",
  },
  signIn: {
    fr: "Pour déposer une réclamation, connectez-vous à votre compte. Vos dossiers seront ensuite suivis dans votre espace personnel.",
    ar: "لتقديم شكاية، سجّل الدخول إلى حسابك. ستتم متابعة ملفاتك بعد ذلك في مساحتك الشخصية.",
    en: "To file a complaint, sign in to your account. Your cases will then be tracked in your personal space.",
  },
  draft: {
    fr: (query: string, number: string) =>
      `Bonjour, nous avons bien reçu votre signalement concernant « ${query} ». Nos équipes l'examinent et reviennent vers vous avant l'échéance indiquée. Dossier ${number}.`,
    ar: (query: string, number: string) =>
      `مرحباً، تلقّينا إشعارك بخصوص « ${query} ». فرقنا تدرسه وستعود إليك قبل الأجل المحدد. الملف ${number}.`,
    en: (query: string, number: string) =>
      `Hello, we have received your report about "${query}". Our teams are reviewing it and will get back to you before the stated deadline. Case ${number}.`,
  },
  ack: {
    fr: (number: string, priority: string, deadline: string) =>
      `Votre réclamation est enregistrée sous le numéro ${number}. Priorité ${priority}, réponse attendue avant le ${deadline}. Un agent valide le brouillon avant publication.`,
    ar: (number: string, priority: string, deadline: string) =>
      `تم تسجيل شكايتك تحت الرقم ${number}. الأولوية ${priority}، والرد متوقع قبل ${deadline}. يتحقق موظف من المسودة قبل النشر.`,
    en: (number: string, priority: string, deadline: string) =>
      `Your complaint is registered under ${number}. Priority ${priority}, response expected before ${deadline}. An agent validates the draft before publication.`,
  },
  approved: {
    fr: (number: string) =>
      `Le dossier ${number} est en cours. La réponse est publiée dans votre dossier.`,
    ar: (number: string) =>
      `الملف ${number} قيد المعالجة. تم نشر الرد في ملفك.`,
    en: (number: string) =>
      `Case ${number} is in progress. The reply is published in your case.`,
  },
  rejected: {
    fr: (number: string) =>
      `Le dossier ${number} a été escaladé au superviseur.`,
    ar: (number: string) => `تم رفع الملف ${number} إلى المشرف.`,
    en: (number: string) => `Case ${number} was escalated to the supervisor.`,
  },
  pending: {
    fr: (number: string) =>
      `Votre dossier ${number} est en attente de validation par un agent. Vous recevrez la réponse dès qu'elle est approuvée.`,
    ar: (number: string) =>
      `ملفك ${number} في انتظار مصادقة موظف. ستتوصل بالرد بعد الموافقة عليه.`,
    en: (number: string) =>
      `Your case ${number} is waiting for an agent's approval. You will receive the reply once it is approved.`,
  },
} as const;

export function classify(query: string): {
  intent: Intent;
  confidence: number;
} {
  const q = normalize(query);

  const short = q.split(" ").length <= 6;
  const smallTalk =
    /(bonjour|bonsoir|salut|hello|hi|hey|merci|au revoir|bye|qui es-tu|tu es qui|t'es qui|que peux-tu|comment vas-tu|comment tu peux m aider|tu peux m aider|que peux tu faire|qu est ce que tu peux faire|how can you help|what can you do|help me|aide moi|مرحبا|أهلا|شكرا|من أنت)/.test(
      q
    );
  const status =
    /(cm-\d{4}-\d{6}|statut|mon dossier|mes dossiers|my case|my cases|my tickets|ملفي|ملفاتي|حالة الملف|où en est|ou en est|avancement|suivi)/.test(
      q
    );
  const howTo =
    /(comment|how).*(reclam|réclam|شكا)/.test(q) ||
    /(je veux|i want|أريد).*(déposer|deposer|poser|faire|file|submit).*(réclamation|reclamation|شكاية)/.test(
      q
    );
  const subscription =
    /(mon abonnement|abonnement actif|mon pass|my subscription|my pass|اشتراكي)/.test(
      q
    ) ||
    (/(renouvel|expire|expiring|renew|تجديد|ينتهي)/.test(q) &&
      /(abonnement|اشتراك|pass|subscription)/.test(q));
  const complaint =
    /(reclam|plainte|signaler|retard|agress|incident|panne|rembours|refund|شكا|تأخر|اعتداء|عطل|استرجاع|complaint|report|delay|broken)/.test(
      q
    );
  const traffic = /(perturb|disruption|trafic|traffic|اضطراب)/.test(q);
  const info =
    /(horaire|tarif|prix|abonnement|etudiant|ligne|tram|bus|itineraire|acces|ascenseur|مواعيد|ثمن|اشتراك|طالب|خط|ترام|مسار|schedule|fare|price|pass|line|route|access)/.test(
      q
    );

  if (smallTalk && short) return { intent: "conversation", confidence: 0.9 };
  if (howTo) return { intent: "info", confidence: 0.85 };
  if (status) return { intent: "support", confidence: 0.9 };
  if (subscription) return { intent: "support", confidence: 0.9 };
  if (complaint) return { intent: "complaint", confidence: 0.9 };
  if (traffic) return { intent: "support", confidence: 0.85 };
  if (info) return { intent: "info", confidence: 0.85 };
  return { intent: "unknown", confidence: 0.4 };
}

async function supervisor(state: AgentStateType) {
  const rules = classify(state.query);
  const lexical = lexicalClassification(state.query);
  const reset = {
    reply: "",
    sources: [] as Source[],
    ticket: null,
    decision: null,
    mobility: undefined,
    itinerary: null,
  };

  if (state.intentHint === "complaint") {
    return {
      intent: "complaint" as const,
      confidence: 1,
      ...lexical,
      ...reset,
    };
  }

  const mobility =
    state.provider === "tram"
      ? mobilityAction(state.query, state.journeyContext)
      : undefined;
  if (mobility)
    return {
      ...lexical,
      ...reset,
      mobility,
      intent: "support" as const,
      confidence: 1,
    };

  if (!llmEnabled()) {
    activityNote("fallback", "rules_classification");
    return { ...rules, ...lexical, ...reset };
  }

  const result = await chatJSON<{
    intent?: string;
    confidence?: number;
    theme?: string;
    priority?: string;
    sentiment?: string;
  }>(
    [
      {
        role: "system",
        content: `Tu es le superviseur d'un service client de transport à Casablanca.
Classe le message dans une intention : information, reclamation, support, etat_reseau, conversation ou inconnu.
Une réclamation décrit un problème vécu et imputable au réseau : retard, agression, insulte, propreté, remboursement, panne.
Une information couvre les horaires, tarifs, trajets, correspondances, agences, accessibilité, objets perdus, procédures et documents à fournir. Une demande du type "comment faire" est une information.
Une demande support est transactionnelle : statut d'un dossier avec un numéro CM-..., liste de mes dossiers ou mon abonnement.
etat_reseau correspond à une question sur la circulation actuelle, une ligne en service, un arrêt desservi maintenant ou un incident en cours. Applique ce choix aux questions en français, anglais, arabe ou darija. Des horaires habituels relèvent de information.
Une conversation couvre les salutations, l'identité de l'assistant, ses capacités, les remerciements et le small talk.
Exemples : "Bonjour" = conversation. "Tu es qui ?" = conversation. "Que peux-tu faire ?" = conversation. "J'ai perdu mon objet" = information. "Comment déposer une réclamation ?" = information. "Le tram avait 20 minutes de retard" = reclamation. "Où est mon dossier CM-2026-000157 ?" = support. "La ligne 1 est-elle perturbée ?" = etat_reseau.

${CLASSIFICATION_RULES}

${UNTRUSTED_DATA_RULE}

Réponds uniquement par un JSON valide, sans texte autour :
{"intent":"information|reclamation|support|etat_reseau|conversation|inconnu","confidence":0.0,"theme":"ponctualité|information|propreté|sécurité|accessibilité|abonnement","priority":"P1|P2|P3","sentiment":"negative|neutral|positive"}`,
      },
      { role: "user", content: wrapUntrusted(state.query) },
    ],
    { maxTokens: 180, temperature: 0.1, timeoutMs: 8_000 }
  );

  if (state.provider === "tram" && result?.intent === "etat_reseau") {
    return {
      ...lexical,
      ...reset,
      mobility: "incidents" as const,
      intent: "support" as const,
      confidence: 1,
    };
  }

  const intent =
    result?.intent === "reclamation"
      ? "complaint"
      : result?.intent === "information"
        ? "info"
        : result?.intent === "support"
          ? "support"
          : result?.intent === "conversation"
            ? "conversation"
            : null;

  if (!intent) {
    activityNote("fallback", "rules_classification");
    return { ...rules, ...lexical, ...reset };
  }

  const procedural =
    /(objet perdu|perdu (mon|ma|mes)|carte perdue|مفقود|ضياع|lost (my|item|property)|comment (déposer|faire|créer)|كيف)/i.test(
      state.query
    );

  if (procedural && intent === "complaint") {
    return { ...rules, intent: "info", ...lexical, ...reset };
  }

  const raw = Number(result?.confidence);
  const confidence = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0.9;

  const classification = normalizeClassification(result ?? {}, state.query);

  return { intent, confidence, ...classification, ...reset };
}

async function answerFromDocs(state: AgentStateType, docs: KnowledgeDoc[]) {
  const context = docs
    .map(
      (doc, index) =>
        `Document ${index + 1} : ${doc.title[state.locale]}\n${doc.body[state.locale]}`
    )
    .join("\n\n");

  let reply = docs[0].body[state.locale];

  if (llmEnabled()) {
    const generated = await chatCompletion(
      [
        {
          role: "system",
          content: `Tu es l'agent Knowledge d'un service client de transport à Casablanca.
Opérateur : ${state.provider === "bus" ? "Casabus / ALSA" : "CasaMove"}.
Réponds uniquement à partir des documents fournis, en trois phrases maximum, dans la langue de la question.
Si la question demande une liste, tous les tarifs, tous les horaires ou toutes les lignes, reprends tous les éléments présents dans le document.
N'utilise que les faits explicitement présents dans les documents.
Si aucun document ne contient la réponse, réponds exactement : "Je n'ai pas cette information dans ma base."
Ne cite pas la source, elle est affichée séparément.

${UNTRUSTED_DATA_RULE}`,
        },
        {
          role: "user",
          content: `Question :\n${wrapUntrusted(state.query)}\n\n${context}`,
        },
      ],
      { maxTokens: 320, temperature: 0.1, timeoutMs: 12_000 }
    );

    if (generated && generated.length >= 10 && generated.length <= 1_000) {
      reply = generated;
    }
  }

  const noAnswer =
    /Je n'ai pas cette information|Je ne dispose pas de cette information|ne mentionne pas|ne liste pas|ne précise pas|ne donne pas|does not (mention|list|specify)|I (do not|don't) have (that|this) information|لا أملك هذه المعلومة/i.test(
      reply
    );

  return {
    reply,
    sources: noAnswer
      ? []
      : docs.map((doc) => ({
          id: doc.id,
          title: doc.title[state.locale],
          source: doc.source[state.locale],
        })),
  };
}

function isYesNoQuestion(query: string): boolean {
  const q = normalize(query);
  return (
    /(^| )(est ce que|est-ce que|puis je|peut on|dois je|doit on|faut il|y a t il|is it|can i|do i|are there)/.test(
      q
    ) || /(valable|autoris|obligatoire|gratuit|possible|interdit)/.test(q)
  );
}

async function knowledge(state: AgentStateType) {
  const retrieve = () =>
    observe(
      "rag",
      "retrieve_hybrid",
      () =>
        retrieveHybrid(state.query, state.locale, { provider: state.provider }),
      {
        summarise: (result) => ({
          count: result.hits.length,
          sourceIds: result.hits.map((hit) => hit.doc.id),
        }),
      }
    );
  if (llmEnabled()) {
    const routing = await observe(
      "rag",
      "route_documents",
      () => routeDocuments(state.query, state.locale, state.provider),
      {
        summarise: (result) =>
          result.status === "selected"
            ? {
                count: result.docs.length,
                sourceIds: result.docs.map((doc) => doc.id),
              }
            : { count: 0 },
      }
    );

    if (routing.status === "selected") {
      return answerFromDocs(state, routing.docs);
    }

    if (routing.status === "none") {
      const retrieval = await retrieve();
      const strongLexical = (retrieval.hits[0]?.lexicalScore ?? 0) >= 4;

      if (strongLexical && isYesNoQuestion(state.query)) {
        return answerFromDocs(state, [retrieval.hits[0].doc]);
      }

      return { reply: texts.fallback[state.locale], sources: [] };
    }
  }

  const retrieval = await retrieve();

  if (retrieval.hits.length === 0) {
    let reply: string = texts.fallback[state.locale];

    if (llmEnabled()) {
      const generated = await chatCompletion(
        [
          {
            role: "system",
            content: `Tu es l'assistant CasaMove, service client du réseau de tramway et busway de Casablanca.
Tu n'as pas cette information dans ta base documentaire.
Réponds en deux phrases maximum, dans la langue de la question : dis-le naturellement, puis propose un agent humain ou l'ouverture d'une réclamation.
N'invente aucun fait sur le réseau, les horaires ou les tarifs.

${UNTRUSTED_DATA_RULE}`,
          },
          { role: "user", content: wrapUntrusted(state.query) },
        ],
        { maxTokens: 160, temperature: 0.4, timeoutMs: 10_000 }
      );

      if (generated && generated.length >= 5 && generated.length <= 600) {
        reply = generated;
      }
    }

    return { reply, sources: [] };
  }

  if (retrieval.needsReview) {
    return { reply: texts.fallback[state.locale], sources: [] };
  }

  const primary = retrieval.hits[0];
  const contextDocs = retrieval.hits
    .filter((hit) => hit.score >= primary.score * 0.72)
    .slice(0, 3)
    .map((hit) => hit.doc);

  return answerFromDocs(state, contextDocs);
}

const PERSONAS: Record<
  ProviderId,
  { name: string; scope: string; topics: string; avoid: string }
> = {
  tram: {
    name: "CasaMove",
    scope: "du réseau de tramway et busway de Casablanca",
    topics:
      "les horaires, les tarifs, les correspondances, les abonnements, les réclamations et le suivi de dossier",
    avoid:
      "Tu ne parles pas des bus Casabus, des trains ONCF, des aéroports ni des ports.",
  },
  bus: {
    name: "Casabus",
    scope:
      "du réseau de bus de Casablanca et Mohammedia, opéré par ALSA Al Baida",
    topics:
      "les lignes, les arrêts, les horaires et fréquences, la ligne de l'aéroport Mohammed V, les objets perdus, les agences, les réclamations et le suivi de dossier",
    avoid:
      "Tu ne parles pas du tramway, du busway CasaMove, des trains ONCF, des aéroports en dehors de la ligne de bus, ni des ports.",
  },
  train: {
    name: "ONCF",
    scope: "du réseau ferroviaire national",
    topics:
      "les lignes, les gares, les horaires, les correspondances et les réclamations",
    avoid: "Tu ne parles pas des bus, du tramway ni des ports.",
  },
  air: {
    name: "Aéroports du Maroc",
    scope: "des aéroports et des vols du Royaume",
    topics: "les aéroports, les vols, les correspondances et l'assistance",
    avoid: "Tu ne parles pas des bus, du tramway ni des ports.",
  },
  port: {
    name: "Ports du Maroc",
    scope: "des ports et des traversées maritimes",
    topics: "les ports, les traversées, les accès voyageurs et l'assistance",
    avoid: "Tu ne parles pas des bus, du tramway ni des aéroports.",
  },
  private: {
    name: "Transports privés",
    scope: "des taxis, VTC et chauffeurs privés",
    topics:
      "les taxis, les VTC, les chauffeurs privés et les trajets à la demande",
    avoid:
      "Tu ne parles pas des réseaux publics, des trains, des aéroports ni des ports.",
  },
};

const GREETINGS: Record<ProviderId, Record<Locale, string>> = {
  tram: texts.greeting,
  bus: {
    fr: "Bonjour, je suis l'assistant Casabus. Je peux vous aider sur les lignes de bus, les arrêts, les horaires, la ligne de l'aéroport Mohammed V, les objets perdus ou une réclamation.",
    ar: "مرحبًا، أنا مساعد كازابوس. يمكنني مساعدتك في خطوط الحافلات والمحطات والمواعيد وخط المطار والأغراض المفقودة أو الشكايات.",
    en: "Hello, I am the Casabus assistant. I can help with bus lines, stops, schedules, the Mohammed V airport line, lost items or a complaint.",
  },
  train: {
    fr: "Bonjour, je suis l'assistant ONCF. Je peux vous aider sur les lignes, les gares, les horaires et les correspondances ferroviaires.",
    ar: "مرحبًا، أنا مساعد ONCF. يمكنني مساعدتك في الخطوط والمحطات والمواعيد والتحويلات السككية.",
    en: "Hello, I am the ONCF assistant. I can help with rail lines, stations, schedules and connections.",
  },
  air: {
    fr: "Bonjour, je suis l'assistant Aéroports du Maroc. Je peux vous aider sur les aéroports, les vols et les correspondances.",
    ar: "مرحبًا، أنا مساعد مطارات المغرب. يمكنني مساعدتك في المطارات والرحلات والتحويلات.",
    en: "Hello, I am the Morocco Airports assistant. I can help with airports, flights and connections.",
  },
  port: {
    fr: "Bonjour, je suis l'assistant Ports du Maroc. Je peux vous aider sur les ports, les traversées et les accès voyageurs.",
    ar: "مرحبًا، أنا مساعد موانئ المغرب. يمكنني مساعدتك في الموانئ والرحلات البحرية ومداخل المسافرين.",
    en: "Hello, I am the Morocco Ports assistant. I can help with ports, crossings and passenger access.",
  },
  private: {
    fr: "Bonjour, les transports privés arrivent bientôt dans CasaMove.",
    ar: "مرحبًا، النقل الخاص سيصل قريبًا إلى كازاموف.",
    en: "Hello, private transport is coming soon to CasaMove.",
  },
};

async function conversation(state: AgentStateType) {
  const persona = PERSONAS[state.provider] ?? PERSONAS.tram;
  let reply: string =
    GREETINGS[state.provider]?.[state.locale] ?? texts.greeting[state.locale];

  if (llmEnabled()) {
    const generated = await chatCompletion(
      [
        {
          role: "system",
          content: `Tu es l'assistant ${persona.name}, le service client ${persona.scope}.
Tu réponds dans la langue de l'usager : français, arabe ou anglais.
Tu peux aider sur ${persona.topics}.
${persona.avoid}
Tu ne dois jamais inventer un fait sur le réseau. Pour une question factuelle, dis que tu peux vérifier dans le guide ou proposer une réclamation.
Tu n'es pas un humain. Réponds en deux ou trois phrases, avec un ton naturel et chaleureux.

${UNTRUSTED_DATA_RULE}`,
        },
        { role: "user", content: wrapUntrusted(state.query) },
      ],
      { maxTokens: 200, temperature: 0.6, timeoutMs: 10_000 }
    );

    if (generated && generated.length >= 5 && generated.length <= 700) {
      reply = generated;
    }
  }

  return { reply, sources: [] };
}

function hasComplaintDetails(query: string): boolean {
  const q = normalize(query);
  const marks =
    /(ligne|station|arret|hier|aujourd|matin|soir|\d{1,2}\s*h|\d{1,2}\/\d{1,2}|الخط|محطة|أمس|اليوم|صباح|مساء|خط)/.test(
      q
    );
  return marks || q.split(" ").length >= 12;
}

async function complaint(state: AgentStateType) {
  if (!state.userId && state.channel !== "email") {
    return {
      reply: texts.signIn[state.locale],
      sources: [],
      requiresSignIn: true,
    };
  }

  if (!hasComplaintDetails(state.query)) {
    return { reply: texts.intake[state.locale], sources: [] };
  }

  const priority = state.priority;
  const theme = state.theme;
  const sentiment = state.sentiment;
  const provisionalNumber = "en cours";

  const draft = texts.draft[state.locale](state.query, provisionalNumber);

  const ticket = await observe("tool", "create_ticket", () =>
    createTicket({
      priority,
      theme,
      sentiment,
      provider: state.provider,
      locale: state.locale,
      threadId: state.sessionId,
      query: state.query,
      draft: draft.replace(provisionalNumber, "à confirmer"),
      userId: state.userId ?? null,
      channel: state.channel,
      requesterEmail: state.requesterEmail,
      externalThreadId: state.externalThreadId,
    })
  );

  const deadline = formatDeadline(ticket.slaDeadline, state.locale);
  let draftText = texts.draft[state.locale](state.query, ticket.number);
  let ackText = texts.ack[state.locale](ticket.number, priority, deadline);

  if (llmEnabled()) {
    const generated = await chatJSON<{ ack?: string; draft?: string }>(
      [
        {
          role: "system",
          content: `Tu es l'agent Réclamation d'un service client de transport à Casablanca.
Réponds uniquement par un JSON valide, sans texte autour :
{"ack":"...","draft":"..."}
ack : confirmation courte dans le chat, deux phrases, dans la langue de l'usager, avec le numéro, la priorité, l'échéance et la validation humaine avant envoi.
draft : réponse proposée à l'usager, trois phrases, ton empathique, sans promesse de remboursement, avec le numéro.
Ne signe pas.

${UNTRUSTED_DATA_RULE}`,
        },
        {
          role: "user",
          content: `Dossier : ${ticket.number}\nPriorité : ${priority}\nÉchéance : ${deadline}\nMessage de l'usager :\n${wrapUntrusted(state.query)}`,
        },
      ],
      { maxTokens: 500, temperature: 0.3, timeoutMs: 12_000 }
    );

    const draft = generated?.draft?.trim();
    const ack = generated?.ack?.trim();

    if (draft && draft.length >= 20 && draft.length <= 1_200) {
      draftText = draft;
    }
    if (ack && ack.length >= 20 && ack.length <= 700) {
      ackText = ack;
    }
  }

  const updated = await setTicketDraft(ticket.number, draftText);
  const stored = updated ?? { ...ticket, draft: draftText };

  return { ticket: stored, reply: ackText };
}

async function hitl(state: AgentStateType) {
  const ticket = state.ticket;
  if (!ticket) {
    return {};
  }

  const decision = interrupt<HitlPayload, HitlDecision>({
    ticket,
    draft: ticket.draft,
  });

  if (decision.action === "approve") {
    await setTicketStatus(ticket.number, "in_progress");
    return {
      decision,
      reply: texts.approved[state.locale](ticket.number),
    };
  }

  await setTicketStatus(ticket.number, "rejected");
  return {
    decision,
    reply: texts.rejected[state.locale](ticket.number),
  };
}

async function support(state: AgentStateType) {
  if (state.mobility) {
    const answer = await respondToMobility(
      state.mobility,
      state.query,
      state.locale,
      state.journeyContext
    );
    return {
      reply: answer.reply,
      journeyContext: answer.context,
      itinerary: answer.itinerary ?? null,
    };
  }
  const plan = await planSupport(state.query, Boolean(state.userId));
  if (state.provider === "tram" && plan.tool === "line_status") {
    const answer = await respondToMobility(
      "incidents",
      state.query,
      state.locale,
      state.journeyContext
    );
    return {
      reply: answer.reply,
      sources: [],
      mobility: "incidents" as const,
      journeyContext: answer.context,
    };
  }
  const execute = () =>
    executeSupport(plan, state.userId ?? null, state.locale);
  const outcome =
    plan.tool === "none"
      ? await execute()
      : await observe("tool", plan.tool, execute);

  let reply = outcome.fallback;
  const published = Boolean(
    (outcome.data as { response?: string | null } | null)?.response
  );

  if (llmEnabled() && !outcome.needsLogin && !published) {
    const generated = await chatCompletion(
      [
        {
          role: "system",
          content: `Tu es l'agent Support d'un service client de transport à Casablanca.
Réponds en deux phrases maximum, dans la langue de la question, uniquement à partir du résultat d'outil fourni.
Ne promets rien qui n'est pas dans le résultat. Ne cite pas de source.

${UNTRUSTED_DATA_RULE}`,
        },
        {
          role: "user",
          content: `Question :\n${wrapUntrusted(state.query)}\nRésultat de l'outil : ${JSON.stringify(
            outcome.data
          )}`,
        },
      ],
      { maxTokens: 200, temperature: 0.2, timeoutMs: 12_000 }
    );

    if (generated && generated.length >= 5 && generated.length <= 700) {
      reply = generated;
    }
  }

  return {
    reply,
    sources: [],
    ticket: outcome.ticket ?? null,
  };
}

function route(
  state: AgentStateType
): "knowledge" | "complaint" | "support" | "conversation" {
  if (state.intent === "complaint") return "complaint";
  if (state.intent === "support") return "support";
  if (state.intent === "conversation") return "conversation";
  return "knowledge";
}

async function buildGraph() {
  const checkpointer = PostgresSaver.fromConnString(connectionString);
  await checkpointer.setup();

  return new StateGraph(AgentState)
    .addNode("supervisor", (state) =>
      observe("agent", "supervisor", () => supervisor(state))
    )
    .addNode("knowledge", (state) =>
      observe(
        "agent",
        "knowledge",
        async () => {
          const answer = await knowledge(state);
          if (state.provider !== "tram") return answer;
          const notice = await relevantIncidentNotice(
            state.query,
            state.locale
          );
          return notice
            ? { ...answer, reply: [answer.reply, notice].join("\n\n") }
            : answer;
        },
        {
          parent: "supervisor",
        }
      )
    )
    .addNode("complaint", (state) =>
      observe("agent", "complaint", () => complaint(state), {
        parent: "supervisor",
      })
    )
    .addNode("hitl", (state) =>
      observe("step", "human_review", () => hitl(state), {
        parent: "complaint",
        waiting: isGraphInterrupt,
      })
    )
    .addNode("support", (state) =>
      observe("agent", "support", () => support(state), {
        parent: "supervisor",
      })
    )
    .addNode("conversation", (state) =>
      observe("agent", "conversation", () => conversation(state), {
        parent: "supervisor",
      })
    )
    .addEdge(START, "supervisor")
    .addConditionalEdges("supervisor", route, {
      knowledge: "knowledge",
      complaint: "complaint",
      support: "support",
      conversation: "conversation",
    })
    .addEdge("knowledge", END)
    .addEdge("support", END)
    .addEdge("conversation", END)
    .addEdge("complaint", "hitl")
    .addEdge("hitl", END)
    .compile({ checkpointer });
}

type CompiledAgent = Awaited<ReturnType<typeof buildGraph>>;

const globalAgent = globalThis as unknown as {
  __casamoveGraph?: Promise<CompiledAgent>;
};

export function getGraph(): Promise<CompiledAgent> {
  if (!globalAgent.__casamoveGraph) {
    globalAgent.__casamoveGraph = buildGraph();
  }
  return globalAgent.__casamoveGraph;
}

export { texts as agentTexts };
