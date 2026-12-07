import { randomUUID } from "node:crypto";
import { isGraphInterrupt } from "@langchain/langgraph";

import type { Locale } from "@/content/dictionary";
import type { ProviderId } from "@/content/providers";
import { connectedText } from "@/content/connected-mobility";
import { mobilityText } from "@/content/mobility";
import {
  planOperationalIntermodal,
  type IntermodalItinerary,
} from "@/lib/mobility/intermodal";
import {
  readJourneyContext,
  type ConversationalJourney,
  type JourneyContext,
} from "@/lib/mobility/conversation-types";
import {
  getNetworkStatus,
  hasTramReference,
  incidentReferences,
  isCanonicalStation,
  mobilityAction,
} from "./mobility-assistant";
import { observe } from "./activity";
import { getGraph } from "./graph";
import { siteHelp } from "./site-guide";
import type { Source, Ticket } from "./types";

export type GeneralReply = {
  reply: string;
  sources: Source[];
  ticket?: Ticket | null;
  requiresSignIn?: boolean;
  route?: IntermodalItinerary;
  intent?: string;
  provider?: ProviderId | "general";
  hitl?: boolean;
  confidence?: number | null;
  link?: { href: string; label: string };
  mobility?: {
    context: JourneyContext;
    itinerary?: ConversationalJourney | null;
  };
};

const SOURCE: Record<Locale, Source> = {
  fr: {
    id: "intermodal",
    title: "Graphe intermodal",
    source: "CasaMove · Casabus / ALSA · ONCF (tracé simplifié)",
  },
  ar: {
    id: "intermodal",
    title: "شبكة متعددة الوسائط",
    source: "كازاموف · كازابوس / ألسا · ONCF (مخطط مبسّط)",
  },
  en: {
    id: "intermodal",
    title: "Intermodal graph",
    source: "CasaMove · Casabus / ALSA · ONCF (simplified graph)",
  },
};

const MODE: Record<Locale, Record<string, string>> = {
  fr: { tram: "Tram", bus: "Bus", train: "Train", walk: "Correspondance" },
  ar: { tram: "طرامواي", bus: "حافلة", train: "قطار", walk: "تحويل" },
  en: { tram: "Tram", bus: "Bus", train: "Train", walk: "Transfer" },
};

function formatItinerary(
  itinerary: IntermodalItinerary,
  locale: Locale
): string {
  const title =
    locale === "ar"
      ? `المسار ${itinerary.from} ← ${itinerary.to}`
      : locale === "en"
        ? `Route ${itinerary.from} → ${itinerary.to}`
        : `Itinéraire ${itinerary.from} → ${itinerary.to}`;

  const legs = itinerary.legs.map((leg, index) => {
    const mode = MODE[locale][leg.mode] ?? leg.mode;
    const line = leg.line ? ` ${leg.line}` : "";
    if (leg.mode === "walk") {
      return `${index + 1}. ${mode} · ${leg.from} · ${leg.minutes} min`;
    }
    return `${index + 1}. ${mode}${line} · ${leg.from} → ${leg.to} · ${leg.minutes} min`;
  });

  const total =
    locale === "ar"
      ? `الإجمالي: حوالي ${itinerary.minutes} دقيقة.`
      : locale === "en"
        ? `Total: about ${itinerary.minutes} min.`
        : `Total : environ ${itinerary.minutes} min.`;

  return [title, ...legs, total].join("\n");
}

export function extractRoute(
  message: string
): { from: string; to: string } | null {
  const text = message.toLowerCase().trim();

  const patterns: { regex: RegExp; from: number; to: number }[] = [
    {
      regex:
        /comment\s+(?:aller|rejoindre|me rendre)\s+(?:à|a|au|aux)?\s*(.+?)\s+(?:depuis|de|en partant de)\s+(.+?)(?:[?.!]|$)/i,
      from: 2,
      to: 1,
    },
    {
      regex:
        /(?:de|depuis)\s+(.+?)\s+(?:à|a|vers|jusqu'à|jusqu'a)\s+(.+?)(?:[?.!]|$)/i,
      from: 1,
      to: 2,
    },
    {
      regex: /from\s+(.+?)\s+to\s+(.+?)(?:[?.!]|$)/i,
      from: 1,
      to: 2,
    },
    {
      regex:
        /(?:how do i get|how to get)\s+(?:to\s+)?(.+?)\s+from\s+(.+?)(?:[?.!]|$)/i,
      from: 2,
      to: 1,
    },
    {
      regex: /(?:من)\s+(.+?)\s+(?:إلى|الى)\s+(.+?)(?:[؟?.!]|$)/,
      from: 1,
      to: 2,
    },
    {
      regex: /(.+?)\s*(?:→|->)\s*(.+?)(?:[?.!]|$)/i,
      from: 1,
      to: 2,
    },
  ];

  for (const pattern of patterns) {
    const match = pattern.regex.exec(text);
    if (!match) continue;
    const from = match[pattern.from]?.trim();
    const to = match[pattern.to]?.trim();
    if (from && to && from.length > 2 && to.length > 2) return { from, to };
  }

  return null;
}

export function detectProvider(message: string): ProviderId | null {
  const text = message.toLowerCase();
  if (/(tram|tramway|casamove|\bt[1-4]\b|bw[12])/.test(text)) return "tram";
  if (/(bus|casabus|alsa|aerobus|\bl\d{3}\b)/.test(text)) return "bus";
  if (/(train|oncf|gare|rabat|mohammedia|casa voyageurs)/.test(text))
    return "train";
  if (/(avion|vol\b|aéroport|aeroport|royal air maroc|\bram\b|onda)/.test(text))
    return "air";
  if (/(\bport\b|maritime|ferry|bateau|marsa)/.test(text)) return "port";
  if (/(sidi maarouf|hay hassani|moulay youssef)/.test(text)) return "bus";
  return null;
}

function help(locale: Locale): string {
  if (locale === "ar") {
    return "أنا المساعد العام للتنقل. أستطيع حساب مسار بين الطرامواي والحافلة والقطار، أو فتح شكاية كازاموف. جرّب: «كيف أذهب من ميناء الدار البيضاء إلى مطار محمد الخامس؟» أو «أريد تقديم شكاية».";
  }
  if (locale === "en") {
    return 'I am the general mobility assistant. I can plan a route across tram, bus and train, or open a CasaMove complaint. Try: "How do I get from Casa Port to Mohammed V airport?" or "I want to file a complaint".';
  }
  return "Je suis l’assistant général de mobilité. Je peux calculer un trajet entre tram, bus et train, ou ouvrir une réclamation CasaMove. Essayez : « Comment aller de Casa Port à l’aéroport Mohammed V ? » ou « Je veux déposer une réclamation ».";
}

function looksLikeComplaint(message: string): boolean {
  const text = message.toLowerCase();
  return /(réclam|reclam|plainte|signaler|retard|agress|insult|incident|panne|rembours|sale|propret|sécurit|securit|danger|fraude|objet perdu|perdu|volé|vole)/.test(
    text
  );
}

export async function providerReply(
  provider: ProviderId,
  message: string,
  locale: Locale,
  userId: number | null,
  sessionId: string,
  intentHint: "complaint" | null = null,
  journeyContext = readJourneyContext(null)
): Promise<GeneralReply> {
  const threadId = `${sessionId}:general:${randomUUID()}`;
  const config = { configurable: { thread_id: threadId } };
  const graph = await getGraph();

  let values: {
    reply?: string;
    sources?: Source[];
    ticket?: Ticket | null;
    requiresSignIn?: boolean;
    intent?: string;
    confidence?: number;
    mobility?: string | null;
    journeyContext?: JourneyContext;
    itinerary?: ConversationalJourney | null;
  };
  let hitl = false;

  try {
    values = (await graph.invoke(
      {
        query: message,
        locale,
        provider,
        sessionId: threadId,
        userId,
        intentHint,
        journeyContext,
      },
      config
    )) as typeof values;
  } catch (error) {
    if (!isGraphInterrupt(error)) throw error;
    hitl = true;
    const interrupted = (await graph.getState(config)) as {
      values: typeof values;
    };
    values = interrupted.values;
  }

  return {
    reply: values.reply ?? help(locale),
    sources: values.sources ?? [],
    ticket: values.ticket ?? null,
    requiresSignIn: Boolean(values.requiresSignIn),
    intent: values.intent ?? "unknown",
    provider,
    hitl:
      hitl ||
      (values.intent === "complaint" && values.ticket?.status === "pending"),
    confidence: values.confidence ?? null,
    mobility:
      values.mobility && values.journeyContext
        ? { context: values.journeyContext, itinerary: values.itinerary }
        : undefined,
  };
}

export async function generalReply(input: {
  message: string;
  locale: Locale;
  userId: number | null;
  sessionId: string;
  intentHint?: "complaint" | null;
  journeyContext?: JourneyContext;
  currentPath?: string | null;
}): Promise<GeneralReply> {
  const {
    message,
    locale,
    userId,
    sessionId,
    intentHint = null,
    journeyContext = readJourneyContext(null),
    currentPath = null,
  } = input;
  const route = extractRoute(message);
  const provider = detectProvider(message);
  const mobility = mobilityAction(message, journeyContext);

  if (intentHint === "complaint") {
    return providerReply(
      provider === "bus" ? "bus" : "tram",
      message,
      locale,
      userId,
      sessionId,
      intentHint
    );
  }

  const site = siteHelp(message, locale, currentPath);
  if (site) {
    return {
      reply: site.reply,
      sources: [site.source],
      link: site.link,
      intent: "site_help",
      provider: "general",
      confidence: 1,
    };
  }

  const wantsOtherMode = /\b(?:train|oncf|casabus|alsa|l\d{3})\b/i.test(
    message
  );
  const canonicalPair =
    route && isCanonicalStation(route.from) && isCanonicalStation(route.to);
  if (
    mobility === "denied" ||
    (!wantsOtherMode &&
      ((mobility === "plan" && (canonicalPair || !route)) ||
        (mobility === "incidents" &&
          (!provider ||
            provider === "tram" ||
            hasTramReference(message) ||
            journeyContext.incidentId))))
  ) {
    return providerReply(
      "tram",
      message,
      locale,
      userId,
      sessionId,
      null,
      journeyContext
    );
  }

  if (route) {
    const status = await getNetworkStatus().catch(() => null);
    if (!status)
      return {
        reply: connectedText(locale, "unavailable"),
        sources: [],
        intent: "intermodal",
        provider: "general",
      };
    const plan = await observe(
      "tool",
      "plan_intermodal",
      () => planOperationalIntermodal(route.from, route.to, status.incidents),
      {
        summarise: (value) => ({
          count: value.route?.legs.length ?? 0,
          outcome: value.route ? "ok" : "no-route",
        }),
      }
    );
    const relevant = plan.affected.filter(({ published }) => published);
    const warning = relevant.length ? incidentReferences(relevant, locale) : "";
    if (plan.route) {
      return {
        reply: [
          formatItinerary(plan.route, locale),
          warning,
          warning && plan.detour ? connectedText(locale, "detour") : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
        sources: [SOURCE[locale]],
        route: plan.route,
        intent: "intermodal",
        provider: "general",
        confidence: 1,
      };
    }

    return {
      reply: [
        plan.known
          ? mobilityText(locale, "no-route")
          : locale === "ar"
            ? "لم أجد هاتين المحطتين في الشبكة. جرّب أسماء مثل Casa Port، Sidi Moumen، Casa Voyageurs، Aéroport Mohammed V أو Rabat."
            : locale === "en"
              ? "I could not find these two stops in the network. Try Casa Port, Sidi Moumen, Casa Voyageurs, Mohammed V airport or Rabat."
              : "Je n’ai pas trouvé ces deux arrêts dans le réseau. Essayez Casa Port, Sidi Moumen, Casa Voyageurs, Aéroport Mohammed V ou Rabat.",
        warning,
      ]
        .filter(Boolean)
        .join("\n\n"),
      sources: [],
      intent: "intermodal",
      provider: "general",
      confidence: 1,
    };
  }

  if (!provider && hasTramReference(message)) {
    return providerReply(
      "tram",
      message,
      locale,
      userId,
      sessionId,
      null,
      journeyContext
    );
  }

  if (provider) {
    return providerReply(provider, message, locale, userId, sessionId);
  }

  if (looksLikeComplaint(message)) {
    return providerReply("tram", message, locale, userId, sessionId);
  }

  return {
    reply: help(locale),
    sources: [],
    intent: "general",
    provider: "general",
    confidence: 1,
  };
}

export const AGENT_CARDS: Record<
  ProviderId,
  { name: string; operator: string; capabilities: string[] }
> = {
  tram: {
    name: "CasaMove",
    operator: "Tramway de Casablanca",
    capabilities: ["information", "complaint", "support"],
  },
  bus: {
    name: "Casabus",
    operator: "ALSA Al Baida",
    capabilities: ["information", "complaint", "support"],
  },
  train: {
    name: "ONCF",
    operator: "Office National des Chemins de Fer",
    capabilities: ["information"],
  },
  air: {
    name: "Aéroports du Maroc",
    operator: "ONDA · Royal Air Maroc",
    capabilities: ["information"],
  },
  port: {
    name: "Ports du Maroc",
    operator: "ANP · Marsa Maroc",
    capabilities: ["information"],
  },
  private: {
    name: "Transports privés",
    operator: "Taxis · VTC · Chauffeurs",
    capabilities: [],
  },
};
